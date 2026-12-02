import { Injectable } from '@nestjs/common';
import {
  type CursorPage,
  type Mmk,
  type RefundDto,
  type RefundListItemDto,
  type RefundListQuery,
  ErrorCode,
  businessDateOf,
  moneyToWire,
  toMmtIso,
} from '@point/shared';

import { type ReadScope, inReadScope } from '../../../common/access/read-scope.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { DisplayNames } from '../../people/index.js';
import { type RefundReadRow, RefundsRepository } from '../repositories/refunds.repository.js';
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

// The refund reads P4.RFD.01 and P4.RFD.03 (add-refunds design D1 · D8): the list is scope-filtered in
// its query and bounded by `limit + 1` rows; the detail adds the items. The create comes in the next part.
@Injectable()
export class Refunds {
  constructor(
    private readonly refunds: RefundsRepository,
    private readonly names: DisplayNames,
  ) {}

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
