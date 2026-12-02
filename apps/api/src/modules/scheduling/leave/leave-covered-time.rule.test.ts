import { LeaveStatus } from '@point/shared';
import { describe, expect, it } from 'vitest';

import { DAY_PORTION } from './leave-interval.rule.js';
import { coveredTime } from './leave-covered-time.rule.js';

// add-leave-requests task 3.1 — spec "The time a leave covers" (D-LV-04 · D-LV-05 · P2-RULE-09 · P2-RULE-10):
// one interval per date of a PENDING or APPROVED leave, none for a REJECTED or CANCELLED one; instants are
// Myanmar Time (+06:30).
const mmt = (local: string): number => Date.parse(`${local}+06:30`);
const leave = (
  start: string,
  end: string,
  day_portion: number,
  status: number = LeaveStatus.PENDING,
) => ({ start_date: start, end_date: end, day_portion, status });

describe('add-leave-requests · leave · coveredTime', () => {
  it('Scenario: Times of the fixture leaves, at the 13:00 cut-off', () => {
    expect(coveredTime(leave('2026-10-08', '2026-10-08', DAY_PORTION.FULL), '13:00')).toStrictEqual(
      [{ start: mmt('2026-10-08T00:00:00'), end: mmt('2026-10-09T00:00:00') }],
    );
    expect(
      coveredTime(leave('2026-10-09', '2026-10-09', DAY_PORTION.MORNING), '13:00'),
    ).toStrictEqual([{ start: mmt('2026-10-09T00:00:00'), end: mmt('2026-10-09T13:00:00') }]);
    expect(
      coveredTime(leave('2026-10-09', '2026-10-09', DAY_PORTION.AFTERNOON), '13:00'),
    ).toStrictEqual([{ start: mmt('2026-10-09T13:00:00'), end: mmt('2026-10-10T00:00:00') }]);
  });

  it('Scenario: The admin moves the cut-off to noon', () => {
    expect(
      coveredTime(leave('2026-10-09', '2026-10-09', DAY_PORTION.MORNING), '12:00'),
    ).toStrictEqual([{ start: mmt('2026-10-09T00:00:00'), end: mmt('2026-10-09T12:00:00') }]);
  });

  it('04/Oct – 06/Oct FULL covers three intervals, one per date', () => {
    expect(coveredTime(leave('2026-10-04', '2026-10-06', DAY_PORTION.FULL), '13:00')).toStrictEqual(
      [
        { start: mmt('2026-10-04T00:00:00'), end: mmt('2026-10-05T00:00:00') },
        { start: mmt('2026-10-05T00:00:00'), end: mmt('2026-10-06T00:00:00') },
        { start: mmt('2026-10-06T00:00:00'), end: mmt('2026-10-07T00:00:00') },
      ],
    );
  });

  it('an APPROVED leave covers the same time as a PENDING one', () => {
    expect(
      coveredTime(
        leave('2026-10-08', '2026-10-08', DAY_PORTION.FULL, LeaveStatus.APPROVED),
        '13:00',
      ),
    ).toHaveLength(1);
  });

  it('Scenario: A rejected or cancelled leave covers nothing', () => {
    for (const status of [LeaveStatus.REJECTED, LeaveStatus.CANCELLED]) {
      expect(
        coveredTime(leave('2026-10-09', '2026-10-09', DAY_PORTION.MORNING, status), '13:00'),
      ).toStrictEqual([]);
    }
  });
});
