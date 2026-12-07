import { describe, expect, it } from 'vitest';

import { leaveDates, redetectDates, unionDates } from './leave-dates.js';

// add-leave-requests tasks 3.14 / 3.15 — the dates a leave write hands to the payroll lock and to attendance.
describe('leave dates', () => {
  it('lists both ends and crosses a month', () => {
    expect(leaveDates('2026-09-30', '2026-10-02')).toStrictEqual([
      '2026-09-30',
      '2026-10-01',
      '2026-10-02',
    ]);
    expect(leaveDates('2026-10-08', '2026-10-08')).toStrictEqual(['2026-10-08']);
  });

  it('joins the old and the new range once each, ascending', () => {
    expect(
      unionDates([
        { start: '2026-10-04', end: '2026-10-05' },
        { start: '2026-10-03', end: '2026-10-04' },
      ]),
    ).toStrictEqual(['2026-10-03', '2026-10-04', '2026-10-05']);
  });

  it('keeps today and earlier dates only (04 – 06/Oct on 05/Oct gives 04 and 05)', () => {
    expect(redetectDates([{ start: '2026-10-04', end: '2026-10-06' }], '2026-10-05')).toStrictEqual(
      ['2026-10-04', '2026-10-05'],
    );
    expect(redetectDates([{ start: '2026-10-08', end: '2026-10-08' }], '2026-10-05')).toStrictEqual(
      [],
    );
  });
});
