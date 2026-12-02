import { describe, expect, it } from 'vitest';

import { changePercent, ratePercent } from './percent.js';

// add-reports-sales task 1.7 — spec "Compare adds the previous period of the same length" (RS4 ★ · design D4):
// two decimals half up on integers, null without a denominator.
describe('changePercent', () => {
  it('39,000 against 8,000 is 387.5', () => {
    expect(changePercent(39_000n, 8_000n)).toBe(387.5);
  });

  it('is null when the previous value is 0 or null', () => {
    expect(changePercent(5_000n, 0n)).toBeNull();
    expect(changePercent(5_000n, null)).toBeNull();
  });

  it('a negative change keeps its sign: 6,000 against 8,000 is -25', () => {
    expect(changePercent(6_000n, 8_000n)).toBe(-25);
  });

  it('no change is 0, never -0', () => {
    expect(Object.is(changePercent(8_000n, 8_000n), 0)).toBe(true);
  });

  it('rounds half up at the third decimal', () => {
    // 1 ÷ 3 × 100 = 33.333…; 2 ÷ 3 × 100 = 66.666… → 66.67
    expect(ratePercent(1n, 3n)).toBe(33.33);
    expect(ratePercent(2n, 3n)).toBe(66.67);
    // exactly .xx5: 1 ÷ 8 × 100 = 12.5 (no rounding); 1 ÷ 16 × 100 = 6.25; 1 ÷ 32 × 100 = 3.125 → 3.13
    expect(ratePercent(1n, 32n)).toBe(3.13);
    // below the half: 1 ÷ 64 × 100 = 1.5625 → 1.56
    expect(ratePercent(1n, 64n)).toBe(1.56);
  });

  it('rounds a negative half away from zero: -1 ÷ 32 × 100 = -3.125 → -3.13', () => {
    expect(ratePercent(-1n, 32n)).toBe(-3.13);
  });
});

describe('ratePercent', () => {
  it('phone capture 2 of 2 is 100, 0 of 2 is 0 and 2 of 3 is 66.67', () => {
    expect(ratePercent(2n, 2n)).toBe(100);
    expect(ratePercent(0n, 2n)).toBe(0);
    expect(ratePercent(2n, 3n)).toBe(66.67);
  });

  it('is null for a whole of 0', () => {
    expect(ratePercent(0n, 0n)).toBeNull();
  });
});
