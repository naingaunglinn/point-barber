import { describe, expect, expectTypeOf, it } from 'vitest';

import { formatMoney } from '../format/money.js';
import { testMoney } from '../testing/money.js';
import type { Mmk } from './mmk.js';
import {
  MAX_OVER_TRANSFER_CHANGE_AMOUNT,
  allocateLargestRemainder,
  maxMoney,
  minMoney,
  moneyFromWire,
  moneyToWire,
  multiplyMoney,
  negateMoney,
  parseMoneyInput,
  percentOfRounded,
  subtractMoney,
  sumMoney,
} from './money.js';

// ui-foundation · "Money is an integer end to end in front-end code"
// (D-PLT-04 · API-DATA-02 · AD-IMPL-05 · AD-FORM-11 · CG-MONEY-02).
describe('parseMoneyInput', () => {
  it.each(['7,000', '7000', '7 000', '၇,၀၀၀', ' 7,000 '])(
    'Scenario: Accepted forms of 7,000 — %j',
    (text) => {
      expect(parseMoneyInput(text)).toBe(7000n);
    },
  );

  it.each(['7000.50', '-500', '7k', '7,,000', ',7000', '7000,', '7.000', '+500', '٧٠٠٠'])(
    'Scenario: Rejected forms — %j',
    (text) => {
      expect(parseMoneyInput(text)).toBe('amount_invalid');
    },
  );

  it('Scenario: Empty is not zero', () => {
    expect(parseMoneyInput('')).toBeNull();
    expect(parseMoneyInput('   ')).toBeNull();
    expect(parseMoneyInput('0')).toBe(0n);
  });

  it('Scenario: No precision loss above the float limit', () => {
    const amount = parseMoneyInput('9007199254740993');
    expect(amount).toBe(9007199254740993n);
    if (typeof amount !== 'bigint') throw new Error('amount_invalid');
    expect(formatMoney(amount, { locale: 'en', profile: 'app' })).toBe('9,007,199,254,740,993 Ks');
  });

  it('returns Mmk, null or the error code', () => {
    expectTypeOf(parseMoneyInput).returns.toEqualTypeOf<Mmk | null | 'amount_invalid'>();
  });
});

describe('moneyFromWire / moneyToWire', () => {
  it('converts the JSON integer of an _amount field both ways', () => {
    expect(moneyFromWire(7000)).toBe(7000n);
    expect(moneyFromWire(-6000)).toBe(-6000n);
    expect(moneyToWire(moneyFromWire(8000))).toBe(8000);
    expect(moneyFromWire(Number.MAX_SAFE_INTEGER)).toBe(9007199254740991n);
  });

  it('Scenario: Wire boundaries — moneyFromWire(7000.5) throws', () => {
    expect(() => moneyFromWire(7000.5)).toThrow(RangeError);
    expect(() => moneyFromWire(Number.NaN)).toThrow(RangeError);
    expect(() => moneyFromWire(9007199254740992)).toThrow(RangeError);
  });

  it('Scenario: Wire boundaries — moneyToWire(9007199254740993) throws', () => {
    expect(() => moneyToWire(testMoney(9007199254740993n))).toThrow(RangeError);
    expect(() => moneyToWire(testMoney(-9007199254740992n))).toThrow(RangeError);
    expect(moneyToWire(testMoney(-9007199254740991n))).toBe(-9007199254740991);
  });
});

describe('sumMoney', () => {
  it('Scenario: Sum of a split payment — Cash 5,000 + KBZPay 6,000 = 11,000', () => {
    const total = sumMoney([moneyFromWire(5000), moneyFromWire(6000)]);
    expect(total).toBe(11000n);
    expect(formatMoney(total, { locale: 'en', profile: 'app' })).toBe('11,000 Ks');
  });

  it('the sum of nothing is 0, and the result is Mmk', () => {
    expect(sumMoney([])).toBe(0n);
    expectTypeOf(sumMoney).returns.toEqualTypeOf<Mmk>();
  });
});

