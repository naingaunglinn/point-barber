import { describe, expect, it } from 'vitest';

import { ComparisonPeriods } from './comparison-periods.js';

// add-dashboards task 1.2 — spec "Comparisons use the previous day and the same days of the previous month"
// (P8-RULE-16 · design D4 · DS4 ★ · DS11 ★). Date boundaries first: 05/Oct, 01/Oct, 31/Oct, 31/Mar in a leap and a
// common year, 31/Jan.
describe('ComparisonPeriods.today', () => {
  it('compares 05/Oct with 04/Oct', () => {
    expect(ComparisonPeriods.today('2026-10-05')).toStrictEqual({
      current: { from: '2026-10-05', to: '2026-10-05' },
      previous: { from: '2026-10-04', to: '2026-10-04' },
    });
  });

  it('crosses a month and a year: 01/Oct → 30/Sep, 01/Jan → 31/Dec', () => {
    expect(ComparisonPeriods.today('2026-10-01').previous.to).toBe('2026-09-30');
    expect(ComparisonPeriods.today('2027-01-01').previous.to).toBe('2026-12-31');
  });
});

describe('ComparisonPeriods.month', () => {
  it('compares 01 – 05/Oct with 01 – 05/Sep', () => {
    expect(ComparisonPeriods.month('2026-10-05')).toStrictEqual({
      current: { from: '2026-10-01', to: '2026-10-05' },
      previous: { from: '2026-09-01', to: '2026-09-05' },
    });
  });

  it('on the 1st compares one day with one day', () => {
    expect(ComparisonPeriods.month('2026-10-01')).toStrictEqual({
      current: { from: '2026-10-01', to: '2026-10-01' },
      previous: { from: '2026-09-01', to: '2026-09-01' },
    });
  });

  it('ends at the last day of a shorter month: 31/Oct → 01 – 30/Sep', () => {
    expect(ComparisonPeriods.month('2026-10-31').previous).toStrictEqual({
      from: '2026-09-01',
      to: '2026-09-30',
    });
  });

  it('31/Mar → 01 – 28/Feb in a common year and 01 – 29/Feb in a leap year', () => {
    expect(ComparisonPeriods.month('2027-03-31').previous).toStrictEqual({
      from: '2027-02-01',
      to: '2027-02-28',
    });
    expect(ComparisonPeriods.month('2028-03-31').previous).toStrictEqual({
      from: '2028-02-01',
      to: '2028-02-29',
    });
  });

  it('31/Jan → 01 – 31/Dec of the year before', () => {
    expect(ComparisonPeriods.month('2027-01-31')).toStrictEqual({
      current: { from: '2027-01-01', to: '2027-01-31' },
      previous: { from: '2026-12-01', to: '2026-12-31' },
    });
  });

  it('keeps the same day when the previous month is as long', () => {
    expect(ComparisonPeriods.month('2026-11-30').previous.to).toBe('2026-10-30');
    expect(ComparisonPeriods.month('2026-03-30').previous.to).toBe('2026-02-28');
  });
});

describe('ComparisonPeriods.changePercent', () => {
  it('is (current − previous) ÷ previous × 100: 21,000 against 14,000 is 50 and 35,000 against 28,000 is 25', () => {
    expect(ComparisonPeriods.changePercent(21000, 14000)).toBe(50);
    expect(ComparisonPeriods.changePercent(35000, 28000)).toBe(25);
  });

  it('is null for a previous value of 0 or null (DS11 ★), and a fall is negative', () => {
    expect(ComparisonPeriods.changePercent(6000, 0)).toBeNull();
    expect(ComparisonPeriods.changePercent(6000, null)).toBeNull();
    expect(ComparisonPeriods.changePercent(null, 5)).toBeNull();
    expect(ComparisonPeriods.changePercent(7000, 14000)).toBe(-50);
  });
});
