import { describe, expect, it } from 'vitest';

import { estimateFromTotals, monthOf, tierPosition, windowInMonth } from './estimate.js';
import { type TierInput, tierCommission } from './tiers.js';
import { monthBounds } from '../time/month-bounds.js';

// add-commission-estimate task 1.3 — D2 · "The estimate is the marginal tier commission…" · "The period-to-date base
// counts the assignment's own days…" · "The estimates of a month add up…" (owner C12 · P5-RULE-02 · CG-TEST-02).
// The values are those of the spec scenarios; T(x) is tierCommission(POINT, x).

const POINT: TierInput[] = [
  { from_amount: 0, to_amount: 2_250_000, rate_percent: 15 },
  { from_amount: 2_250_000, to_amount: null, rate_percent: 20 },
];
const POINT_V2 = POINT;
const ROW_TIERS = [
  { tier_order: 1, from_amount: 0n, to_amount: 2_250_000n, rate_percent: '15' },
  { tier_order: 2, from_amount: 2_250_000n, to_amount: null, rate_percent: '20' },
] as const;
const T = (base: bigint): bigint => tierCommission(POINT_V2, base).commission_amount;

describe('add-commission-estimate · monthOf and monthBounds (Myanmar calendar month)', () => {
  it('monthOf keeps the year and the month of a business date', () => {
    expect(monthOf('2026-10-31')).toBe('2026-10');
    expect(monthOf('2026-11-01')).toBe('2026-11');
  });

  it.each([
    ['2026-02-10', '2026-02-01', '2026-02-28'],
    ['2028-02-10', '2028-02-01', '2028-02-29'],
    ['2026-04-30', '2026-04-01', '2026-04-30'],
    ['2026-10-05', '2026-10-01', '2026-10-31'],
    ['2026-12-31', '2026-12-01', '2026-12-31'],
  ])('%s is in %s – %s', (date, first, last) => {
    expect(monthBounds(date)).toStrictEqual({ first, last });
  });
});

describe('add-commission-estimate · windowInMonth', () => {
  const OCT = { first: '2026-10-01', last: '2026-10-31' };

  it('a row that covers the whole month gives the month', () => {
    expect(windowInMonth({ effective_from: '2026-09-01', effective_to: null }, OCT)).toStrictEqual({
      from: '2026-10-01',
      to: '2026-10-31',
    });
  });

  it('a row that starts on 03/Oct gives 03/Oct – 31/Oct (Ko Min)', () => {
    expect(windowInMonth({ effective_from: '2026-10-03', effective_to: null }, OCT)).toStrictEqual({
      from: '2026-10-03',
      to: '2026-10-31',
    });
  });

  it('a row that ends inside the month ends the window', () => {
    expect(
      windowInMonth({ effective_from: '2026-09-01', effective_to: '2026-10-14' }, OCT),
    ).toStrictEqual({ from: '2026-10-01', to: '2026-10-14' });
  });

  it('a row that ended on 14/Sep and one that starts on 01/Nov do not meet October', () => {
    expect(
      windowInMonth({ effective_from: '2026-08-01', effective_to: '2026-09-14' }, OCT),
    ).toBeNull();
    expect(windowInMonth({ effective_from: '2026-11-01', effective_to: null }, OCT)).toBeNull();
  });

  it('a one-day row on the first or the last day of the month still meets it', () => {
    expect(
      windowInMonth({ effective_from: '2026-09-30', effective_to: '2026-10-01' }, OCT),
    ).toStrictEqual({ from: '2026-10-01', to: '2026-10-01' });
    expect(windowInMonth({ effective_from: '2026-10-31', effective_to: null }, OCT)).toStrictEqual({
      from: '2026-10-31',
      to: '2026-10-31',
    });
  });
});