// add-walkin-visit-checkout task 2.8 — the arithmetic of the sale totals (design D8 · CG-MONEY-03).
describe('subtractMoney, multiplyMoney, maxMoney', () => {
  const ks = (amount: number) => moneyFromWire(amount);

  it('remaining = total − paid: 11,000 − 5,000 = 6,000', () => {
    expect(subtractMoney(ks(11_000), ks(5_000))).toBe(6000n);
  });

  it('an over-payment gives a negative difference: 8,000 − 10,000 = −2,000', () => {
    expect(subtractMoney(ks(8_000), ks(10_000))).toBe(-2000n);
  });

  it('a line total = unit × quantity: 2,000 × 3 = 6,000; × 1 is the unit; × 0 is 0', () => {
    expect(multiplyMoney(ks(2_000), 3)).toBe(6000n);
    expect(multiplyMoney(ks(8_000), 1)).toBe(8000n);
    expect(multiplyMoney(ks(8_000), 0)).toBe(0n);
  });

  it('stays exact above the float limit', () => {
    expect(multiplyMoney(ks(Number.MAX_SAFE_INTEGER), 3)).toBe(27021597764222973n);
  });

  it.each([1.5, -1, Number.NaN, Number.MAX_SAFE_INTEGER + 1])(
    'refuses the quantity %s',
    (quantity) => {
      expect(() => multiplyMoney(ks(2_000), quantity)).toThrow(RangeError);
    },
  );

  it('max(total − paid, 0): remaining is never negative, change is never negative', () => {
    const zero = ks(0);
    expect(maxMoney(subtractMoney(ks(8_000), ks(10_000)), zero)).toBe(0n);
    expect(maxMoney(subtractMoney(ks(10_000), ks(8_000)), zero)).toBe(2000n);
    expect(maxMoney(ks(5_000), ks(5_000))).toBe(5000n);
  });

  it('every result is Mmk', () => {
    expectTypeOf(subtractMoney(ks(2), ks(1))).toEqualTypeOf<Mmk>();
    expectTypeOf(multiplyMoney(ks(2), 2)).toEqualTypeOf<Mmk>();
    expectTypeOf(maxMoney(ks(2), ks(1))).toEqualTypeOf<Mmk>();
  });
});

describe('negateMoney', () => {
  it('turns the 1,000 discount into -1,000 Ks and back', () => {
    const discount = moneyFromWire(1000);
    expect(formatMoney(negateMoney(discount), { locale: 'en', profile: 'app' })).toBe('-1,000 Ks');
    expect(negateMoney(negateMoney(discount))).toBe(1000n);
  });
});

// add-walkin-visit-checkout task 15.1 — the change of a non-cash over-transfer is at most 10,000 Ks (owner
// sheet WR1 · D-PAY-05 · P4-RULE-10 #12, API Part 4 v1.4): one named constant, not a settings key, read by
// FINISH and by the checkout.
describe('MAX_OVER_TRANSFER_CHANGE_AMOUNT', () => {
  it('is 10,000 Ks, held as Mmk', () => {
    expect(MAX_OVER_TRANSFER_CHANGE_AMOUNT).toBe(10000n);
    expectTypeOf(MAX_OVER_TRANSFER_CHANGE_AMOUNT).toEqualTypeOf<Mmk>();
    expect(formatMoney(MAX_OVER_TRANSFER_CHANGE_AMOUNT, { locale: 'en', profile: 'app' })).toBe(
      '10,000 Ks',
    );
  });
});

// add-discount-codes task 1.1 — "A percent code is rounded to the nearest unit, half up" and "The
// discount is split over the eligible lines by largest remainder" (P4-RULE-06 · D-PLT-04 · design D4).
const ks = testMoney;

