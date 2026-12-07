import { Injectable } from '@nestjs/common';
import {
  ErrorCode,
  type Mmk,
  type PaymentCreate,
  type PaymentMethodDto,
  PaymentMethodStatus,
  SYSTEM_PAYMENT_METHOD_CODES,
  type SaleDto,
  SaleStatus,
  businessDateOf,
  moneyFromWire,
  moneyToWire,
  normalizeDigits,
  toMmtIso,
  toMmtIsoMillis,
} from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import { PrismaService } from '../../../common/database/prisma.service.js';
import { type Tx, TransactionRunner } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { uuidV7 } from '../../../common/http/uuid-v7.js';
import { DayLock } from '../../cash-closing/index.js';
import { Assignments, PeopleDirectory } from '../../people/index.js';
import { Audit, Idempotency } from '../../platform/index.js';
import { SaleEventCollector } from '../events/sale-event-collector.js';
import { assertLateEntryOrder, enteredTime } from '../late-entry/late-entry-times.js';
import { creatorCollectorOf, defaultCollectorOf } from './default-collector.js';
import { Sales, assertSaleOpen } from '../lines/sales.js';
import type { VisitForSale } from '../ports/visits-port.js';
import { VisitsRegistry } from '../ports/visits-registry.js';
import {
  type PaymentMethodListRow,
  PaymentMethodsRepository,
} from '../repositories/payment-methods.repository.js';
import { PaymentsRepository } from '../repositories/payments.repository.js';
import { type SaleViewer, SaleView } from '../view/sale-view.js';

// Payments on an OPEN sale (P4.PAY.02 / .03 · P4.PMT.01 · P4-RULE-09 · D-PAY-01 / 02 · design D4 / D7).
// Add: through Idempotency.run, locks in the one order — day lock → sale → payments → the reference
// lock — and every check after them. Void: the row is kept (D-DAT-05). Who may call them is decided by
// the guard (sale.finish_override or the checkout actors — design D2). On a late-entry visit the
// payment carries the entered `received_at`, and the day lock is taken on its date (add-late-entry
// design D4 · recorded reading 3).

/** The audit actions of the payment endpoints (their @Audited lists name the same constants). */
export const PAYMENT_ADD = 'payment.add';
export const PAYMENT_VOID = 'payment.void';
export const PAYMENT_COLLECTOR_CHANGE = 'payment.collector_change';

const blank = (text: string | null | undefined): boolean => (text ?? '').trim() === '';

export function toPaymentMethodDto(row: PaymentMethodListRow): PaymentMethodDto {
  return {
    id: row.id,
    code: row.code,
    name_mm: row.name_mm,
    name_en: row.name_en,
    kind: row.kind as PaymentMethodDto['kind'],
    is_cash: row.is_cash,
    requires_reference: row.requires_reference,
    requires_verification: row.requires_verification,
    reference_regex: row.reference_regex,
    is_system: SYSTEM_PAYMENT_METHOD_CODES.includes(row.code),
    sort_order: row.sort_order,
    status: row.status as PaymentMethodDto['status'],
    archived_at: row.archived_at === null ? null : toMmtIso(row.archived_at),
    // Milliseconds: a client echoes it as `expected_updated_at`, compared to the millisecond (API-IDEM-04).
    updated_at: toMmtIsoMillis(row.updated_at),
  };
}

/** A late entry's payment: after the completion (the start while STARTED), not later than now. */
function paymentOrder(visit: VisitForSale, receivedAt: Date, now: Date): void {
  assertLateEntryOrder({
    startedAt: visit.started_at,
    completedAt: visit.completed_at,
    receivedAts: [receivedAt],
    now,
  });
}

