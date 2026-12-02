import { Injectable } from '@nestjs/common';
import {
  type Mmk,
  type Purchase,
  PurchaseStatus,
  type WarningDto,
  businessDateOf,
  moneyToWire,
  toMmtIso,
  toMmtIsoMillis,
} from '@point/shared';

import type { GrantSet } from '../../../common/access/grant-set.js';
import { type ReadScope, inReadScope } from '../../../common/access/read-scope.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { DisplayNames } from '../../people/index.js';
import {
  type PurchaseItemRow,
  type PurchaseRow,
  PurchasesRepository,
} from '../repositories/purchases.repository.js';
import { branchIdsOf, lineTotal, subtotalsByBranch } from './purchase-rules.js';

// The response shape of a purchase (add-purchases design D8 · OpenAPI `Purchase`): the lines, the totals per
// branch, what the caller may do and the standing post request. The writes answer a caller who covers every
// line's branch (the guard saw to it — D2), so nothing is hidden there; a reader that sees only some branches
// gets the partial view (D8 · P6-RULE-08): the lines in scope, `other_branches`, no total and no actions.

export interface DetailOptions {
  /** The warnings of this write (`previous_month_pnl`, the ledger's). */
  readonly warnings?: readonly WarningDto[];
  /** POSTED: the source-4 expense of each branch, by branch id; a branch absent from it has none. */
  readonly expenseIds?: ReadonlyMap<string, string>;
  /** A send to admin of this very request: its audit row is written after the response is built (D6). */
  readonly requestedBy?: { readonly at: Date; readonly user_id: string };
  /** A read: the branches the caller sees (P6.PUR.03); a write answers everything (the guard covered every line). */
  readonly viewScope?: ReadScope;
}

const iso = (value: Date | null): string | null => (value === null ? null : toMmtIso(value));

@Injectable()
export class PurchaseDtos {
  constructor(
    private readonly repository: PurchasesRepository,
    private readonly names: DisplayNames,
  ) {}

  /** P6.PUR.03 shape — read in `db` (the caller's transaction after a write, so the new state shows). */
  async detail(
    db: Tx,
    row: PurchaseRow,
    grants: GrantSet,
    options: DetailOptions = {},
  ): Promise<Purchase> {
    const every = await this.repository.items(db, row.id);
    const scope = options.viewScope ?? 'all';
    const lines = every.filter((line) => inReadScope(scope, line.branch_id)).sort(byBranchCode);
    const hidden = every.length - lines.length;
    const supplier =
      row.supplier_id === null ? null : await this.repository.supplier(db, row.supplier_id);
    const request =
      row.status === PurchaseStatus.DRAFT
        ? (options.requestedBy ?? (await this.standingRequest(db, row)))
        : null;
    const locale = await this.names.callerLocale();
    const userIds = [
      row.created_by_user_id,
      row.posted_by_user_id,
      request === null ? null : request.user_id,
    ].filter((id): id is string => id !== null);
    const users = await this.names.ofUsers(userIds, locale);
    const user = (id: string) => ({ user_id: id, display_name: users.get(id) ?? '' });
    const branches = branchIdsOf(every);
    const draft = row.status === PurchaseStatus.DRAFT && hidden === 0;
    const covers = (code: string) => branches.every((branchId) => grants.covers(code, branchId));
    return {
      id: row.id,
      status: row.status as Purchase['status'],
      supplier: supplier === null ? null : { id: supplier.id, name: supplier.name },
      invoice_reference: row.invoice_reference,
      purchased_at: toMmtIso(row.purchased_at),
      business_date: businessDateOf(row.business_date),
      notes: row.notes,
      items: lines.map(lineDto),
      totals_by_branch: subtotalsByBranch(lines.map(valuesOf)).map((total) => ({
        branch_id: total.branch_id,
        line_count: total.line_count,
        quantity: total.quantity,
        amount: moneyToWire(total.total),
        expense_id: options.expenseIds?.get(total.branch_id) ?? null,
      })),
      other_branches: otherBranches(every, scope),
      partial_view: hidden > 0,
      total_amount: hidden > 0 ? null : moneyToWire(row.total_amount as Mmk),
      created_by: user(row.created_by_user_id),
      created_at: toMmtIso(row.created_at),
      post_requested:
        request === null ? null : { at: toMmtIso(request.at), by: user(request.user_id) },
      posted_at: iso(row.posted_at),
      posted_by: row.posted_by_user_id === null ? null : user(row.posted_by_user_id),
      cancelled_at: iso(row.cancelled_at),
      actions: {
        can_edit: draft && covers('purchase.update'),
        can_request_post: draft && covers('purchase.update'),
        can_post: draft && covers('purchase.post'),
        can_cancel: draft && covers('purchase.delete'),
      },
      warnings: [...(options.warnings ?? [])],
      updated_at: toMmtIsoMillis(row.updated_at),
    };
  }

  /** D6: the latest `purchase.request_post` row at or after `updated_at`, or null once an edit took it back. */
  private async standingRequest(
    db: Tx,
    row: PurchaseRow,
  ): Promise<{ at: Date; user_id: string } | null> {
    const found = await this.repository.latestRequest(db, row.id, row.updated_at);
    return found?.actor_user_id == null
      ? null
      : { at: found.occurred_at, user_id: found.actor_user_id };
  }
}

/** The lines in the order the page shows them: branch code, then creation time, then id (D8). */
const byBranchCode = (a: PurchaseItemRow, b: PurchaseItemRow): number =>
  a.branches.code.localeCompare(b.branches.code) ||
  a.created_at.getTime() - b.created_at.getTime() ||
  a.id.localeCompare(b.id);

/** The branches outside the caller's scope with their line counts, in branch id order (P6.PUR.03). */
function otherBranches(
  lines: readonly PurchaseItemRow[],
  scope: ReadScope,
): Purchase['other_branches'] {
  const counts = new Map<string, number>();
  for (const line of lines) {
    if (!inReadScope(scope, line.branch_id)) {
      counts.set(line.branch_id, (counts.get(line.branch_id) ?? 0) + 1);
    }
  }
  return [...counts]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([branch_id, line_count]) => ({ branch_id, line_count }));
}

/** A stored line as the money rules read it. */
export const valuesOf = (line: PurchaseItemRow) => ({
  branch_id: line.branch_id,
  quantity: line.quantity,
  unit_cost_amount: line.unit_cost_amount as Mmk,
});

function lineDto(line: PurchaseItemRow): Purchase['items'][number] {
  const product = line.products;
  return {
    id: line.id,
    branch_id: line.branch_id,
    product: {
      id: product.id,
      name_mm: product.name_mm,
      name_en: product.name_en,
      sku: product.sku,
      is_sellable: product.is_sellable,
      category_id: product.category_id,
    },
    quantity: line.quantity,
    unit_cost_amount: moneyToWire(line.unit_cost_amount as Mmk),
    line_total_amount: moneyToWire(lineTotal(valuesOf(line))),
  };
}