describe('add-commission-estimate · tierPosition', () => {
  const at = (base: bigint) => tierPosition(ROW_TIERS, base);

  it('0 is in the first tier with 2,250,000 to the next', () => {
    const position = at(0n);
    expect(position.current.tier_order).toBe(1);
    expect(position.next?.tier_order).toBe(2);
    expect(position.next?.remaining_amount).toBe(2_250_000n);
  });

  it('19,000 is in the first tier', () => {
    const position = at(19_000n);
    expect(position.current.tier_order).toBe(1);
    expect(position.next?.remaining_amount).toBe(2_231_000n);
  });

  it('2,249,999 is in the first tier with 1 to go (reading 7)', () => {
    const position = at(2_249_999n);
    expect(position.current.tier_order).toBe(1);
    expect(position.next?.remaining_amount).toBe(1n);
  });

  it('exactly 2,250,000 is in the 20 % tier and there is no next tier', () => {
    const position = at(2_250_000n);
    expect(position.current.tier_order).toBe(2);
    expect(position.next).toBeNull();
  });

  it('2,265,000 is in the top tier', () => {
    const position = at(2_265_000n);
    expect(position.current.rate_percent).toBe('20');
    expect(position.next).toBeNull();
  });

  it('a single-tier plan has a current tier and no next tier', () => {
    const position = tierPosition(
      [{ tier_order: 1, from_amount: 0n, to_amount: null, rate_percent: '12.5' }],
      500_000n,
    );
    expect(position.current.tier_order).toBe(1);
    expect(position.next).toBeNull();
  });

  it('a negative base is refused', () => {
    expect(() => at(-1n)).toThrow(RangeError);
  });
});

describe('add-commission-estimate · estimateFromTotals', () => {
  it.each([
    ['the owner example C12', 2_240_000n, 30_000n, 5_500n],
    ['a sale inside the first tier', 0n, 15_000n, 2_250n],
    ['the sale that ends on the threshold', 2_240_000n, 10_000n, 1_500n],
    ['the first sale above the threshold', 2_250_000n, 10_000n, 2_000n],
    ['one kyat step inside the threshold', 2_249_990n, 20n, 3n],
    ['half-up applies to the totals', 10_000n, 10n, 2n],
    ['a zero base', 10_000n, 0n, 0n],
    ['Ko Min from 03/Oct', 11_000n, 8_000n, 1_200n],
    ['Ko Aung after 25,000 earlier today', 2_265_000n, 30_000n, 6_000n],
  ])('%s: PTD %s + base %s gives %s', (_name, ptd, base, expected) => {
    expect(estimateFromTotals(POINT, ptd, base)).toBe(expected);
  });

  it('uses the tierCommission of the two totals and nothing else', () => {
    expect(estimateFromTotals(POINT, 2_240_000n, 30_000n)).toBe(T(2_270_000n) - T(2_240_000n));
    expect(T(2_270_000n)).toBe(341_500n);
    expect(T(2_240_000n)).toBe(336_000n);
  });

  it('refuses a negative total', () => {
    expect(() => estimateFromTotals(POINT, -1n, 10n)).toThrow(RangeError);
    expect(() => estimateFromTotals(POINT, 10n, -1n)).toThrow(RangeError);
  });
});

describe('add-commission-estimate · the estimates of a month add up', () => {
  const sequence = (sales: readonly bigint[]): { estimates: bigint[]; total: bigint } => {
    let ptd = 0n;
    const estimates = sales.map((base) => {
      const estimate = estimateFromTotals(POINT, ptd, base);
      ptd += base;
      return estimate;
    });
    return { estimates, total: ptd };
  };

  it("Ko Aung's September: 1,500 + 1,500 = T(20,000) = 3,000", () => {
    const { estimates, total } = sequence([10_000n, 10_000n]);
    expect(estimates).toStrictEqual([1_500n, 1_500n]);
    expect(estimates.reduce((a, b) => a + b, 0n)).toBe(T(total));
    expect(T(total)).toBe(3_000n);
  });

  it('a month that crosses the threshold: 336,000 + 5,500 + 2,000 = T(2,280,000) = 343,500', () => {
    const { estimates, total } = sequence([2_240_000n, 30_000n, 10_000n]);
    expect(estimates).toStrictEqual([336_000n, 5_500n, 2_000n]);
    expect(estimates.reduce((a, b) => a + b, 0n)).toBe(343_500n);
    expect(T(total)).toBe(343_500n);
  });

  it('property: 200 seeded sequences of 1 – 40 sales of 1 – 3,000,000 add up, each estimate is not negative', () => {
    let seed = 20_261_005;
    const next = (): number => {
      seed = (seed * 1_664_525 + 1_013_904_223) % 4_294_967_296;
      return seed / 4_294_967_296;
    };
    for (let run = 0; run < 200; run += 1) {
      const count = 1 + Math.floor(next() * 40);
      const sales = Array.from({ length: count }, () => BigInt(1 + Math.floor(next() * 3_000_000)));
      const { estimates, total } = sequence(sales);
      expect(estimates.every((estimate) => estimate >= 0n)).toBe(true);
      expect(estimates.reduce((a, b) => a + b, 0n)).toBe(T(total));
    }
  });
});
