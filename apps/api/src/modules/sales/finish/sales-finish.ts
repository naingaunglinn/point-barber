import { Injectable } from '@nestjs/common';
import {
  ErrorCode,
  type FinishRequest,
  MAX_OVER_TRANSFER_CHANGE_AMOUNT,
  type Mmk,
  MovementType,
  ReceiptCounterKind,
  RefundKind,
  SaleItemLineType,
  type SaleDto,
  SaleStatus,
  VisitStatus,
  type WarningDto,
  businessDateOf,
  moneyFromWire,
  moneyToWire,
} from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import { PrismaService } from '../../../common/database/prisma.service.js';
import { TransactionRunner } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { uuidV7 } from '../../../common/http/uuid-v7.js';
import { Customers } from '../../booking/index.js';
import { DayLock } from '../../cash-closing/index.js';
import { StockLedger } from '../../inventory/index.js';
import { PayrollLock } from '../../payroll/index.js';
import { Audit, Jobs } from '../../platform/index.js';
import { SaleEventCollector } from '../events/sale-event-collector.js';
import { assertLateEntryOrder, enteredTime } from '../late-entry/late-entry-times.js';
import { Sales } from '../lines/sales.js';
import { type VisitForSale, isPhoneUnavailableRecorder } from '../ports/visits-port.js';
import { VisitsRegistry } from '../ports/visits-registry.js';
import { RECEIPT_RENDER, type ReceiptRenderData } from '../receipts/receipt-render.job.js';
import { CHANGE_RETURN_REASON } from '../refunds/change-return-reason.js';
import { PaymentMethodsRepository } from '../repositories/payment-methods.repository.js';
import { RefundsRepository } from '../repositories/refunds.repository.js';
import { SalesRepository } from '../repositories/sales.repository.js';
import { finishRefusal } from '../totals/sale-totals.js';
import { type SaleViewer, SaleView } from '../view/sale-view.js';
import { ReceiptNumbers } from './receipt-numbers.js';

// FINISH (P4.SAL.10 · P4-RULE-10 · add-walkin-visit-checkout design D5): one transaction whose numbered
// steps are the lock order — day lock, payroll lock, sale, visit, customer, payments, receipt counter.
// Idempotent by state: a FINISHED sale answers its current state with no lock, no number and no audit
// row. The steps of later changes (discounts 8–9) are not here; stock 16 is add-product-lines; step 18
// (realtime) is the last call.

/** The audit action of FINISH (its @Audited list names it, with the customer actions of step 10). */
export const SALE_FINISH = 'sale.finish';
export { CHANGE_RETURN_REASON };

const blank = (text: string | null | undefined): boolean => (text ?? '').trim() === '';
const wire = (amount: bigint): number => moneyToWire(amount as Mmk);

/** A late entry's finish: after the completion and every payment, not later than now (P4-RULE-10 #1). */
function finishOrder(visit: VisitForSale, receivedAts: Date[], finishedAt: Date, now: Date): void {
  assertLateEntryOrder({
    startedAt: visit.started_at,
    completedAt: visit.completed_at,
    receivedAts,
    finishedAt,
    now,
  });
}

