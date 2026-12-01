import {
  type Mmk,
  WarningCode,
  type WarningDto,
  businessDateOf,
  multiplyMoney,
  sumMoney,
  todayMmt,
} from '@point/shared';

// The pure rules of a purchase (add-purchases design D5 · D7 · D8 · P6-RULE-08): the line total, the totals per
// branch, the earlier-month warning. Money is whole MMK and goes through the money helpers (CG-MONEY-01 / 03); the
// wire limit of a line or purchase total was already refused by the schema (reading 7), so `moneyToWire` is exact.

export interface LineValues {
  readonly branch_id: string;
  readonly quantity: number;
  readonly unit_cost_amount: Mmk;
}

/** The total of one line: quantity × unit cost (the helper of packages/shared/src/money — CG-MONEY-03). */
export const lineTotal = (line: Pick<LineValues, 'quantity' | 'unit_cost_amount'>): Mmk =>
  multiplyMoney(line.unit_cost_amount, line.quantity);

/** Σ of the line totals. */
export const sumOf = (lines: readonly Pick<LineValues, 'quantity' | 'unit_cost_amount'>[]): Mmk =>
  sumMoney(lines.map(lineTotal));

export interface BranchSubtotal {
  readonly branch_id: string;
  readonly line_count: number;
  readonly quantity: number;
  readonly total: Mmk;
}

/** One row per branch, ordered by branch id (the order the expenses are written in — D7 step 4). */
export function subtotalsByBranch(lines: readonly LineValues[]): BranchSubtotal[] {
  const rows = new Map<string, LineValues[]>();
  for (const line of lines) rows.set(line.branch_id, [...(rows.get(line.branch_id) ?? []), line]);
  return [...rows]
    .map(([branch_id, own]) => ({
      branch_id,
      line_count: own.length,
      quantity: own.reduce((sum, line) => sum + line.quantity, 0),
      total: sumOf(own),
    }))
    .sort((a, b) => (a.branch_id < b.branch_id ? -1 : a.branch_id > b.branch_id ? 1 : 0));
}

/** The distinct branches of the lines, in id order — the audit row's single branch and the event's rooms. */
export const branchIdsOf = (lines: readonly Pick<LineValues, 'branch_id'>[]): string[] =>
  [...new Set(lines.map((line) => line.branch_id))].sort();

/**
 * PU2 ★: a purchase date in a month before the current Myanmar month warns `previous_month_pnl { date }` — the
 * P&L of that month changes. The date is the purchase's `business_date` (the MMT calendar date of `purchased_at`).
 */
export function previousMonthWarning(purchasedAt: Date, now: Date): WarningDto[] {
  const date = businessDateOf(purchasedAt);
  return date.slice(0, 7) < todayMmt(now).slice(0, 7)
    ? [{ code: WarningCode.PREVIOUS_MONTH_PNL, params: { date } }]
    : [];
}
