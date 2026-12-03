import type { Mmk } from '@point/shared';

// The daily rate of an absent or unpaid-leave day (P5-RULE-07 · P5-RULE-20 · D-PAYR-05 · reading 4):
// `round_half_up(basic × portion ÷ divisor)` in one integer step, so there is one rounding and no float.

/** `payroll.absent_daily_rate_basis`: 1 = ÷ 30, 2 = ÷ 26, 3 = ÷ the days with an active shift. */
export const AbsentRateBasis = { BASIC_30: 1, BASIC_26: 2, SCHEDULED_DAYS: 3 } as const;
export type AbsentRateBasis = (typeof AbsentRateBasis)[keyof typeof AbsentRateBasis];

const FIXED_DIVISOR = { [AbsentRateBasis.BASIC_30]: 30n, [AbsentRateBasis.BASIC_26]: 26n } as const;

/**
 * `basic` is the monthly salary effective on the item date, `portion` 1 (a day) or 0.5 (half a day), and
 * `scheduledDays` the distinct dates with an active shift in that calendar month (used by basis 3 only;
 * 0 gives a rate of 0 rather than a division by zero). Half-up on a `.5`.
 */
export function dailyRate(
  basis: AbsentRateBasis,
  basic: Mmk,
  portion: 0.5 | 1,
  scheduledDays: number,
): Mmk {
  const halves = BigInt(portion * 2); // 1 or 2 — 0.5 and 1 are exact in binary
  const divisor =
    basis === AbsentRateBasis.SCHEDULED_DAYS ? BigInt(scheduledDays) : FIXED_DIVISOR[basis];
  if (divisor <= 0n) return 0n as Mmk;
  const numerator = basic * halves;
  const denominator = divisor * 2n;
  return ((numerator * 2n + denominator) / (denominator * 2n)) as Mmk;
}
