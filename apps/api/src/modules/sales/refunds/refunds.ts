import { Injectable } from '@nestjs/common';
import {
  type CursorPage,
  ErrorCode,
  FieldIssueCode,
  type Mmk,
  PaymentMethodStatus,
  type RefundCreate,
  type RefundDto,
  RefundKind,
  type RefundListItemDto,
  type RefundListQuery,
  type SaleItemLineType,
  SaleStatus,
  businessDateOf,
  moneyFromWire,
  moneyToWire,
  normalizeDigits,
  sumMoney,
  toMmtIso,
} from '@point/shared';

import { type ReadScope, inReadScope } from '../../../common/access/read-scope.js';
import { Clock } from '../../../common/clock/clock.js';
import { PrismaService } from '../../../common/database/prisma.service.js';
import { type Tx, TransactionRunner } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { uuidV7 } from '../../../common/http/uuid-v7.js';
import { DayLock } from '../../cash-closing/index.js';
import { DisplayNames } from '../../people/index.js';
import { Audit, Idempotency, Jobs } from '../../platform/index.js';
import { ReceiptNumbers } from '../finish/receipt-numbers.js';
import { RECEIPT_RENDER, type ReceiptRenderData } from '../receipts/receipt-render.job.js';
import { Sales } from '../lines/sales.js';
import { PaymentMethodsRepository } from '../repositories/payment-methods.repository.js';
import { PaymentsRepository } from '../repositories/payments.repository.js';
import { type RefundReadRow, RefundsRepository } from '../repositories/refunds.repository.js';
import { SaleItemsRepository } from '../repositories/sale-items.repository.js';
import { type RefundLine, RefundCaps } from './refund-caps.js';
import { decodeRefundCursor, encodeRefundCursor } from './refund-cursor.js';
import { isAutomaticChange } from './refund-flags.js';

/** The audit action of a manual refund (P4-RULE-21 · design D7). */
export const REFUND_CREATE = 'refund.create';

const EMPTY_PAGE: CursorPage<RefundListItemDto> = { items: [], next_cursor: null, total: null };

const wire = (amount: bigint): number => moneyToWire(amount as Mmk);

/** The branches a list reads: null = every branch; an empty list = none (a branch outside the scope). */
function branchesOf(scope: ReadScope, requested: string | undefined): readonly string[] | null {
  if (requested === undefined) return scope === 'all' ? null : scope;
  return inReadScope(scope, requested) ? [requested] : [];
}

const blank = (text: string | null | undefined): boolean => (text ?? '').trim() === '';
const ZERO = 0n as Mmk;

/** What a replay compares, and the id it answers (API-IDEM-02). */
interface StoredRefund {
  readonly id: string;
  readonly sale_id: string;
  readonly kind: number;
  readonly amount: bigint;
  readonly refunded_by_user_id: string;
}

