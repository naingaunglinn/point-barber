import { describe, expect, it } from 'vitest';

import {
  adjustmentsOf,
  approxCostOf,
  differenceOf,
  matchesFilter,
  summarise,
} from './count-math.js';

// add-stock-counts tasks 3.5 / 4.1 — the arithmetic of the review and of the post (design D7 · D8 · R2-19): the
// difference is counted − expected, the summary counts every line whatever the filter, and a post writes one
// movement per line whose difference is not 0, with that difference as its quantity.
const line = (counted: number | null, expected: number) => ({
  counted_quantity: counted,
  expected_quantity: expected,
});

describe('differenceOf', () => {
  it.each([
    [4, 5, -1],
    [5, 3, 2],
    [3, 3, 0],
    [0, 0, 0],
    [0, 3, -3],
    [4, -2, 6],
  ])('counted %i, expected %i → %i', (counted, expected, difference) => {
    expect(differenceOf(line(counted, expected))).toBe(difference);
  });

  it('is null while the line is not counted', () => {
    expect(differenceOf(line(null, 5))).toBeNull();
  });
});

describe('matchesFilter', () => {
  const lines = [line(4, 5), line(null, 3), line(3, 3)];
  it.each([
    ['all', [true, true, true]],
    ['uncounted', [false, true, false]],
    ['different', [true, false, false]],
  ] as const)('filter %s', (filter, expected) => {
    expect(lines.map((one) => matchesFilter(one, filter))).toStrictEqual(expected);
  });
});

describe('summarise', () => {
  it('one short: Pomade 4 of 5, the others match', () => {
    expect(summarise([line(4, 5), line(3, 3), line(3, 3)])).toStrictEqual({
      total: 3,
      counted: 3,
      uncounted: 0,
      different: 1,
      short_quantity: 1,
      over_quantity: 0,
      approx_cost_amount: null,
    });
  });

  it('short and over with one uncounted', () => {
    expect(summarise([line(4, 5), line(null, 3), line(4, 3)])).toStrictEqual({
      total: 3,
      counted: 2,
      uncounted: 1,
      different: 2,
      short_quantity: 1,
      over_quantity: 1,
      approx_cost_amount: null,
    });
  });

  it('sums the quantities, not the lines', () => {
    expect(summarise([line(0, 3), line(1, 5), line(9, 2)])).toMatchObject({
      different: 3,
      short_quantity: 7,
      over_quantity: 7,
    });
  });

  it('an empty count is all zero', () => {
    expect(summarise([])).toMatchObject({ total: 0, counted: 0, uncounted: 0, different: 0 });
  });
});

describe('adjustmentsOf', () => {
  const lines = [
    { id: 'i1', product_id: 'p1', ...line(4, 5) },
    { id: 'i2', product_id: 'p2', ...line(3, 3) },
    { id: 'i3', product_id: 'p3', ...line(4, 3) },
    { id: 'i4', product_id: 'p4', ...line(0, 0) },
  ];

  it('one movement per difference, none for a line that matches', () => {
    expect(adjustmentsOf(lines)).toStrictEqual([
      { item_id: 'i1', product_id: 'p1', quantity_delta: -1 },
      { item_id: 'i3', product_id: 'p3', quantity_delta: 1 },
    ]);
  });

  it('the opening count brings each counted quantity in from 0', () => {
    expect(
      adjustmentsOf([
        { id: 'a', product_id: 'pomade', ...line(4, 0) },
        { id: 'b', product_id: 'colour', ...line(0, 0) },
        { id: 'c', product_id: 'shampoo', ...line(2, 0) },
      ]).map((one) => one.quantity_delta),
    ).toStrictEqual([4, 2]);
  });

  it('nothing differs, nothing is written', () => {
    expect(
      adjustmentsOf([lines[1], lines[3]].flatMap((one) => (one === undefined ? [] : [one]))),
    ).toStrictEqual([]);
  });
});

// add-purchases task 6.1 — spec "The count review shows the cost of the differences to purchase viewers" (P6.CNT.06 ·
// owner CN-R1 = A · design D9): the approximate cost is the sum of |difference| × last unit cost over the counted lines
// with a known cost, in whole MMK; a line with no known cost is left out; none known — or no costs at all — is null.
describe('approxCostOf', () => {
  const priced = (product_id: string, counted: number | null, expected: number) => ({
    product_id,
    ...line(counted, expected),
  });
  const costs = new Map([
    ['colour', 9_000n],
    ['shampoo', 5_000n],
  ]);

  it('is the sum of |difference| × cost: 1 × 9,000 + 1 × 5,000 = 14,000', () => {
    expect(approxCostOf([priced('colour', 7, 8), priced('shampoo', 12, 11)], costs)).toBe(14_000n);
  });

  it('counts a shortage and an excess alike, and a larger difference at its cost', () => {
    expect(approxCostOf([priced('colour', 5, 8), priced('shampoo', 13, 11)], costs)).toBe(37_000n);
  });

  it('leaves out a line that is not counted and a line with no known cost', () => {
    expect(
      approxCostOf(
        [priced('colour', 7, 8), priced('shampoo', null, 11), priced('pomade', 4, 5)],
        costs,
      ),
    ).toBe(9_000n);
  });

  it('is 0 when the lines with a known cost do not differ, and null when no counted line has one', () => {
    expect(approxCostOf([priced('colour', 8, 8)], costs)).toBe(0n);
    expect(approxCostOf([priced('pomade', 4, 5), priced('shampoo', null, 11)], costs)).toBeNull();
  });

  it('is null for a caller without costs (no purchase view for the branch)', () => {
    expect(approxCostOf([priced('colour', 7, 8)], null)).toBeNull();
    expect(approxCostOf([priced('colour', 7, 8)], new Map())).toBeNull();
  });
});
