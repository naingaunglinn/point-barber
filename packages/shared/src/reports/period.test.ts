import { describe, expect, it } from 'vitest';

import { datesInRange, lastOfMonth, resolveReportPeriod } from './period.js';

// add-reports-sales task 1.4 — spec "The period is at most 366 business dates and never in the future"
// (P8-RULE-14 · ADR-015 decision 2 · D-PLT-15 · design D2 · readings 2 and 3). Monday 05/Oct/2026 is today.
const TODAY = '2026-10-05';
const plain = { monthly: false };
const monthly = { monthly: true };

describe('resolveReportPeriod', () => {
  it('defaults to This month: the 1st to today, on 05/Oct and on 01/Oct', () => {
    expect(resolveReportPeriod({}, plain, TODAY)).toMatchObject({
      ok: true,
      period: { from: '2026-10-01', to: '2026-10-05' },
    });
    expect(resolveReportPeriod({}, plain, '2026-10-01')).toMatchObject({
      ok: true,
      period: { from: '2026-10-01', to: '2026-10-01' },
    });
  });

  it('allows exactly 366 dates and refuses 367 with max_days 366', () => {
    expect(datesInRange('2025-10-05', '2026-10-05')).toBe(366);
    expect(resolveReportPeriod({ from: '2025-10-05', to: TODAY }, plain, TODAY).ok).toBe(true);
    expect(resolveReportPeriod({ from: '2025-10-04', to: TODAY }, plain, TODAY)).toStrictEqual({
      ok: false,
      code: 'range_too_long',
      maxDays: 366,
    });
    expect(datesInRange('2025-10-06', '2026-10-05')).toBe(365);
  });

  it('refuses a `to` after today with date_in_future', () => {
    expect(resolveReportPeriod({ from: '2026-10-01', to: '2026-10-06' }, plain, TODAY)).toStrictEqual(
      { ok: false, code: 'date_in_future' },
    );
  });

  it('refuses `from` after `to` with validation', () => {
    expect(resolveReportPeriod({ from: '2026-10-05', to: '2026-10-01' }, plain, TODAY)).toStrictEqual(
      { ok: false, code: 'validation' },
    );
  });

  it('the Myanmar midnight edge: 23:59 on 05/Oct and 00:00 on 06/Oct both accept their own day', () => {
    // The caller passes todayMmt(now): the day changes at 00:00 MMT, not at the machine's midnight.
    expect(resolveReportPeriod({ to: '2026-10-05' }, plain, '2026-10-05').ok).toBe(true);
    expect(resolveReportPeriod({ to: '2026-10-06' }, plain, '2026-10-06').ok).toBe(true);
    expect(resolveReportPeriod({ to: '2026-10-06' }, plain, '2026-10-05').ok).toBe(false);
  });

  it('snaps a monthly report to whole months: 15/Sep – 05/Oct → 01/Sep – 31/Oct, two months', () => {
    expect(resolveReportPeriod({ from: '2026-09-15', to: TODAY }, monthly, TODAY)).toStrictEqual({
      ok: true,
      period: { from: '2026-09-01', to: '2026-10-31' },
      months: ['2026-09', '2026-10'],
    });
  });

  it('accepts 12 months and refuses 13 with range_too_long', () => {
    const twelve = resolveReportPeriod({ from: '2025-11-20', to: TODAY }, monthly, TODAY);
    expect(twelve).toMatchObject({ ok: true, period: { from: '2025-11-01', to: '2026-10-31' } });
    expect(twelve.ok && twelve.months).toHaveLength(12);
    expect(resolveReportPeriod({ from: '2025-10-05', to: TODAY }, monthly, TODAY)).toStrictEqual({
      ok: false,
      code: 'range_too_long',
      maxDays: 366,
    });
  });

  it('finds the last day of February, of a leap year and of December', () => {
    expect(lastOfMonth('2026-02-10')).toBe('2026-02-28');
    expect(lastOfMonth('2028-02-10')).toBe('2028-02-29');
    expect(lastOfMonth('2026-12-03')).toBe('2026-12-31');
  });
});
