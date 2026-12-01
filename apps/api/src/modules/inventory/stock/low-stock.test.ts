import { describe, expect, it } from 'vitest';

import { type LowStockInput, lowStockStep } from './low-stock.js';

// add-stock-levels-usage task 2.1 — `LowStock.evaluate` (design D6 · P6-RULE-04 · spec "Low stock is notified
// once per crossing and re-armed above the threshold"): cross down, stay low, cross up, and both thresholds
// null with `low_stock_notified_at` set.
const NOTIFIED = new Date('2026-10-05T10:00:00+06:30');
const row = (over: Partial<LowStockInput>): LowStockInput => ({
  quantity_on_hand: 3,
  low_stock_threshold: null,
  default_low_stock_threshold: 2,
  low_stock_notified_at: null,
  ...over,
});

describe('lowStockStep', () => {
  it('crosses down: Shampoo 3 → 2 at threshold 2 and not yet notified', () => {
    expect(lowStockStep(row({ quantity_on_hand: 2 }))).toBe('cross');
  });

  it('stays low: 2 → 1 with the flag already set does nothing', () => {
    expect(lowStockStep(row({ quantity_on_hand: 1, low_stock_notified_at: NOTIFIED }))).toBe(
      'none',
    );
  });

  it('crosses up: 6 above the threshold with the flag set re-arms', () => {
    expect(lowStockStep(row({ quantity_on_hand: 6, low_stock_notified_at: NOTIFIED }))).toBe(
      'rearm',
    );
  });

  it('above the threshold and never notified does nothing', () => {
    expect(lowStockStep(row({ quantity_on_hand: 3 }))).toBe('none');
  });

  it('a branch override replaces the product default: 5 at 6 is low', () => {
    expect(lowStockStep(row({ quantity_on_hand: 5, low_stock_threshold: 6 }))).toBe('cross');
    expect(
      lowStockStep(
        row({ quantity_on_hand: 5, low_stock_threshold: 6, low_stock_notified_at: NOTIFIED }),
      ),
    ).toBe('none');
  });

  it('both thresholds null: never low, so a set flag is cleared and an unset one stays', () => {
    const none = { low_stock_threshold: null, default_low_stock_threshold: null };
    expect(
      lowStockStep(row({ ...none, quantity_on_hand: 0, low_stock_notified_at: NOTIFIED })),
    ).toBe('rearm');
    expect(lowStockStep(row({ ...none, quantity_on_hand: 0 }))).toBe('none');
  });

  it('a negative quantity at or below a threshold crosses; at threshold 0, 0 is low', () => {
    expect(lowStockStep(row({ quantity_on_hand: -1 }))).toBe('cross');
    expect(
      lowStockStep(
        row({ quantity_on_hand: 0, low_stock_threshold: 0, default_low_stock_threshold: 3 }),
      ),
    ).toBe('cross');
  });
});
