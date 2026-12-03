import { Injectable } from '@nestjs/common';
import {
  type CursorPage,
  ErrorCode,
  type Mmk,
  type Purchase,
  type PurchaseListItem,
  type PurchaseListQuery,
  PurchaseStatus,
  businessDateOf,
  moneyToWire,
  toMmtIso,
} from '@point/shared';

import type { GrantSet } from '../../../common/access/grant-set.js';
import type { ReadScope } from '../../../common/access/read-scope.js';
import { PrismaService } from '../../../common/database/prisma.service.js';
import { decodeCursor, encodeCursor } from '../../../common/http/cursor.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { isUuid } from '../../../common/http/uuid-v7.js';
import { Expenses } from '../../finance/index.js';
import { DisplayNames } from '../../people/index.js';
import { PurchasesRepository } from '../repositories/purchases.repository.js';
import { PurchaseDtos } from './purchase-dtos.js';

// The two purchase reads P6.PUR.01 / 03 (add-purchases design D8 · P6-RULE-01 · P6-RULE-08 · API-PERM-03 ·
// API-DATA-05). Access was decided by the guard (`@CanView('purchase')`, any line's branch); what is left is the
// partial view: a purchase with a line at a branch outside the caller's `purchase` scope shows only the lines in
// scope, no total and no actions, and its list row no total.

/** The default of P6.PUR.01 `status`: DRAFT and POSTED. */
const DEFAULT_STATUSES = [PurchaseStatus.DRAFT, PurchaseStatus.POSTED];

@Injectable()
export class PurchaseReads {
  constructor(
    private readonly prisma: PrismaService,
    private readonly repository: PurchasesRepository,
    private readonly dtos: PurchaseDtos,
    private readonly names: DisplayNames,
    private readonly expenses: Expenses,
  ) {}

  /** P6.PUR.01 — a page of the purchases with a line in `scope`; keyset on the sort key then id. */
  async list(query: PurchaseListQuery, scope: ReadScope): Promise<CursorPage<PurchaseListItem>> {
    const { rows, total } = await this.repository.page(this.prisma, {
      scope,
      statuses: query.status ?? DEFAULT_STATUSES,
      branch_id: query.branch_id,
      supplier_id: query.supplier_id,
      from: query.from,
      to: query.to,
      q: query.q,
      post_requested: query.post_requested,
      sort: query.sort,
      after: query.cursor === undefined ? undefined : decodeCursor(query.cursor),
      limit: query.limit,
    });
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    const users = await this.names.ofUsers(
      page.map((row) => row.created_by_user_id),
      await this.names.callerLocale(),
    );
    const items = page.map((row): PurchaseListItem => {
      const partial = row.visible_count < row.line_count;
      return {
        id: row.id,
        status: row.status as PurchaseListItem['status'],
        supplier:
          row.supplier_id === null ? null : { id: row.supplier_id, name: row.supplier_name ?? '' },
        invoice_reference: row.invoice_reference,
        purchased_at: toMmtIso(row.purchased_at),
        business_date: businessDateOf(row.business_date),
        branch_ids: row.branch_ids,
        line_count: row.line_count,
        total_amount: partial ? null : moneyToWire(row.total_amount as Mmk),
        partial_view: partial,
        created_by: {
          user_id: row.created_by_user_id,
          display_name: users.get(row.created_by_user_id) ?? '',
        },
        post_requested_at: row.post_requested_at === null ? null : toMmtIso(row.post_requested_at),
        posted_at: row.posted_at === null ? null : toMmtIso(row.posted_at),
      };
    });
    return {
      items,
      next_cursor: rows.length > query.limit && last !== undefined ? encodeCursor(last.id) : null,
      total,
    };
  }

  /** P6.PUR.03 — the visible lines, the totals per branch and what the caller may do. */
  async get(id: string, scope: ReadScope, grants: GrantSet): Promise<Purchase> {
    const row = isUuid(id) ? await this.repository.find(this.prisma, id) : null;
    if (row === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    return this.dtos.detail(this.prisma, row, grants, {
      viewScope: scope,
      ...(row.status === PurchaseStatus.POSTED
        ? { expenseIds: await this.expenses.forPurchase(this.prisma, id) }
        : {}),
    });
  }
}
