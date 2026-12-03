import { describe, expect, it } from 'vitest';

import { earnLineCommissions, largestRemainder } from './largest-remainder.js';

// add-payroll-runs task 1.6 — spec "Tiers are progressive; EARN lines are split by largest remainder"
// (P5-RULE-02 · P5-RULE-20): the parts always add up to the total.
const big = (values: number[]) => values.map((value) => BigInt(value));

describe('largestRemainder', () => {
  it('Ko Thura: 1,502 over 3,337 / 3,337 / 3,336 = 501 / 501 / 500', () => {
    expect(largestRemainder(1_502n, big([3_337, 3_337, 3_336]))).toStrictEqual(
      big([501, 501, 500]),
    );
  });

  it('Ko Min: 4,050 over 8,000 / 8,000 / 3,000 / 8,000 = 1,200 / 1,200 / 450 / 1,200', () => {
    expect(largestRemainder(4_050n, big([8_000, 8_000, 3_000, 8_000]))).toStrictEqual(
      big([1_200, 1_200, 450, 1_200]),
    );
  });

  it('equal remainders go to the lower tie rank, then to the earlier position', () => {
    expect(largestRemainder(100n, big([1, 1, 1]))).toStrictEqual(big([34, 33, 33]));
    expect(largestRemainder(100n, big([1, 1, 1]), [2, 0, 1])).toStrictEqual(big([33, 34, 33]));
    expect(largestRemainder(2n, big([1, 1, 1]), [2, 1, 0])).toStrictEqual(big([0, 1, 1]));
  });

  it('a zero total or all-zero weights give zeros; a zero weight gets nothing', () => {
    expect(largestRemainder(0n, big([5, 5]))).toStrictEqual(big([0, 0]));
    expect(largestRemainder(10n, big([0, 0]))).toStrictEqual(big([0, 0]));
    expect(largestRemainder(10n, big([0, 3]))).toStrictEqual(big([0, 10]));
    expect(largestRemainder(10n, [])).toStrictEqual([]);
  });

  it('refuses a negative total or weight', () => {
    expect(() => largestRemainder(-1n, big([1]))).toThrow(RangeError);
    expect(() => largestRemainder(1n, [-1n, 2n])).toThrow(RangeError);
  });

  it('property: the parts always add up to the total, each within one kyat of its exact share', () => {
    let seed = 20_261_201;
    const next = (limit: number): number => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return seed % limit;
    };
    for (let round = 0; round < 300; round += 1) {
      const weights = big(Array.from({ length: 1 + next(8) }, () => next(10_000)));
      const total = BigInt(next(5_000_000));
      const sum = weights.reduce((acc, weight) => acc + weight, 0n);
      const parts = largestRemainder(total, weights);
      expect(parts.reduce((acc, part) => acc + part, 0n)).toBe(sum === 0n ? 0n : total);
      weights.forEach((weight, index) => {
        if (sum === 0n) return;
        const floor = (total * weight) / sum;
        expect([floor, floor + 1n]).toContain(parts[index]);
      });
    }
  });
});

describe('earnLineCommissions', () => {
  const line = (sale_item_id: string, business_date: string, base: number) => ({
    sale_item_id,
    business_date,
    base_amount: BigInt(base),
  });

  it('Ko Thura: three lines at B2 share 1,502 as 501 / 501 / 500', () => {
    expect(
      earnLineCommissions(1_502n, [
        line('a', '2026-09-03', 3_337),
        line('b', '2026-09-04', 3_337),
        line('c', '2026-09-05', 3_336),
      ]),
    ).toStrictEqual(big([501, 501, 500]));
  });

  it('ties follow the sale date, then the sale item id, whatever the order of the input', () => {
    const lines = [
      line('z', '2026-09-02', 1),
      line('y', '2026-09-01', 1),
      line('x', '2026-09-01', 1),
    ];
    // 2 over three equal lines: the first two in (date, id) order, x and y, get the extra kyat.
    expect(earnLineCommissions(2n, lines)).toStrictEqual(big([0, 1, 1]));
  });

  it('a zero result shares nothing', () => {
    expect(earnLineCommissions(0n, [line('a', '2026-09-01', 8_000)])).toStrictEqual(big([0]));
    expect(earnLineCommissions(0n, [])).toStrictEqual([]);
  });
});
