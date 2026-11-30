import { describe, expect, it } from 'vitest';

import { stockState } from './stock-summary.js';

// P6-RULE-04 · research E6 — the state of a quantity against its effective threshold (design D5 / D14).
describe('stockState', () => {
  it.each([
    [-1, 3, 'negative'],
    [-1, null, 'negative'],
    [0, 0, 'low'],
    [0, 2, 'low'],
    [3, 3, 'low'],
    [4, 3, 'ok'],
    [0, null, 'ok'],
    [5, null, 'ok'],
  ] as const)('quantity %i at threshold %s is %s', (quantity, threshold, expected) => {
    expect(stockState(quantity, threshold)).toBe(expected);
  });
});
