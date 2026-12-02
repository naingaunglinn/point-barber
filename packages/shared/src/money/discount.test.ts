import { describe, expect, it } from 'vitest';

import { DiscountType } from '../constants/status.js';
import { testMoney } from '../testing/money.js';
import { type DiscountLine, type DiscountSource, computeLineDiscounts } from './discount.js';

// add-discount-codes · "The discount is split over the eligible lines by largest remainder" and the
// percent / amount requirements (P4-RULE-06 · D-PAY-04 · OPEN-36). Values are the spec's scenarios.
const ks = testMoney;
const line = (id: string, sortOrder: number, value: bigint): DiscountLine => ({
  id,
  sort_order: sortOrder,
  amount: ks(value),
});
const percent = (p: number): DiscountSource => ({ type: DiscountType.PERCENT, percent: p });
const amount = (a: bigint): DiscountSource => ({ type: DiscountType.AMOUNT, amount: ks(a) });
const haircutShave = [line('haircut', 1, 8000n), line('shave', 2, 3000n)];

describe('computeLineDiscounts', () => {
  it('Scenario: Two lines, one leftover kyat — OFF15 on 8,000 + 3,000 gives 1,700 = 1,236 + 464', () => {
    const result = computeLineDiscounts(haircutShave, percent(15), 100);
    expect(result.discount).toBe(1700n);
    expect(result.eligible).toBe(11000n);
    expect(result.per_line.get('haircut')).toBe(1236n);
    expect(result.per_line.get('shave')).toBe(464n);
  });

  it('Scenario: A fixed amount over two lines — FB2000 gives 1,455 + 545', () => {
    const result = computeLineDiscounts(haircutShave, amount(2000n), 100);
    expect(result.discount).toBe(2000n);
    expect(result.per_line.get('haircut')).toBe(1455n);
    expect(result.per_line.get('shave')).toBe(545n);
  });

  it('Scenario: A tie goes to the lower sort order — 1,000 over three 2,000 lines', () => {
    const lines = [line('c', 3, 2000n), line('a', 1, 2000n), line('b', 2, 2000n)];
    const result = computeLineDiscounts(lines, amount(1000n), 100);
    expect([...lines.map((l) => result.per_line.get(l.id))]).toStrictEqual([333n, 334n, 333n]);
    expect(result.per_line.get('a')).toBe(334n);
  });

  it('Scenario: The cut at the eligible amount — BIG5000 on 3,000 gives 3,000', () => {
    const result = computeLineDiscounts([line('shave', 1, 3000n)], amount(5000n), 100);
    expect(result.discount).toBe(3000n);
    expect(result.per_line.get('shave')).toBe(3000n);
  });

  it('Scenario: The cut of a rounded percent — 6,950 at 100 % gives 6,950, not 7,000', () => {
    const result = computeLineDiscounts([line('x', 1, 6950n)], percent(100), 100);
    expect(result.discount).toBe(6950n);
  });

  it('Scenario: 100 percent — FREE100 on 11,000 gives 11,000', () => {
    expect(computeLineDiscounts(haircutShave, percent(100), 100).discount).toBe(11000n);
  });

  it('Scenario: A discount that rounds to 0 — 2,000 at 10 % with R = 500', () => {
    const result = computeLineDiscounts([line('wash', 1, 2000n)], percent(10), 500);
    expect(result.discount).toBe(0n);
    expect(result.per_line.get('wash')).toBe(0n);
  });

  it('Scenario: A base of 0 gives 0, and no lines give an empty split', () => {
    expect(computeLineDiscounts([line('free', 1, 0n)], amount(500n), 100).discount).toBe(0n);
    const none = computeLineDiscounts([], percent(10), 100);
    expect(none.discount).toBe(0n);
    expect(none.per_line.size).toBe(0);
  });

  it('Scenario: Another unit — 12 % of 10,000 at R = 500 / 50 / 1', () => {
    const lines = [line('cut', 1, 10000n)];
    expect([500, 50, 1].map((r) => computeLineDiscounts(lines, percent(12), r).discount)).toEqual([
      1000n,
      1200n,
      1200n,
    ]);
  });

  it('Scenario: The result does not depend on the order the lines are passed in', () => {
    const forward = computeLineDiscounts(haircutShave, percent(15), 100);
    const backward = computeLineDiscounts([...haircutShave].reverse(), percent(15), 100);
    expect([...backward.per_line]).toStrictEqual([...forward.per_line]);
  });

  it('refuses a rounding unit that is not a choice', () => {
    expect(() => computeLineDiscounts(haircutShave, percent(15), 75)).toThrow(RangeError);
  });
});
