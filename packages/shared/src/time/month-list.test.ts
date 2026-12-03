import { describe, expect, it } from 'vitest';

import { listMonths } from './month-list.js';

// add-pnl task 1.6 — the month list behind `monthsBetween` and `SalesRevenue.byMonth` (CG-TIME-05).
describe('listMonths', () => {
  it('one month, two months and a year end', () => {
    expect(listMonths('2026-10', '2026-10')).toStrictEqual(['2026-10']);
    expect(listMonths('2026-09', '2026-10')).toStrictEqual(['2026-09', '2026-10']);
    expect(listMonths('2025-11', '2026-02')).toStrictEqual([
      '2025-11',
      '2025-12',
      '2026-01',
      '2026-02',
    ]);
  });

  it('an inverted range is empty', () => {
    expect(listMonths('2026-10', '2026-09')).toStrictEqual([]);
  });

  it('refuses a text that is not a month', () => {
    expect(() => listMonths('2026-13', '2026-12')).toThrow(RangeError);
    expect(() => listMonths('2026-01', '26-02')).toThrow(RangeError);
  });
});
