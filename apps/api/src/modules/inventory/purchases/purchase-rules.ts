import { WarningCode, type WarningDto, businessDateOf, todayMmt } from '@point/shared';

// The pure rules of a purchase (add-purchases design D5 · D7 · D8 · P6-RULE-08): the line total, the totals per
// branch, the earlier-month warning. Money is whole MMK and sums are computed with `BigInt` (CG-MONEY-01); the
// wire limit of a line or purchase total was already refused by the schema (reading 7), so `Number()` is exact.

export interface LineValues {
  readonly branch_id: string;
  readonly quantity: number;
  readonly unit_cost_amount: bigint | number;
}

/** The total of one line: quantity × unit cost. */
export const lineTotal = (line: Pick<LineValues, 'quantity' | 'unit_cost_amount'>): bigint =>
  BigInt(line.quantity) * BigInt(line.unit_cost_amount);

/** Σ of the line totals. */
export const sumOf = (lines: readonly Pick<LineValues, 'quantity' | 'unit_cost_amount'>[]): bigint =>
  lines.reduce((sum, line) => sum + lineTotal(line), 0n);

export interface BranchSubtotal {
  readonly branch_id: string;
  readonly line_count: number;
  readonly quantity: number;
  readonly amount: bigint;
}

/** One row per branch, ordered by branch id (the order the expenses are written in — D7 step 4). */
export function subtotalsByBranch(lines: readonly LineValues[]): BranchSubtotal[] {
  const rows = new Map<string, { line_count: number; quantity: number; amount: bigint }>();
  for (const line of lines) {
    const row = rows.get(line.branch_id) ?? { line_count: 0, quantity: 0, amount: 0n };
    rows.set(line.branch_id, {
      line_count: row.line_count + 1,
      quantity: row.quantity + line.quantity,
      amount: row.amount + lineTotal(line),
    });
  }
  return [...rows]
    .map(([branch_id, row]) => ({ branch_id, ...row }))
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
