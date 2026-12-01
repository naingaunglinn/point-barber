import { describe, expect, it } from 'vitest';

import {
  COMMISSION_TIERS_MAX,
  TIERS_INVALID_REASONS,
  type TierInput,
  tierCommission,
  validateTiers,
} from './tiers.js';

// add-commission-plans task 1.4 — "Tier rules — contiguous, progressive, whole kyat" and "Preview
// commission — progressive tiers, half-up per tier, rate to 4 decimals" (P5-RULE-03 · P5-RULE-20 ·
// D-PLT-04). The bases 2,270,000 and the rest are test-built, not the fixture rows.

const sumOf = (values: bigint[]): bigint => values.reduce((a, b) => a + b, 0n);
const POINT: TierInput[] = [
  { from_amount: 0, to_amount: 2_250_000, rate_percent: 15 },
  { from_amount: 2_250_000, to_amount: null, rate_percent: 20 },
];
const flat = (rate: number | string): TierInput[] => [
  { from_amount: 0, to_amount: null, rate_percent: rate },
];
const tier = (from: number, to: number | null, rate = 15): TierInput => ({
  from_amount: from,
  to_amount: to,
  rate_percent: rate,
});

describe('add-commission-plans · validateTiers', () => {
  it('accepts the Point plan', () => {
    expect(validateTiers(POINT)).toBeNull();
  });

  it.each([
    ['first_not_zero', [tier(1_000, null)], 1],
    ['gap', [tier(0, 2_250_000), tier(2_300_000, null)], 2],
    ['overlap', [tier(0, 2_250_000), tier(2_000_000, null)], 2],
    ['last_not_open', [tier(0, 2_250_000), tier(2_250_000, 5_000_000)], 2],
    ['middle_open', [tier(0, null), tier(2_250_000, null)], 1],
    ['range_empty', [tier(0, 2_250_000), tier(2_250_000, 2_250_000), tier(2_250_000, null)], 2],
    ['rate_out_of_range', flat(100.01), 1],
    ['rate_decimals', flat(12.505), 1],
  ] as const)('refuses %s at the tier that breaks it', (reason, tiers, order) => {
    expect(validateTiers(tiers)).toStrictEqual({ reason, tier_order: order });
  });

  it('names the eight reasons in the order the rules are read', () => {
    expect(TIERS_INVALID_REASONS).toStrictEqual([
      'first_not_zero',
      'gap',
      'overlap',
      'last_not_open',
      'middle_open',
      'range_empty',
      'rate_out_of_range',
      'rate_decimals',
    ]);
  });

  it('reports the first rule found when several are broken, tier by tier', () => {
    expect(validateTiers([tier(1_000, null, 200), tier(5, null)])).toStrictEqual({
      reason: 'first_not_zero',
      tier_order: 1,
    });
    // Within one tier the order of the list decides: a last tier that is closed beats an empty range.
    expect(validateTiers([tier(0, 0)])).toStrictEqual({ reason: 'last_not_open', tier_order: 1 });
    // A rate out of range and with 3 decimals is out of range.
    expect(validateTiers(flat(100.001))).toStrictEqual({
      reason: 'rate_out_of_range',
      tier_order: 1,
    });
  });

  it.each([
    ['0 %', 0],
    ['100 %', 100],
    ['12.50', 12.5],
    ['12.50 as text', '12.50'],
    ['12.500 as text', '12.500'],
  ])('accepts the rate %s', (_name, rate) => {
    expect(validateTiers(flat(rate))).toBeNull();
  });

  it.each([
    ['12.505', 12.505, 'rate_decimals'],
    ['100.01', 100.01, 'rate_out_of_range'],
    ['-0.01', -0.01, 'rate_out_of_range'],
    ['12.505 as text', '12.505', 'rate_decimals'],
  ] as const)('refuses the rate %s', (_name, rate, reason) => {
    expect(validateTiers(flat(rate))?.reason).toBe(reason);
  });

  it('holds 1 to 10 tiers and throws outside (the schema answers 400 first)', () => {
    const ten = Array.from({ length: COMMISSION_TIERS_MAX }, (_, i) =>
      tier(i * 100, i === COMMISSION_TIERS_MAX - 1 ? null : (i + 1) * 100),
    );
    expect(validateTiers(ten)).toBeNull();
    expect(() => validateTiers([])).toThrow(RangeError);
    expect(() => validateTiers([...ten, tier(1_000, null)])).toThrow(RangeError);
    expect(() => validateTiers([tier(0.5, null)])).toThrow(RangeError);
  });
});

