import { describe, expect, it } from 'vitest';

import { Comparison } from './comparison.js';

// add-reports-sales task 1.7 — spec "Compare adds the previous period of the same length" (RS4 ★ · design D4).
describe('Comparison', () => {
  it('the previous period is the same number of dates before `from`', () => {
    expect(Comparison.previousPeriod({ from: '2026-10-05', to: '2026-10-05' })).toStrictEqual({
      from: '2026-10-04',
      to: '2026-10-04',
    });
    expect(Comparison.previousPeriod({ from: '2026-10-04', to: '2026-10-05' })).toStrictEqual({
      from: '2026-10-02',
      to: '2026-10-03',
    });
    expect(Comparison.previousPeriod({ from: '2026-10-01', to: '2026-10-05' })).toStrictEqual({
      from: '2026-09-26',
      to: '2026-09-30',
    });
  });

  it('39,000 against 8,000 is 387.5; a previous 0 or null is null; a fall is negative', () => {
    expect(Comparison.changePercent(39_000, 8_000)).toBe(387.5);
    expect(Comparison.changePercent(39_000, 0)).toBeNull();
    expect(Comparison.changePercent(39_000, null)).toBeNull();
    expect(Comparison.changePercent(null, 8_000)).toBeNull();
    expect(Comparison.changePercent(6_000, 8_000)).toBe(-25);
  });

  it('a percent metric of two decimals keeps its precision: 66.67 against 50 is 33.34', () => {
    expect(Comparison.changePercent(66.67, 50)).toBe(33.34);
  });

  it('metric() fills the comparison; a missing previous metric gives previous_value null', () => {
    const current = { key: 'net', value: 39_000, unit: 'money' as const, comparison: null };
    const period = { from: '2026-10-04', to: '2026-10-04' };
    expect(
      Comparison.metric(current, { ...current, value: 8_000 }, period).comparison,
    ).toStrictEqual({
      previous_value: 8_000,
      change_percent: 387.5,
      previous_from: '2026-10-04',
      previous_to: '2026-10-04',
    });
    expect(Comparison.metric(current, undefined, period).comparison).toMatchObject({
      previous_value: null,
      change_percent: null,
    });
  });
});
