import type { CountReviewFilter, CountReviewSummary } from '@point/shared';

// The arithmetic of a count (add-stock-counts design D7 · D8 · P6-RULE-10 · F-P6-03 · R2-19): the difference of a
// line, the review summary and the movements a post writes. Pure functions, so the money-adjacent rules are tested
// without a database.

/** What the arithmetic needs of a line. */
export interface CountedLine {
  readonly counted_quantity: number | null;
  readonly expected_quantity: number;
}

/** counted − expected; null while the line is not counted. */
export function differenceOf(line: CountedLine): number | null {
  return line.counted_quantity === null ? null : line.counted_quantity - line.expected_quantity;
}

/** The review filter of P6.CNT.06: every line, the lines not counted yet, or the counted lines that differ. */
export function matchesFilter(line: CountedLine, filter: CountReviewFilter): boolean {
  const difference = differenceOf(line);
  if (filter === 'uncounted') return difference === null;
  if (filter === 'different') return difference !== null && difference !== 0;
  return true;
}

/** The summary over every line, whatever the filter; `approx_cost_amount` is null here — the review fills it (`approxCostOf`, CN-R1 = A). */
export function summarise(lines: readonly CountedLine[]): CountReviewSummary {
  let counted = 0;
  let different = 0;
  let short = 0;
  let over = 0;
  for (const line of lines) {
    const difference = differenceOf(line);
    if (difference === null) continue;
    counted += 1;
    if (difference < 0) short += -difference;
    if (difference > 0) over += difference;
    if (difference !== 0) different += 1;
  }
  return {
    total: lines.length,
    counted,
    uncounted: lines.length - counted,
    different,
    short_quantity: short,
    over_quantity: over,
    approx_cost_amount: null,
  };
}

/** One COUNT_ADJUST of a post: the line and `quantity_delta` = counted − expected (never 0). */
export interface Adjustment {
  readonly item_id: string;
  readonly product_id: string;
  readonly quantity_delta: number;
}

/** The lines whose difference is not 0, in the order given; a line that is not counted has none (the post refuses it first). */
export function adjustmentsOf(
  lines: readonly (CountedLine & { readonly id: string; readonly product_id: string })[],
): Adjustment[] {
  return lines.flatMap((line) => {
    const difference = differenceOf(line);
    return difference === null || difference === 0
      ? []
      : [{ item_id: line.id, product_id: line.product_id, quantity_delta: difference }];
  });
}

/**
 * P6.CNT.06 — the approximate cost of the differences (add-purchases design D9 · owner CN-R1 = A): Σ |difference| ×
 * last unit cost over the counted lines whose cost is known, in whole MMK (`bigint`). A line that is not counted or has
 * no known cost is left out; null when no counted line has a known cost, and for a caller without costs (`null`).
 */
export function approxCostOf(
  lines: readonly (CountedLine & { readonly product_id: string })[],
  costs: ReadonlyMap<string, bigint> | null,
): bigint | null {
  if (costs === null) return null;
  let sum: bigint | null = null;
  for (const line of lines) {
    const difference = differenceOf(line);
    const cost = costs.get(line.product_id);
    if (difference === null || cost === undefined) continue;
    sum = (sum ?? 0n) + BigInt(Math.abs(difference)) * cost;
  }
  return sum;
}
