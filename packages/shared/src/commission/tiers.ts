// The one tier arithmetic of commission (add-commission-plans design D2 · P5-RULE-02 · P5-RULE-20 ·
// D-PLT-04 · CG-MONEY-01): amounts are `bigint` whole MMK, a rate is held in hundredths of a percent
// (12.5 % = 1250), and no `number` arithmetic touches money. The preview, the checkout estimate and the
// payroll run all call tierCommission, so no second formula exists.

/** A plan has 1 to 10 tiers (OpenAPI Part 5 `CommissionPlanCreate.tiers` `maxItems`). */
export const COMMISSION_TIERS_MAX = 10;

/** The machine strings of `tiers_invalid` `context.reason`, in the order the rules are read (CP3 = A). */
export const TIERS_INVALID_REASONS = [
  'first_not_zero',
  'gap',
  'overlap',
  'last_not_open',
  'middle_open',
  'range_empty',
  'rate_out_of_range',
  'rate_decimals',
] as const;
export type TiersInvalidReason = (typeof TIERS_INVALID_REASONS)[number];

/** One tier as a request or a table row carries it; `rate_percent` is a decimal such as 12.5 or "12.50". */
export interface TierInput {
  readonly from_amount: bigint | number;
  readonly to_amount: bigint | number | null;
  readonly rate_percent: number | string;
}

/** The first rule a tier list breaks; `tier_order` counts from 1. */
export interface TierViolation {
  readonly reason: TiersInvalidReason;
  readonly tier_order: number;
}

const PERCENT_SCALE = 10_000n; // a rate in hundredths of a percent ÷ 10,000 = the fraction
const FINE = 10n ** 10n; // the fine scale a rate is parsed to: 10 decimals
const FINE_MAX = 100n * FINE;

function amountOf(value: bigint | number): bigint {
  if (typeof value === 'bigint') return value;
  if (!Number.isSafeInteger(value)) throw new RangeError(`Not a whole amount: ${String(value)}`);
  return BigInt(value);
}

interface ParsedRate {
  /** The rate in hundredths of a percent (12.5 % = 1250n); cut at 2 decimals when `exact` is false. */
  readonly hundredths: bigint;
  /** The rate has at most 2 decimals. */
  readonly exact: boolean;
  /** 0 ≤ rate ≤ 100. */
  readonly inRange: boolean;
}

/**
 * A rate read from its decimal text — never `rate * 100`, which is a float product: 12.505 is not
 * exact, 12.5 is 1250n, 100.01 is out of range.
 */
function parseRate(rate: number | string): ParsedRate {
  if (typeof rate === 'number' && !Number.isFinite(rate))
    throw new RangeError('Rate is not finite');
  const text = typeof rate === 'number' ? rate.toFixed(10) : rate.trim();
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(text);
  if (match === null) throw new RangeError(`Not a decimal rate: ${String(rate)}`);
  const [, sign = '', whole = '0', fraction = ''] = match;
  const exact = !/[^0]/.test(fraction.slice(2));
  const fine = BigInt(whole) * FINE + BigInt(fraction.slice(0, 10).padEnd(10, '0'));
  const negative = sign === '-' && (fine > 0n || !exact);
  return {
    hundredths: (negative ? -fine : fine) / (FINE / 100n),
    exact,
    inRange: !negative && (fine < FINE_MAX || (fine === FINE_MAX && exact)),
  };
}

function assertCount(count: number): void {
  if (count < 1 || count > COMMISSION_TIERS_MAX) {
    throw new RangeError(`A plan has 1 to ${COMMISSION_TIERS_MAX} tiers, not ${count}`);
  }
}

/**
 * The first broken rule of a tier list, reading it tier by tier and within a tier in the order of
 * TIERS_INVALID_REASONS; `null` when the list is valid. Shape errors (no tier, more than 10, a
 * non-integer amount) are the caller's 400 `validation`, so they throw here.
 */
export function validateTiers(tiers: readonly TierInput[]): TierViolation | null {
  assertCount(tiers.length);
  const last = tiers.length - 1;
  let previousTo: bigint | null = null;
  for (const [index, tier] of tiers.entries()) {
    const from = amountOf(tier.from_amount);
    const to = tier.to_amount === null ? null : amountOf(tier.to_amount);
    const rate = parseRate(tier.rate_percent);
    const broken = (reason: TiersInvalidReason): TierViolation => ({
      reason,
      tier_order: index + 1,
    });
    if (index === 0 && from !== 0n) return broken('first_not_zero');
    if (index > 0 && previousTo !== null) {
      if (from > previousTo) return broken('gap');
      if (from < previousTo) return broken('overlap');
    }
    if (index === last && to !== null) return broken('last_not_open');
    if (index < last && to === null) return broken('middle_open');
    if (to !== null && to <= from) return broken('range_empty');
    if (!rate.inRange) return broken('rate_out_of_range');
    if (!rate.exact) return broken('rate_decimals');
    previousTo = to;
  }
  return null;
}

/** One tier that holds part of the base: its share and the commission of that share. */
export interface TierBreakdownRow {
  readonly tier_order: number;
  readonly from_amount: bigint;
  readonly to_amount: bigint | null;
  readonly rate_percent: number;
  readonly base_amount: bigint;
  readonly commission_amount: bigint;
}

export interface TierCommission {
  readonly commission_amount: bigint;
  /** `commission ÷ base × 100`, half-up to 4 decimals (15.0441); 0 for a zero base. */
  readonly effective_rate_percent: number;
  readonly tier_breakdown: readonly TierBreakdownRow[];
}

/** `n ÷ d` rounded half-up, for non-negative `n` and positive `d`. */
const divideHalfUp = (n: bigint, d: bigint): bigint => (2n * n + d) / (2n * d);

/**
 * The progressive commission of `base` under `tiers` (a valid list, in order): per tier
 * `round_half_up(share × rate ÷ 100)`, summed. A tier is listed when its share of the base is above 0
 * (so 2,250,001 under the Point plan lists tier 2 with base 1 and commission 0).
 */
export function tierCommission(tiers: readonly TierInput[], base: bigint): TierCommission {
  if (base < 0n) throw new RangeError('A base is never negative');
  const breakdown: TierBreakdownRow[] = [];
  let total = 0n;
  for (const [index, tier] of tiers.entries()) {
    const from = amountOf(tier.from_amount);
    const to = tier.to_amount === null ? null : amountOf(tier.to_amount);
    const parsed = parseRate(tier.rate_percent);
    if (!parsed.exact) throw new RangeError('A rate has at most 2 decimals');
    const rate = parsed.hundredths;
    const top = to === null || base < to ? base : to;
    const share = top - from;
    if (share <= 0n) continue;
    const commission = divideHalfUp(share * rate, PERCENT_SCALE);
    total += commission;
    breakdown.push({
      tier_order: index + 1,
      from_amount: from,
      to_amount: to,
      rate_percent: Number(rate) / 100,
      base_amount: share,
      commission_amount: commission,
    });
  }
  const tenThousandths = base === 0n ? 0n : divideHalfUp(total * 1_000_000n, base);
  return {
    commission_amount: total,
    effective_rate_percent: Number(tenThousandths) / 10_000,
    tier_breakdown: breakdown,
  };
}
