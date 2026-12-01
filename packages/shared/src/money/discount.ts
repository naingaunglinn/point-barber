import { DiscountType } from '../constants/status.js';
import type { Mmk } from './mmk.js';
import { allocateLargestRemainder, minMoney, percentOfRounded, sumMoney } from './money.js';

// The pure discount rule (P4-RULE-06 · D-PAY-04 · OPEN-36 · add-discount-codes design D4). The caller
// passes the eligible lines only: transport-fee lines and removed lines are left out by the caller.
// `add-discount-requests` calls it with its approved lines.

/** One eligible line: its id, its place in the sale and `unit_price_amount` × `quantity`. */
export interface DiscountLine {
  readonly id: string;
  readonly sort_order: number;
  readonly amount: Mmk;
}

/** The value of a discount: a percent of 1 – 100 or a whole-kyat amount. */
export type DiscountSource =
  | { readonly type: typeof DiscountType.PERCENT; readonly percent: number }
  | { readonly type: typeof DiscountType.AMOUNT; readonly amount: Mmk };

export interface LineDiscounts {
  /** The whole discount, cut to `eligible`. */
  readonly discount: Mmk;
  /** Σ of the eligible line amounts. */
  readonly eligible: Mmk;
  /** `line_discount_amount` of each eligible line, by line id. */
  readonly per_line: Map<string, Mmk>;
}

/**
 * The discount of a sale and its split over the eligible lines. PERCENT (1): `min(percentOfRounded(base, p,
 * R), base)`; AMOUNT (2): `min(value, base)`; 0 for a 0 base. The split is by largest remainder in
 * `sort_order` order, so Σ per_line = discount.
 */
export function computeLineDiscounts(
  eligible: readonly DiscountLine[],
  source: DiscountSource,
  roundTo: number,
): LineDiscounts {
  const lines = [...eligible].sort((a, b) => a.sort_order - b.sort_order);
  const base = sumMoney(lines.map((line) => line.amount));
  let discount = sumMoney([]);
  if (base > 0n) {
    discount = minMoney(
      source.type === DiscountType.PERCENT
        ? percentOfRounded(base, source.percent, roundTo)
        : source.amount,
      base,
    );
  }
  const shares = allocateLargestRemainder(
    discount,
    lines.map((line) => line.amount),
  );
  const perLine = new Map<string, Mmk>();
  lines.forEach((line, index) => {
    const share = shares[index];
    if (share !== undefined) perLine.set(line.id, share);
  });
  return { discount, eligible: base, per_line: perLine };
}
