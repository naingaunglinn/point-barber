import type { Mmk } from './mmk.js';

/**
 * `total ÷ count` as a whole kyat, half up (16,666.67 → 16,667) — the average per visit of reports ① and ②
 * (add-reports-sales owner RS-M1 = A · CG-MONEY-05), on integers, never a float. Null when `count` is 0
 * ("no visit, no average"). A negative total (a refund larger than the period's sales) rounds away from
 * zero at the half, as `changePercent` does. The rule ID goes at the call site.
 */
export function divideMoneyHalfUp(total: Mmk, count: bigint): Mmk | null {
  if (count <= 0n) return null;
  const negative = total < 0n;
  const top = negative ? -total : total;
  let quotient = top / count;
  if (2n * (top % count) >= count) quotient += 1n;
  return (negative && quotient !== 0n ? -quotient : quotient) as Mmk;
}