describe('add-commission-plans · tierCommission', () => {
  it('splits 2,270,000 across the threshold: 337,500 + 4,000 = 341,500, rate 15.0441', () => {
    const result = tierCommission(POINT, 2_270_000n);
    expect(result.commission_amount).toBe(341_500n);
    expect(result.effective_rate_percent).toBe(15.0441);
    expect(result.tier_breakdown).toStrictEqual([
      {
        tier_order: 1,
        from_amount: 0n,
        to_amount: 2_250_000n,
        rate_percent: 15,
        base_amount: 2_250_000n,
        commission_amount: 337_500n,
      },
      {
        tier_order: 2,
        from_amount: 2_250_000n,
        to_amount: null,
        rate_percent: 20,
        base_amount: 20_000n,
        commission_amount: 4_000n,
      },
    ]);
  });

  it('on the threshold: one row at 2,250,000, two rows at 2,250,001 (1 x 20 % rounds to 0)', () => {
    const on = tierCommission(POINT, 2_250_000n);
    expect(on.commission_amount).toBe(337_500n);
    expect(on.tier_breakdown).toHaveLength(1);
    const over = tierCommission(POINT, 2_250_001n);
    expect(over.commission_amount).toBe(337_500n);
    expect(
      over.tier_breakdown.map((row) => [row.base_amount, row.commission_amount]),
    ).toStrictEqual([
      [2_250_000n, 337_500n],
      [1n, 0n],
    ]);
  });

  it('rounds half-up per tier: 10,010 at 15 % is 1,502', () => {
    expect(tierCommission(POINT, 10_010n).commission_amount).toBe(1_502n);
  });

  it('rounds half-up at 12.5 %: 10,004 gives 1,251 and the rate 12.5050', () => {
    const result = tierCommission(flat(12.5), 10_004n);
    expect(result.commission_amount).toBe(1_251n);
    expect(result.effective_rate_percent).toBe(12.505);
  });

  it('gives nothing for a zero base: 0, rate 0, no breakdown row', () => {
    expect(tierCommission(POINT, 0n)).toStrictEqual({
      commission_amount: 0n,
      effective_rate_percent: 0,
      tier_breakdown: [],
    });
  });

  it('refuses a negative base and a rate with 3 decimals', () => {
    expect(() => tierCommission(POINT, -1n)).toThrow(RangeError);
    expect(() => tierCommission(flat(12.505), 100n)).toThrow(RangeError);
  });

  // A seeded generator, so a failure repeats; the code under test never uses a float for money.
  it('holds for 300 generated plans: sum of the breakdown = total, monotone, rate 0 to 100', () => {
    let seed = 20_261_130;
    const next = (max: number): number => {
      seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0;
      return seed % max;
    };
    for (let run = 0; run < 300; run += 1) {
      const count = 1 + next(COMMISSION_TIERS_MAX);
      let from = 0;
      const tiers: TierInput[] = [];
      for (let index = 0; index < count; index += 1) {
        const to = from + 1 + next(500_000);
        tiers.push({
          from_amount: from,
          to_amount: index === count - 1 ? null : to,
          rate_percent: `${next(100)}.${String(next(100)).padStart(2, '0')}`,
        });
        from = to;
      }
      expect(validateTiers(tiers)).toBeNull();
      for (const base of [0n, 1n, BigInt(next(3_000_000)), BigInt(next(3_000_000)) * 7n]) {
        const result = tierCommission(tiers, base);
        const sum = sumOf(result.tier_breakdown.map((row) => row.commission_amount));
        expect(sum).toBe(result.commission_amount);
        const covered = sumOf(result.tier_breakdown.map((row) => row.base_amount));
        expect(covered).toBe(base);
        expect(result.effective_rate_percent).toBeGreaterThanOrEqual(0);
        expect(result.effective_rate_percent).toBeLessThanOrEqual(100);
        expect(typeof result.commission_amount).toBe('bigint');
        expect(tierCommission(tiers, base + 1_000n).commission_amount).toBeGreaterThanOrEqual(
          result.commission_amount,
        );
      }
    }
  });
});