@Injectable()
export class Payments {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly prisma: PrismaService,
    private readonly idempotency: Idempotency,
    private readonly methods: PaymentMethodsRepository,
    private readonly payments: PaymentsRepository,
    private readonly sales: Sales,
    private readonly view: SaleView,
    private readonly registry: VisitsRegistry,
    private readonly dayLock: DayLock,
    private readonly assignments: Assignments,
    private readonly people: PeopleDirectory,
    private readonly saleEvents: SaleEventCollector,
    private readonly audit: Audit,
    private readonly clock: Clock,
  ) {}

  /** P4.PMT.01 — ACTIVE methods in sort_order, any staff member (Cash first — AD-POS-08). */
  async activeMethods(): Promise<{ items: PaymentMethodDto[] }> {
    return { items: (await this.methods.active(this.prisma)).map(toPaymentMethodDto) };
  }

  /** P4.PAY.02 — 201 Sale; a replay (same key, same fields) answers the current Sale. */
  async add(
    viewer: SaleViewer,
    saleId: string,
    body: PaymentCreate,
    key: string,
  ): Promise<{ replayed: boolean; sale: SaleDto }> {
    const { actor } = viewer;
    const amount = moneyFromWire(body.amount);
    const { replayed } = await this.runner.run((tx) =>
      this.idempotency.run(tx, {
        key,
        find: () => this.payments.findByClientRequestId(tx, key),
        same: (payment) =>
          payment.recorded_by_user_id === actor.user_id &&
          payment.sale_id === saleId &&
          payment.payment_method_id === body.payment_method_id &&
          payment.amount === amount,
        create: () => this.create(tx, viewer, saleId, body, key),
      }),
    );
    return { replayed, sale: await this.saleOf(viewer, saleId) };
  }

  private async create(
    tx: Tx,
    viewer: SaleViewer,
    saleId: string,
    body: PaymentCreate,
    key: string,
  ) {
    const { actor } = viewer;
    const now = this.clock.now();
    // The branch and the late-entry flag are learnt without a lock; the day lock is the first lock
    // (design D4). A late entry's received time is checked against the visit before the locks too.
    const unlocked = await this.sales.find(tx, saleId);
    if (unlocked === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    const visitBefore =
      unlocked.visit_id === null ? null : await this.registry.visits.read(tx, unlocked.visit_id);
    const late = visitBefore?.is_late_entry === true;
    const receivedAt = late ? enteredTime(body.received_at, 'received_at') : now;
    if (visitBefore !== null && late) paymentOrder(visitBefore, receivedAt, now);
    const day = businessDateOf(receivedAt);
    await this.dayLock.assertOpen(tx, unlocked.branch_id, day);
    const sale = await this.sales.lockForUpdate(tx, saleId);
    assertSaleOpen(sale, null);
    await this.payments.lockOfSale(tx, sale.id);

    const method = await this.methods.find(tx, body.payment_method_id);
    if (method?.status !== PaymentMethodStatus.ACTIVE || method.archived_at !== null)
      throw new ProblemException(ErrorCode.METHOD_INACTIVE, 422);

    // Reference (P4-RULE-09): trimmed and its Myanmar digits read as 0–9 first (AD-FMT-10); required,
    // then the method's format; one per method.
    const reference = blank(body.external_reference)
      ? null
      : normalizeDigits(body.external_reference as string).trim();
    if (method.requires_reference && reference === null)
      throw new ProblemException(ErrorCode.REFERENCE_REQUIRED, 422);
    if (
      reference !== null &&
      method.reference_regex !== null &&
      !new RegExp(method.reference_regex).test(reference)
    )
      throw new ProblemException(ErrorCode.REFERENCE_FORMAT, 422);
    if (reference !== null) {
      await this.payments.lockReference(tx, method.id, reference);
      const holder = await this.payments.referenceHolder(tx, method.id, reference);
      if (holder !== null)
        throw new ProblemException(ErrorCode.DUPLICATE_REFERENCE, 409, {
          context: {
            receipt_number:
              holder.sale_status === SaleStatus.FINISHED ? holder.receipt_number : null,
          },
        });
    }

    // Collected by: the default collector (the performer, or the reason-1 recorder; the creator on a sale
    // without a visit — P4-RULE-12) unless named; a named one ACTIVE and assigned to the branch today.
    const visit =
      sale.visit_id === null ? null : await this.registry.visits.read(tx, sale.visit_id);
    if (sale.visit_id !== null && visit === null)
      throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    // Again under the sale lock: a COMPLETE that ran meanwhile set the completed time.
    if (visit !== null && late) paymentOrder(visit, receivedAt, now);
    const collector =
      body.collected_by_employee_id ??
      (visit === null
        ? await creatorCollectorOf(this.people, await this.sales.creatorOf(tx, sale.id))
        : await defaultCollectorOf(this.people, visit));
    if (body.collected_by_employee_id !== undefined && body.collected_by_employee_id !== null) {
      const assigned = await this.assignments.isActiveAndAssigned(tx, {
        employee_id: collector,
        branch_id: sale.branch_id,
        date: day,
      });
      if (!assigned) throw new ProblemException(ErrorCode.NOT_ASSIGNED_TO_BRANCH, 422);
    }

    // A cash payment never exceeds what remains (non-cash may — owner B5).
    const amount = moneyFromWire(body.amount);
    if (method.is_cash) {
      const totals = await this.sales.totalsOf(tx, sale.id);
      if (amount > totals.remaining)
        throw new ProblemException(ErrorCode.AMOUNT_EXCEEDS_REMAINING, 422);
    }

    const id = uuidV7(now.getTime());
    await this.payments.insert(tx, {
      id,
      client_request_id: key,
      sale_id: sale.id,
      payment_method_id: method.id,
      amount,
      external_reference: reference,
      collected_by_employee_id: collector,
      received_at: receivedAt,
      recorded_at: now,
      recorded_by_user_id: actor.user_id,
    });
    await this.sales.recomputeTotals(tx, sale.id);
    await this.audit.emit({
      action: PAYMENT_ADD,
      entity_type: 'sales',
      entity_id: sale.id,
      branch_id: sale.branch_id,
      after: {
        payment_id: id,
        method: method.code,
        amount: moneyToWire(amount as Mmk),
        external_reference: reference,
        collected_by_employee_id: collector,
      },
      actor_user_id: actor.user_id,
    });
    await this.saleEvents.updated(tx, sale, visit, 'payments', actor.user_id);
    return {
      id,
      sale_id: sale.id,
      payment_method_id: method.id,
      amount,
      recorded_by_user_id: actor.user_id,
    };
  }

  /**
   * P4.PAY.03 — void with a reason while the sale is OPEN (FINISHED → 409 with `refund`); the row is
   * kept and stops counting. Voiding a voided payment changes nothing (200, no audit row).
   */
  async void(
    viewer: SaleViewer,
    paymentId: string,
    reason: string | null | undefined,
  ): Promise<SaleDto> {
    if (blank(reason)) throw new ProblemException(ErrorCode.REASON_REQUIRED, 400);
    const text = reason as string;
    const saleId = await this.runner.run(async (tx) => {
      const payment = await this.payments.find(tx, paymentId);
      if (payment === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
      const unlocked = await this.sales.find(tx, payment.sale_id);
      if (unlocked === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
      // A late entry's payment is voided on its own day (recorded reading 3), any other one today.
      const visit =
        unlocked.visit_id === null ? null : await this.registry.visits.read(tx, unlocked.visit_id);
      const day = businessDateOf(
        visit?.is_late_entry === true ? payment.received_at : this.clock.now(),
      );
      await this.dayLock.assertOpen(tx, unlocked.branch_id, day);
      const sale = await this.sales.lockForUpdate(tx, payment.sale_id);
      assertSaleOpen(sale, 'refund');
      await this.payments.lockOne(tx, payment.id);
      const current = await this.payments.find(tx, payment.id);
      if (current?.voided_at !== null) {
        this.audit.skip();
        return sale.id;
      }
      await this.payments.markVoided(tx, payment.id, {
        at: this.clock.now(),
        by_user_id: viewer.actor.user_id,
        reason: text,
      });
      await this.sales.recomputeTotals(tx, sale.id);
      await this.audit.emit({
        action: PAYMENT_VOID,
        entity_type: 'sales',
        entity_id: sale.id,
        branch_id: sale.branch_id,
        before: { payment_id: payment.id },
        reason: text,
        actor_user_id: viewer.actor.user_id,
      });
      await this.saleEvents.voided(tx, sale, visit, payment.id, viewer.actor.user_id);
      return sale.id;
    });
    return this.saleOf(viewer, saleId);
  }

  /**
   * P4.PAY.04 — change who collected a payment while the sale is OPEN (D-VIS-06 · P4-RULE-09 / 22). Locks
   * in the one order — day lock → sale → payment — and every check after them. The sale's state comes
   * first: a CANCELLED sale refuses even a voided payment (owner S17), and only on an OPEN sale does a
   * voided payment or the same collector answer 200 and write nothing (owner CL2).
   */
  async changeCollector(
    viewer: SaleViewer,
    paymentId: string,
    collectorId: string,
  ): Promise<SaleDto> {
    const saleId = await this.runner.run(async (tx) => {
      const payment = await this.payments.find(tx, paymentId);
      if (payment === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
      const unlocked = await this.sales.find(tx, payment.sale_id);
      if (unlocked === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
      // A late entry's payment is on its own day (recorded reading 2), any other one today.
      const visit =
        unlocked.visit_id === null ? null : await this.registry.visits.read(tx, unlocked.visit_id);
      const day = businessDateOf(
        visit?.is_late_entry === true ? payment.received_at : this.clock.now(),
      );
      await this.dayLock.assertOpen(tx, unlocked.branch_id, day);
      const sale = await this.sales.lockForUpdate(tx, payment.sale_id);
      assertSaleOpen(sale, 'adjustment');
      await this.payments.lockOne(tx, payment.id);
      const current = await this.payments.find(tx, payment.id);
      if (current === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
      if (current.voided_at !== null || current.collected_by_employee_id === collectorId) {
        this.audit.skip();
        return sale.id;
      }
      const assigned = await this.assignments.isActiveAndAssigned(tx, {
        employee_id: collectorId,
        branch_id: sale.branch_id,
        date: day,
      });
      if (!assigned) throw new ProblemException(ErrorCode.NOT_ASSIGNED_TO_BRANCH, 422);
      await this.payments.setCollector(tx, payment.id, collectorId);
      await this.audit.emit({
        action: PAYMENT_COLLECTOR_CHANGE,
        entity_type: 'sales',
        entity_id: sale.id,
        branch_id: sale.branch_id,
        before: {
          payment_id: payment.id,
          collected_by_employee_id: current.collected_by_employee_id,
        },
        after: { payment_id: payment.id, collected_by_employee_id: collectorId },
        actor_user_id: viewer.actor.user_id,
      });
      // The last write: `sale.updated` `payments`, ids only (P4-RULE-21 · Part 4 §10); none on a repeat, a voided
      // payment or a refusal, which return or throw above.
      await this.saleEvents.updated(tx, sale, visit, 'payments', viewer.actor.user_id);
      return sale.id;
    });
    return this.saleOf(viewer, saleId);
  }

  /** P4.REQ.01 — the payment the caller saved under a key, with its sale and visit. */
  async createdBy(
    userId: string,
    key: string,
  ): Promise<{ id: string; sale_id: string; visit_id: string | null } | null> {
    const payment = await this.payments.findByClientRequestId(this.prisma, key);
    if (payment?.recorded_by_user_id !== userId) return null;
    const sale = await this.sales.find(this.prisma, payment.sale_id);
    return { id: payment.id, sale_id: payment.sale_id, visit_id: sale?.visit_id ?? null };
  }

  private async saleOf(viewer: SaleViewer, saleId: string): Promise<SaleDto> {
    const sale = await this.view.build(this.prisma, saleId, viewer);
    if (sale === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    return sale;
  }
}
