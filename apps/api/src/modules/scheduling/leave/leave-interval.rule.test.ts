import { describe, expect, it } from 'vitest';

import { DAY_PORTION, leaveInterval } from './leave-interval.rule.js';

// add-schedule-roster task 1.3 — D-LV-04 · D-LV-05: the interval of a leave on one date, with the
// half-day cut-off at 13:00 and at 12:00; times are instants (Myanmar Time, +06:30).
const mmt = (local: string): number => Date.parse(`${local}+06:30`);
const full = { start_date: '2026-10-04', end_date: '2026-10-06', day_portion: DAY_PORTION.FULL };
const half = (day_portion: number) => ({
  start_date: '2026-10-14',
  end_date: '2026-10-14',
  day_portion,
});

describe('add-schedule-roster · leave · leaveInterval', () => {
  it('FULL covers 00:00 to the next 00:00 of each date of the leave', () => {
    expect(leaveInterval(full, '2026-10-05', '13:00')).toStrictEqual({
      start: mmt('2026-10-05T00:00:00'),
      end: mmt('2026-10-06T00:00:00'),
    });
    expect(leaveInterval(full, '2026-10-04', '13:00')?.start).toBe(mmt('2026-10-04T00:00:00'));
    expect(leaveInterval(full, '2026-10-06', '13:00')?.end).toBe(mmt('2026-10-07T00:00:00'));
  });

  it('a date before or after the leave has none', () => {
    expect(leaveInterval(full, '2026-10-03', '13:00')).toBeNull();
    expect(leaveInterval(full, '2026-10-07', '13:00')).toBeNull();
  });

  it('MORNING runs until the cut-off, AFTERNOON from it, at 13:00 and at 12:00', () => {
    expect(leaveInterval(half(DAY_PORTION.MORNING), '2026-10-14', '13:00')).toStrictEqual({
      start: mmt('2026-10-14T00:00:00'),
      end: mmt('2026-10-14T13:00:00'),
    });
    expect(leaveInterval(half(DAY_PORTION.AFTERNOON), '2026-10-14', '13:00')).toStrictEqual({
      start: mmt('2026-10-14T13:00:00'),
      end: mmt('2026-10-15T00:00:00'),
    });
    expect(leaveInterval(half(DAY_PORTION.MORNING), '2026-10-14', '12:00')?.end).toBe(
      mmt('2026-10-14T12:00:00'),
    );
    expect(leaveInterval(half(DAY_PORTION.AFTERNOON), '2026-10-14', '12:00')?.start).toBe(
      mmt('2026-10-14T12:00:00'),
    );
  });

  it('a block ending at 12:59 is inside the morning leave; one starting at 13:00 is not', () => {
    const morning = leaveInterval(half(DAY_PORTION.MORNING), '2026-10-14', '13:00');
    const overlaps = (start: string, end: string): boolean =>
      morning !== null && mmt(start) < morning.end && mmt(end) > morning.start;
    expect(overlaps('2026-10-14T12:30:00', '2026-10-14T12:59:00')).toBe(true);
    expect(overlaps('2026-10-14T13:00:00', '2026-10-14T13:30:00')).toBe(false);
  });
});
