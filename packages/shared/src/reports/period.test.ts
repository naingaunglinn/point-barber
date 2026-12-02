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
    expect(
      resolveReportPeriod({ from: '2026-10-01', to: '2026-10-06' }, plain, TODAY),
    ).toStrictEqual({ ok: false, code: 'date_in_future' });
  });

  it('refuses `from` after `to` with validation', () => {
    expect(
      resolveReportPeriod({ from: '2026-10-05', to: '2026-10-01' }, plain, TODAY),
    ).toStrictEqual({ ok: false, code: 'validation' });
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

// add-reports-operations task 1.4 — spec "Report ⑨ may look ahead up to the booking window" and "Reports ⑦ and ⑧
// snap to whole months" (P8-RULE-14 · D-BKG-06 · reading 2 and 3): `futureDays` (⑨, today + 14 in the fixture) and
// the `today` preset of ⑧ ⑨ ⑩.
describe('resolveReportPeriod — add-reports-operations', () => {
  const ahead = { monthly: false, futureDays: 14 };

  it('⑨: to = today + 14 is accepted, today + 15 is date_in_future', () => {
    expect(resolveReportPeriod({ from: TODAY, to: '2026-10-19' }, ahead, TODAY)).toMatchObject({
      ok: true,
      period: { from: TODAY, to: '2026-10-19' },
    });
    expect(resolveReportPeriod({ from: TODAY, to: '2026-10-20' }, ahead, TODAY)).toStrictEqual({
      ok: false,
      code: 'date_in_future',
    });
  });

  it('⑨: a window of 0 days behaves like every other report', () => {
    expect(resolveReportPeriod({ to: TODAY }, { monthly: false, futureDays: 0 }, TODAY).ok).toBe(
      true,
    );
    expect(
      resolveReportPeriod({ to: '2026-10-06' }, { monthly: false, futureDays: 0 }, TODAY),
    ).toStrictEqual({ ok: false, code: 'date_in_future' });
  });

  it('⑨: the 366-date limit still applies to the looked-ahead range', () => {
    expect(resolveReportPeriod({ from: '2025-10-19', to: '2026-10-19' }, ahead, TODAY)).toStrictEqual(
      { ok: false, code: 'range_too_long', maxDays: 366 },
    );
    expect(resolveReportPeriod({ from: '2025-10-20', to: '2026-10-19' }, ahead, TODAY).ok).toBe(
      true,
    );
  });

  it('⑩ and every report without the option keep to ≤ today', () => {
    expect(resolveReportPeriod({ to: '2026-10-06' }, plain, TODAY)).toStrictEqual({
      ok: false,
      code: 'date_in_future',
    });
  });

  it('the Today preset: no dates = today to today; the This month preset is unchanged', () => {
    expect(resolveReportPeriod({}, { monthly: false, preset: 'today' }, TODAY)).toMatchObject({
      ok: true,
      period: { from: TODAY, to: TODAY },
    });
    expect(resolveReportPeriod({}, { monthly: false, preset: 'this_month' }, TODAY)).toMatchObject({
      ok: true,
      period: { from: '2026-10-01', to: TODAY },
    });
    expect(
      resolveReportPeriod({ from: '2026-10-02' }, { monthly: false, preset: 'today' }, TODAY),
    ).toMatchObject({ ok: true, period: { from: '2026-10-02', to: TODAY } });
  });

  it('⑧ opens on Today and snaps to the month: 01/Oct – 31/Oct, one month', () => {
    expect(resolveReportPeriod({}, { monthly: true, preset: 'today' }, TODAY)).toStrictEqual({
      ok: true,
      period: { from: '2026-10-01', to: '2026-10-31' },
      months: ['2026-10'],
    });
  });

  it('⑦ ⑧: a date after today is refused before the snapping can hide it', () => {
    expect(
      resolveReportPeriod({ from: '2026-10-01', to: '2026-10-06' }, monthly, TODAY),
    ).toStrictEqual({ ok: false, code: 'date_in_future' });
  });
});
