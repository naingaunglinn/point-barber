import { StockState } from '@point/shared';
import { describe, expect, it } from 'vitest';

import { effectiveThreshold, isLow, stockState } from './stock-state.js';

// add-stock-levels-usage task 2.1 — spec "The stock state of a row is negative, low or ok" (P6-RULE-04 ·
// research E6 · D-STK-06 · AD-CMP-06 · design D16): −1, 0 at a threshold of 0, 2 at 2, 3 at 2, no threshold.
describe('stockState', () => {
  it('below zero is negative, whatever the threshold', () => {
    expect(stockState(-1, 2)).toBe(StockState.NEGATIVE);
    expect(stockState(-1, null)).toBe(StockState.NEGATIVE);
    expect(stockState(-1, 0)).toBe(StockState.NEGATIVE);
  });

  it('at the threshold is low (2 at 2) and below it too', () => {
    expect(stockState(2, 2)).toBe(StockState.LOW);
    expect(stockState(1, 2)).toBe(StockState.LOW);
  });

  it('zero at a threshold of zero is low', () => {
    expect(stockState(0, 0)).toBe(StockState.LOW);
  });

  it('above the threshold is ok (3 at 2)', () => {
    expect(stockState(3, 2)).toBe(StockState.OK);
  });

  it('no threshold is never low, not even at zero', () => {
    expect(stockState(0, null)).toBe(StockState.OK);
    expect(stockState(5, null)).toBe(StockState.OK);
  });
});

describe('effectiveThreshold', () => {
  it('the branch override wins, even 0; else the product default; both null = none', () => {
    expect(effectiveThreshold(6, 3)).toBe(6);
    expect(effectiveThreshold(0, 3)).toBe(0);
    expect(effectiveThreshold(null, 3)).toBe(3);
    expect(effectiveThreshold(null, null)).toBeNull();
  });

  it('isLow compares at or below', () => {
    expect(isLow(5, 6)).toBe(true);
    expect(isLow(6, 6)).toBe(true);
    expect(isLow(7, 6)).toBe(false);
    expect(isLow(0, null)).toBe(false);
  });
});
