// Percent arithmetic on integers (add-reports-sales design D4 · RS4 ★ · CG-MONEY-04): the ratio is computed as
// bigint hundredths of a percent and rounded half up at the third decimal — away from zero for a negative
// change, as `formatPercent` rounds — never through a float.

/**
 * `(current − previous) ÷ previous × 100` to 2 decimals half-up; null when `previous` is 0 or null
 * (39,000 against 8,000 → 387.5; 5,000 against 0 → null). Percent values are not money, so the answer is a
 * number of at most two decimals.
 */
export function changePercent(current: bigint, previous: bigint | null): number | null {
  if (previous === null || previous === 0n) return null;
  return percentOf(current - previous, previous);
}

/** `part ÷ whole × 100` to 2 decimals half-up; null when `whole` is 0 (66.67 for 2 of 3). */
export function ratePercent(part: bigint, whole: bigint): number | null {
  if (whole === 0n) return null;
  return percentOf(part, whole);
}

function percentOf(numerator: bigint, denominator: bigint): number {
  const negative = (numerator < 0n) !== (denominator < 0n);
  const top = (numerator < 0n ? -numerator : numerator) * 10_000n;
  const bottom = denominator < 0n ? -denominator : denominator;
  let hundredths = top / bottom;
  if (2n * (top % bottom) >= bottom) hundredths += 1n;
  if (hundredths === 0n) return 0;
  return Number(negative ? -hundredths : hundredths) / 100;
}