// The refund reads P4.RFD.01 and P4.RFD.03 (add-refunds design D1 · D8): the list is scope-filtered in
// its query and bounded by `limit + 1` rows; the detail adds the items. The create (P4.RFD.02, design
// D3) takes its locks in the one order — key, day, sale row, receipt counter — and checks after them.
@Injectable()
export class Refunds {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly prisma: PrismaService,
    private readonly idempotency: Idempotency,
    private readonly refunds: RefundsRepository,
    private readonly items: SaleItemsRepository,
    private readonly payments: PaymentsRepository,
    private readonly methods: PaymentMethodsRepository,
    private readonly sales: Sales,
    private readonly numbers: ReceiptNumbers,
    private readonly dayLock: DayLock,
    private readonly audit: Audit,
    private readonly jobs: Jobs,
    private readonly clock: Clock,
    private readonly names: DisplayNames,
  ) {}

  /** P4.RFD.02 — 201 with the refund; a replay (same key, fields and caller) answers it with 200. */
  async create(
    userId: string,
    body: RefundCreate,
    key: string,
  ): Promise<{ replayed: boolean; refund: RefundDto }> {
    const asked =
      body.kind === RefundKind.SALE_REFUND
        ? sumMoney(body.items.map((item) => moneyFromWire(item.amount)))
        : moneyFromWire(body.amount);
    const { replayed, row } = await this.runner.run((tx) =>
      this.idempotency.run<StoredRefund>(tx, {
        key,
        find: () => this.refunds.findByClientRequestId(tx, key),
        same: (stored) =>
          stored.refunded_by_user_id === userId &&
          stored.sale_id === body.sale_id &&
          stored.kind === body.kind &&
          stored.amount === asked,
        create: () => this.write(tx, userId, body, key),
      }),
    );
    return { replayed, refund: await this.get(this.prisma, row.id) };
  }

  private async write(
    tx: Tx,
    userId: string,
    body: RefundCreate,
    key: string,
  ): Promise<StoredRefund> {
    // 1. Now, once; the branch is learnt without a lock.
    const now = this.clock.now();
    const businessDate = businessDateOf(now);
    const unlocked = await this.sales.find(tx, body.sale_id);
    if (unlocked === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    // 2. The shared day lock, then 422 day_closed. 3. No payroll lock (P4-RULE-14).
    await this.dayLock.assertOpen(tx, unlocked.branch_id, businessDate);
    // 4. The sale row; only a FINISHED sale is refunded (no correction path: nothing corrects the others).
    const sale = await this.sales.lockForUpdate(tx, body.sale_id);
    if (sale.status !== SaleStatus.FINISHED)
      throw new ProblemException(ErrorCode.INVALID_TRANSITION, 409, {
        context: { status: sale.status },
      });

    // 5. Every check, after the locks: reason, method, reference, then the limits.
    if (blank(body.reason)) throw new ProblemException(ErrorCode.REASON_REQUIRED, 400);
    const method = await this.methods.find(tx, body.payment_method_id);
    if (method?.status !== PaymentMethodStatus.ACTIVE || method.archived_at !== null)
      throw new ProblemException(ErrorCode.METHOD_INACTIVE, 422);
    const reference = blank(body.external_reference)
      ? null
      : normalizeDigits(body.external_reference as string).trim();
    // Kind 2 always names the transfer it returns, whatever the method (P4-RULE-14).
    const referenceNeeded =
      method.requires_reference || body.kind === RefundKind.OVERPAYMENT_RETURN;
    if (reference === null && referenceNeeded)
      throw new ProblemException(ErrorCode.REFERENCE_REQUIRED, 422);
    if (
      reference !== null &&
      method.reference_regex !== null &&
      !new RegExp(method.reference_regex).test(reference)
    )
      throw new ProblemException(ErrorCode.REFERENCE_FORMAT, 422);

    const sums = await this.refunds.itemSums(tx, sale.id);
    const lines = (await this.items.ofSale(tx, sale.id))
      .filter((line) => line.removed_at === null)
      .map((line): RefundLine => {
        const sum = sums.find((candidate) => candidate.sale_item_id === line.id);
        return {
          id: line.id,
          line_type: line.line_type as SaleItemLineType,
          quantity: line.quantity,
          net: (line.line_total_amount ?? 0n) as Mmk,
          refunded_amount: sum?.amount ?? ZERO,
          refunded_quantity: sum?.quantity ?? 0,
        };
      });
    const requested = body.kind === RefundKind.SALE_REFUND ? body.items : [];
    requested.forEach((item, index) => {
      if (!lines.some((line) => line.id === item.sale_item_id))
        throw new ProblemException(ErrorCode.VALIDATION, 400, {
          errors: [{ field: `items[${index}].sale_item_id`, code: FieldIssueCode.INVALID_VALUE }],
        });
    });
    const checked = RefundCaps.check({
      kind: body.kind,
      lines,
      items: requested.map((item) => ({
        sale_item_id: item.sale_item_id,
        quantity: item.quantity,
        amount: moneyFromWire(item.amount),
      })),
      total_amount: sale.total_amount as Mmk,
      kind1_refunded: sumMoney(sums.map((sum) => sum.amount)),
      non_cash_paid: (await this.payments.nonCashTotalOfSale(tx, sale.id)) as Mmk,
      amount: body.kind === RefundKind.OVERPAYMENT_RETURN ? moneyFromWire(body.amount) : undefined,
    });
    if (!checked.ok)
      throw new ProblemException(ErrorCode.REFUND_EXCEEDS_REMAINING, 422, {
        context: {
          sale_item_id: checked.sale_item_id,
          remaining_amount: moneyToWire(checked.remaining_amount),
        },
      });

    // 6. The number, after every check (a refusal takes none). 7. The rows.
    const receipt = await this.numbers.next(tx, sale.branch_id, 2, businessDate);
    const id = uuidV7(now.getTime());
    await this.refunds.insert(tx, {
      id,
      client_request_id: key,
      sale_id: sale.id,
      branch_id: sale.branch_id,
      kind: body.kind,
      payment_method_id: method.id,
      amount: checked.amount,
      reason: body.reason,
      external_reference: reference,
      receipt,
      business_date: businessDate,
      refunded_at: now,
      refunded_by_user_id: userId,
      recorded_at: now,
    });
    await this.refunds.insertItems(
      tx,
      id,
      checked.items.map((item) => ({
        id: uuidV7(now.getTime()),
        sale_item_id: item.sale_item_id,
        quantity: item.quantity,
        amount: item.amount,
      })),
    );
    // 9. The receipt job and the audit row (D7), inside the transaction: a rollback leaves neither.
    // The stock leg (step 8) comes with its own part.
    await this.jobs.send<ReceiptRenderData>(tx, RECEIPT_RENDER, {
      entity_type: 'refunds',
      entity_id: id,
    });
    await this.audit.emit({
      action: REFUND_CREATE,
      entity_type: 'refunds',
      entity_id: id,
      branch_id: sale.branch_id,
      after: {
        refund_receipt_number: receipt.number,
        kind: body.kind,
        business_date: businessDate,
        sale_id: sale.id,
        payment_method_id: method.id,
        amount: moneyToWire(checked.amount),
      },
      reason: body.reason,
      actor_user_id: userId,
    });
    return {
      id,
      sale_id: sale.id,
      kind: body.kind,
      amount: checked.amount,
      refunded_by_user_id: userId,
    };
  }

  /** P4.RFD.01 — newest first; a `branch_id` outside the scope is an empty page, not an error. */
  async list(
    db: Tx,
    scope: ReadScope,
    query: RefundListQuery,
  ): Promise<CursorPage<RefundListItemDto>> {
    const branchIds = branchesOf(scope, query.branch_id);
    if (branchIds !== null && branchIds.length === 0) return EMPTY_PAGE;
    const rows = await this.refunds.list(db, {
      branch_ids: branchIds,
      from: query.from,
      to: query.to,
      kind: query.kind,
      sale_id: query.sale_id,
      q: query.q,
      after: query.cursor === undefined ? undefined : decodeRefundCursor(query.cursor),
      take: query.limit + 1,
    });
    const page = rows.slice(0, query.limit);
    const last = page[page.length - 1];
    const users = await this.names.ofUsers(
      page.map((row) => row.refunded_by_user_id),
      await this.names.callerLocale(),
    );
    return {
      items: page.map((row) => this.listItem(row, users)),
      next_cursor:
        rows.length > query.limit && last !== undefined ? encodeRefundCursor(last) : null,
      total: null,
    };
  }

  /** P4.RFD.03 — one refund with its items; the access guard has checked the branch (404 outside). */
  async get(db: Tx, id: string): Promise<RefundDto> {
    const row = await this.refunds.findRead(db, id);
    if (row === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    const items = await this.refunds.itemsOfRefund(db, id);
    const locale = await this.names.callerLocale();
    const [users, employees] = await Promise.all([
      this.names.ofUsers([row.refunded_by_user_id], locale),
      this.names.ofEmployees(
        items.flatMap((item) =>
          item.performed_by_employee_id === null ? [] : [item.performed_by_employee_id],
        ),
        locale,
      ),
    ]);
    return {
      ...this.listItem(row, users),
      external_reference: row.external_reference,
      reason: row.reason,
      items: items.map((item) => ({
        id: item.id,
        sale_item_id: item.sale_item_id,
        line_type: item.line_type as RefundDto['items'][number]['line_type'],
        description_mm: item.description_mm,
        description_en: item.description_en,
        performed_by:
          item.performed_by_employee_id === null
            ? null
            : {
                id: item.performed_by_employee_id,
                display_name: employees.get(item.performed_by_employee_id) ?? '',
              },
        quantity: item.quantity,
        amount: wire(item.amount),
      })),
      warnings: [],
      created_at: toMmtIso(row.created_at),
    };
  }

  private listItem(row: RefundReadRow, users: ReadonlyMap<string, string>): RefundListItemDto {
    return {
      id: row.id,
      sale_id: row.sale_id,
      original_receipt_number: row.original_receipt_number ?? '',
      branch_id: row.branch_id,
      kind: row.kind as RefundListItemDto['kind'],
      payment_method: {
        id: row.method.id,
        code: row.method.code,
        name_mm: row.method.name_mm,
        name_en: row.method.name_en,
        kind: row.method.kind as RefundListItemDto['payment_method']['kind'],
      },
      amount: wire(row.amount),
      refund_receipt_number: row.refund_receipt_number,
      business_date: businessDateOf(row.business_date),
      refunded_at: toMmtIso(row.refunded_at),
      refunded_by: {
        user_id: row.refunded_by_user_id,
        display_name: users.get(row.refunded_by_user_id) ?? '',
      },
      automatic_change: isAutomaticChange(row, row.sale_finished_at),
    };
  }
}
