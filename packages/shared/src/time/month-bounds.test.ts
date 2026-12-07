import { describe, expect, it } from 'vitest';

import { monthBounds } from './month-bounds.js';

// add-cash-outs-returns task 1.6 — tests first (CG-TIME-05): month ends, both Februaries, December, the day after.
describe('monthBounds', () => {
  it.each([
    ['2026-10-31', '2026-10-01', '2026-10-31'],
    ['2026-10-05', '2026-10-01', '2026-10-31'],
    ['2026-02-14', '2026-02-01', '2026-02-28'],
    ['2028-02-29', '2028-02-01', '2028-02-29'],
    ['2026-12-31', '2026-12-01', '2026-12-31'],
    ['2026-09-30', '2026-09-01', '2026-09-30'],
    ['2026-11-01', '2026-11-01', '2026-11-30'],
  ])('%s → %s – %s', (date, first, last) => {
    expect(monthBounds(date)).toStrictEqual({ first, last });
  });

  it('the day after a month end is in the next month', () => {
    expect(monthBounds('2026-10-31').last).toBe('2026-10-31');
    expect(monthBounds('2026-11-01').first).toBe('2026-11-01');
  });

  it('refuses a string that is not a date', () => {
    expect(() => monthBounds('2026-10')).toThrow(RangeError);
  });
});