@Injectable()
export class SalesFinish {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly prisma: PrismaService,
    private readonly sales: Sales,
    private readonly salesRows: SalesRepository,
    private readonly refunds: RefundsRepository,
    private readonly methods: PaymentMethodsRepository,
    private readonly numbers: ReceiptNumbers,
    private readonly customers: Customers,
    private readonly registry: VisitsRegistry,
    private readonly dayLock: DayLock,
    private readonly payrollLock: PayrollLock,
    private readonly stock: StockLedger,
    private readonly jobs: Jobs,
    private readonly audit: Audit,
    private readonly view: SaleView,
    private readonly saleEvents: SaleEventCollector,
    private readonly clock: Clock,
  ) {}

  /**
   * FINISH. A `total_changed` rolls its transaction back, which would keep the old stored rates and amounts
   * and answer 409 again for ever (a switch or a rate changed after the screen showed the total): so the
   * stored total is repaired in a second short transaction (the sale row lock only) before the 409 carries
   * the new total (add-tax-service-charge D3 · D5 — the same repair as add-discount-codes D7).
   */
  async finish(viewer: SaleViewer, saleId: string, body: FinishRequest): Promise<SaleDto> {
    try {
      return await this.finishOnce(viewer, saleId, body);
    } catch (error) {
      if (error instanceof ProblemException && error.code === ErrorCode.TOTAL_CHANGED) {
        const total = await this.runner.run(async (tx) => {
          const sale = await this.salesRows.lockForUpdate(tx, saleId);
          if (sale === null || sale.status !== SaleStatus.OPEN) return null;
          return (await this.sales.recomputeTotals(tx, saleId)).total;
        });
        if (total !== null)
          throw new ProblemException(ErrorCode.TOTAL_CHANGED, 409, {
            context: { total_amount: wire(total) },
          });
      }
      throw error;
    }
  }

  private async finishOnce(
    viewer: SaleViewer,
    saleId: string,
    body: FinishRequest,
  ): Promise<SaleDto> {
    const { actor } = viewer;
    let warnings: WarningDto[] = [];
    await this.runner.run(async (tx) => {
      // 1. Read without a lock: FINISHED → the current state; CANCELLED → 409.
      const read = await this.salesRows.find(tx, saleId);
      if (read === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
      if (read.status === SaleStatus.FINISHED) {
        this.audit.skip();
        return;
      }
      if (read.status === SaleStatus.CANCELLED)
        throw new ProblemException(ErrorCode.INVALID_TRANSITION, 409, {
          context: { status: SaleStatus.CANCELLED },
        });
      // A late entry finishes at its entered time, which decides the two day locks, the receipt
      // month and the business date (add-late-entry design D4): required, and in order before the
      // locks; again at step 12 with the locked payments.
      const now = this.clock.now();
      const visitBefore =
        read.visit_id === null ? null : await this.registry.visits.read(tx, read.visit_id);
      const late = visitBefore?.is_late_entry === true;
      const finishedAt = late ? enteredTime(body.finished_at, 'finished_at') : now;
      if (visitBefore !== null && late)
        finishOrder(visitBefore, await this.sales.receivedAts(tx, read.id), finishedAt, now);
      const businessDate = businessDateOf(finishedAt);

      // 2. Day lock of the sale's business date (a visit crossing midnight checks the new day).
      await this.dayLock.assertOpen(tx, read.branch_id, businessDate);
      // 3. Payroll lock for a sale with SERVICE lines.
      const performers = (await this.sales.lines(tx, read.id))
        .filter((line) => line.line_type === SaleItemLineType.SERVICE && line.removed_at === null)
        .map((line) => line.performed_by_employee_id)
        .filter((id): id is string => id !== null);
      if (performers.length > 0)
        await this.payrollLock.assertNotFinalized(tx, {
          employee_ids: [...new Set(performers)],
          dates: [businessDate],
        });
      // 4. Sale FOR UPDATE; the state again (two FINISH at once: the second sees FINISHED).
      const sale = await this.sales.lockForUpdate(tx, read.id);
      if (sale.status === SaleStatus.FINISHED) {
        this.audit.skip();
        return;
      }
      if (sale.status === SaleStatus.CANCELLED)
        throw new ProblemException(ErrorCode.INVALID_TRANSITION, 409, {
          context: { status: SaleStatus.CANCELLED },
        });
      // 5. Visit FOR UPDATE through the port; a sale without a visit (P4-RULE-12) has none to lock.
      const visit =
        sale.visit_id === null ? null : await this.registry.visits.lockForUpdate(tx, sale.visit_id);
      // 6. A checkout actor (the performer, or the recorder of a reason-1 visit — no reason, D-VIS-06; the
      // creator of a sale without a visit — P4-RULE-03), or the override holder with a reason (the guard
      // let the caller in).
      const override =
        visit === null
          ? (await this.sales.creatorOf(tx, sale.id)) !== actor.user_id
          : visit.performed_by_employee_id !== actor.employee_id &&
            !isPhoneUnavailableRecorder(visit, actor.user_id);
      if (override && blank(body.override_reason))
        throw new ProblemException(ErrorCode.REASON_REQUIRED, 400);
      // 7. The visit must be COMPLETED; a sale without a visit needs at least one active line instead.
      if (visit === null) {
        const lines = await this.sales.lines(tx, sale.id);
        if (!lines.some((line) => line.removed_at === null))
          throw new ProblemException(ErrorCode.NO_LINES, 422);
      } else if (visit.status !== VisitStatus.COMPLETED)
        throw new ProblemException(ErrorCode.VISIT_NOT_COMPLETED, 422);
      // 10. Customer: match or create by phone; none when omitted (Skip).
      let customerId: string | null = null;
      if (body.customer !== undefined && body.customer !== null) {
        const match = await this.customers.matchOrCreate(tx, {
          phone: body.customer.phone,
          name: body.customer.name,
          actor_user_id: actor.user_id,
        });
        customerId = match.customer.id;
        warnings = [...match.warnings];
      }
      // 11. Totals under the sale lock; the total the screen showed must still hold.
      const totals = await this.sales.recomputeTotals(tx, sale.id);
      if (moneyFromWire(body.expected_total_amount) !== totals.total)
        throw new ProblemException(ErrorCode.TOTAL_CHANGED, 409, {
          context: { total_amount: wire(totals.total) },
        });
      // 12. Payments FOR UPDATE; three checks in this order (P4-RULE-10 #12, API Part 4 v1.4): full
      // payment and an excess only up to the non-cash payments (amount_mismatch), then the change at most
      // MAX_OVER_TRANSFER_CHANGE_AMOUNT for every caller, the override holder too (owner WR1) — the one
      // rule `finishRefusal`, which `SaleTotals.finish_allowed` reads too. A refusal rolls back before
      // step 13, so it takes no receipt or RF number.
      await this.sales.lockPayments(tx, sale.id);
      // A late entry re-checks the order of its times under the payments lock first (add-late-entry D4).
      if (visit !== null && late)
        finishOrder(visit, await this.sales.receivedAts(tx, sale.id), finishedAt, now);
      const refusal = finishRefusal(totals);
      if (refusal === ErrorCode.AMOUNT_MISMATCH)
        throw new ProblemException(ErrorCode.AMOUNT_MISMATCH, 422, {
          context: { remaining_amount: wire(totals.remaining) },
        });
      if (refusal === ErrorCode.CHANGE_TOO_LARGE)
        throw new ProblemException(ErrorCode.CHANGE_TOO_LARGE, 422, {
          context: {
            change_due_amount: wire(totals.change_due),
            max_change_amount: wire(MAX_OVER_TRANSFER_CHANGE_AMOUNT),
          },
        });
      // 13. The receipt number — the counter row is locked until commit.
      const receipt = await this.numbers.next(
        tx,
        sale.branch_id,
        ReceiptCounterKind.SALE,
        businessDate,
      );
      // 14. Status updates: the sale, then the visit (lines and totals were written before).
      await this.salesRows.finish(tx, sale.id, {
        at: finishedAt,
        by_user_id: actor.user_id,
        business_date: businessDate,
        receipt,
        customer_id: customerId,
        recorded_at: now,
      });
      // `visit.finished` is collected by the visit's own module inside this call (design D9).
      if (visit !== null) {
        await this.registry.visits.markFinished(tx, visit.id, finishedAt, now, {
          sale_id: sale.id,
          user_id: actor.user_id,
        });
      }
      // 15. The change of a non-cash over-transfer, returned in cash (owner B5 · D-PAY-05).
      let refundId: string | null = null;
      let refundNumber: string | null = null;
      if (totals.change_due > 0n) {
        const cash = await this.methods.byCode(tx, 'CASH');
        if (cash === null) throw new Error('the base seed has no CASH method');
        const rf = await this.numbers.next(
          tx,
          sale.branch_id,
          ReceiptCounterKind.REFUND,
          businessDate,
        );
        refundId = uuidV7(now.getTime());
        refundNumber = rf.number;
        await this.refunds.insert(tx, {
          id: refundId,
          client_request_id: uuidV7(now.getTime()),
          sale_id: sale.id,
          branch_id: sale.branch_id,
          kind: RefundKind.OVERPAYMENT_RETURN,
          payment_method_id: cash.id,
          amount: totals.change_due,
          reason: CHANGE_RETURN_REASON,
          receipt: rf,
          business_date: businessDate,
          refunded_at: finishedAt,
          refunded_by_user_id: actor.user_id,
          recorded_at: now,
        });
      }
      // 16. Stock: one SALE_OUT per active PRODUCT line at the sale's branch, posted by the one writer with the
      // level rows locked last, sorted (P6-RULE-02 · D-STK-06 · D-PAY-03). A removed line, a SERVICE line and a
      // TRANSPORT_FEE line post nothing; the quantity may go below zero and the result warns (P6-RULE-03).
      const sold = (await this.sales.lines(tx, sale.id)).flatMap((line) =>
        line.line_type === SaleItemLineType.PRODUCT &&
        line.removed_at === null &&
        line.product_id !== null
          ? [{ id: line.id, product_id: line.product_id, quantity: line.quantity }]
          : [],
      );
      if (sold.length > 0) {
        const posted = await this.stock.post(
          tx,
          actor.user_id,
          sold.map((line) => ({
            branch_id: sale.branch_id,
            product_id: line.product_id,
            movement_type: MovementType.SALE_OUT,
            quantity_delta: -line.quantity,
            ref: { sale_item_id: line.id },
            occurred_at: finishedAt,
          })),
        );
        warnings = [...warnings, ...posted.warnings];
      }
      // 17. The render jobs and the audit row, inside the transaction (none survive a rollback).
      await this.jobs.send<ReceiptRenderData>(tx, RECEIPT_RENDER, {
        entity_type: 'sales',
        entity_id: sale.id,
      });
      if (refundId !== null)
        await this.jobs.send<ReceiptRenderData>(tx, RECEIPT_RENDER, {
          entity_type: 'refunds',
          entity_id: refundId,
        });
      await this.audit.emit({
        action: SALE_FINISH,
        entity_type: 'sales',
        entity_id: sale.id,
        branch_id: sale.branch_id,
        after: {
          receipt_number: receipt.number,
          business_date: businessDate,
          total_amount: wire(totals.total),
          paid_amount: wire(totals.paid),
          customer_id: customerId,
          change_refund_number: refundNumber,
        },
        reason: override ? (body.override_reason ?? null) : null,
        actor_user_id: actor.user_id,
      });
      // The state check above returned before here for a FINISHED sale, so a repeat collects nothing.
      this.saleEvents.finished(
        {
          id: sale.id,
          branch_id: sale.branch_id,
          visit_id: sale.visit_id,
          receipt_number: receipt.number,
          business_date: businessDate,
        },
        await this.saleEvents.partiesOf(tx, sale.branch_id, visit),
        actor.user_id,
      );
    });
    const sale = await this.view.build(this.prisma, saleId, viewer, warnings);
    if (sale === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    return sale;
  }
}