describe('percentOfRounded', () => {
  it.each([
    [11_000n, 15, 100, 1_700n], // 1,650 — a tie, up
    [8_000n, 13, 100, 1_000n], // 1,040 — down
    [9_000n, 15, 100, 1_400n], // 1,350 — a tie, up
    [6_950n, 100, 100, 7_000n], // 6,950 rounds to 7,000 (the rule cuts it to the eligible amount)
    [10_000n, 12, 500, 1_000n], // 1,200
    [10_000n, 12, 50, 1_200n],
    [10_000n, 12, 1, 1_200n],
    [6_950n, 15, 1, 1_043n], // 1,042.5 — a tie, up
    [2_000n, 10, 500, 0n], // 200 rounds to 0
  ])('Scenario: %s at %s %% with R = %s gives %s', (amount, percent, roundTo, expected) => {
    expect(percentOfRounded(ks(amount), percent, roundTo)).toBe(expected);
  });

  it.each([0, 2, 25, 75, 1000])('throws for the rounding unit %s', (roundTo) => {
    expect(() => percentOfRounded(ks(1_000n), 10, roundTo)).toThrow(RangeError);
  });

  it.each([-1, 101, 1.5, Number.NaN])('throws for the percent %s', (percent) => {
    expect(() => percentOfRounded(ks(1_000n), percent, 100)).toThrow(RangeError);
  });

  it('stays exact above the float limit', () => {
    expect(percentOfRounded(ks(9_007_199_254_740_993n), 100, 1)).toBe(9_007_199_254_740_993n);
  });
});

describe('minMoney', () => {
  it('is the smaller amount', () => {
    expect(minMoney(ks(5_000n), ks(3_000n))).toBe(3_000n);
    expect(minMoney(ks(3_000n), ks(5_000n))).toBe(3_000n);
    expect(minMoney(ks(0n), ks(0n))).toBe(0n);
  });
});

/** An element that must exist. */
function at<T>(list: readonly T[], index: number): T {
  const item = list[index];
  if (item === undefined) throw new Error(`no element ${index}`);
  return item;
}

/** A fixed-seed generator (no float reaches money): the same cases on every run. */
function sequence(seed: number): () => number {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return state;
  };
}

describe('allocateLargestRemainder', () => {
  it('Scenario: 1,700 over 8,000 and 3,000 gives 1,236 and 464', () => {
    expect(allocateLargestRemainder(ks(1_700n), [ks(8_000n), ks(3_000n)])).toEqual([1_236n, 464n]);
  });

  it('Scenario: a tie goes to the lower index — 1,000 over three equal weights', () => {
    expect(allocateLargestRemainder(ks(1_000n), [ks(2_000n), ks(2_000n), ks(2_000n)])).toEqual([
      334n,
      333n,
      333n,
    ]);
  });

  it('shares nothing when every weight is 0, and refuses a total it cannot share', () => {
    expect(allocateLargestRemainder(ks(0n), [ks(0n), ks(0n)])).toEqual([0n, 0n]);
    expect(allocateLargestRemainder(ks(0n), [])).toEqual([]);
    expect(() => allocateLargestRemainder(ks(5n), [ks(0n)])).toThrow(RangeError);
    expect(() => allocateLargestRemainder(ks(5n), [])).toThrow(RangeError);
    expect(() => allocateLargestRemainder(ks(5n), [ks(-1n), ks(3n)])).toThrow(RangeError);
  });

  it('property: Σ shares = total, each share within 1 kyat of total × w / W, a pure function of the input', () => {
    const next = sequence(20_261_130);
    for (let round = 0; round < 500; round += 1) {
      const count = (next() % 6) + 1;
      const weights = Array.from({ length: count }, () => ks(BigInt(next() % 20_000) + 1n));
      const sum = weights.reduce((a, b) => a + b, 0n);
      const total = ks(BigInt(next() % 30_000) % (sum + 1n));
      const shares = allocateLargestRemainder(total, weights);
      expect(shares.reduce((a, b) => a + b, 0n)).toBe(total);
      shares.forEach((share, index) => {
        const exact = (total * at(weights, index)) / sum;
        expect(share === exact || share === exact + 1n).toBe(true);
      });
      expect(allocateLargestRemainder(total, weights)).toEqual(shares);
    }
  });

  it('property: equal remainders go to the lower index', () => {
    const next = sequence(7);
    for (let round = 0; round < 200; round += 1) {
      const count = (next() % 5) + 2;
      const weight = ks(BigInt(next() % 5_000) + 1n);
      const total = ks(BigInt(next() % (Number(weight) * count + 1)));
      const shares = allocateLargestRemainder(
        total,
        Array.from({ length: count }, () => weight),
      );
      for (let index = 1; index < count; index += 1) {
        expect(at(shares, index - 1) >= at(shares, index)).toBe(true);
      }
    }
  });
});
