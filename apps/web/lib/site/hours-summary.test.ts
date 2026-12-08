import { describe, expect, it } from 'vitest';

import { week } from '../../test/site-fixtures';
import { hoursRuns } from './hours-summary';

// add-public-website-pages — the hours text of the branch head (owner 07/Dec/2026), grouped by weekday.
describe('hoursRuns', () => {
  it('one run for a week with the same hours every day', () => {
    expect(hoursRuns(week())).toEqual([
      { from: 1, to: 7, times: { opensAt: '09:00', closesAt: '21:00' } },
    ]);
  });

  it('splits at a different day and keeps a closed day as a closed run', () => {
    const runs = hoursRuns(
      week({ 6: { closes_at: '18:00' }, 7: { is_closed: true, opens_at: null, closes_at: null } }),
    );
    expect(runs).toEqual([
      { from: 1, to: 5, times: { opensAt: '09:00', closesAt: '21:00' } },
      { from: 6, to: 6, times: { opensAt: '09:00', closesAt: '18:00' } },
      { from: 7, to: 7, times: null },
    ]);
  });

  it('a day without a row, or without a time, is closed', () => {
    const rows = week().filter((row) => row.day_of_week !== 3);
    expect(hoursRuns(rows).map(({ from, to, times }) => [from, to, times === null])).toEqual([
      [1, 2, false],
      [3, 3, true],
      [4, 7, false],
    ]);
    expect(hoursRuns(week({ 2: { opens_at: null } })).map((run) => run.times === null)).toEqual([
      false,
      true,
      false,
    ]);
  });

  it('no hours, no runs', () => {
    expect(hoursRuns([])).toEqual([]);
  });
});
