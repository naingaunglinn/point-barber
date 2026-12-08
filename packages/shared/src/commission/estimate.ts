import type { BusinessDate } from '../time/instant.js';
import { type TierInput, tierCommission } from './tiers.js';

// add-commission-estimate design D2 (P5-RULE-02 · P4-RULE-20 · owner C12 · CG-MONEY-01 · CG-MONEY-03 · D-PLT-15): the pure
// functions the checkout estimate, `My earnings` and the dashboard share, beside `tierCommission` of add-commission-plans.
// Dates are `YYYY-MM-DD` calendar strings (Myanmar dates; no offset arithmetic); money is a `bigint` of whole MMK.
// `monthBounds` of `time/month-bounds.ts` gives the first and last day of the month of a business date.

/** `2026-10-31` → `2026-10`: the Myanmar calendar month of a business date. */
export function monthOf(date: BusinessDate): string {
  const match = /^(\d{4}-\d{2})-\d{2}$/.exec(date);
  if (match === null) throw new RangeError(`Not a business date: ${date}`);
  return match[1] ?? '';
}

/** The days of an assignment inside a month (owner C5): both ends are inclusive; `null` when they do not meet. */
export function windowInMonth(
  row: { readonly effective_from: BusinessDate; readonly effective_to: BusinessDate | null },
  month: { readonly first: BusinessDate; readonly last: BusinessDate },
): { from: BusinessDate; to: BusinessDate } | null {
  const from = row.effective_from > month.first ? row.effective_from : month.first;
  const end = row.effective_to ?? month.last;
  const to = end < month.last ? end : month.last;
  return from > to ? null : { from, to };
}

/** The tier fields `tierPosition` reads; a row of `ActiveAssignment.tiers` has them. */
export interface PositionTier {
  readonly from_amount: bigint;
  readonly to_amount: bigint | null;
}

export interface TierPosition<T extends PositionTier> {
  readonly current: T;
  /** The tier after `current` and the amount still to reach it; `null` in the top tier. */
  readonly next: (T & { readonly remaining_amount: bigint }) | null;
}

/**
 * `current` = the tier with `from_amount ≤ base` and (`to_amount` null or `base < to_amount`): at exactly the
 * threshold the base is in the upper tier (recorded reading 7); `next` = the tier after it with
 * `remaining_amount = next.from_amount − base`.
 */
export function tierPosition<T extends PositionTier>(
  tiers: readonly T[],
  base: bigint,
): TierPosition<T> {
  if (base < 0n) throw new RangeError('A base is never negative');
  const index = tiers.findIndex(
    (tier) => tier.from_amount <= base && (tier.to_amount === null || base < tier.to_amount),
  );
  const current = tiers[index];
  if (current === undefined) throw new RangeError('No tier holds the base');
  const following = tiers[index + 1];
  if (following === undefined) return { current, next: null };
  const start = following.from_amount;
  return { current, next: { ...following, remaining_amount: start - base } };
}

/**
 * The marginal commission of `base` after `ptd` was already earned in the month:
 * T(ptd + base) − T(ptd). One place for the formula (D2); half-up is applied to the two totals, never to the sale.
 */
export function estimateFromTotals(tiers: readonly TierInput[], ptd: bigint, base: bigint): bigint {
  if (ptd < 0n || base < 0n) throw new RangeError('A base is never negative');
  const upper = tierCommission(tiers, ptd + base).commission_amount;
  const lower = tierCommission(tiers, ptd).commission_amount;
  return upper - lower;
}
