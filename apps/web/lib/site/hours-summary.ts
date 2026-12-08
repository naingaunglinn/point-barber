import type { PublicHoursRow } from '@point/shared';

// The opening hours of a branch as runs of consecutive weekdays that share the same hours (the head of the branch
// page — FE-BR-01 · FE-BR-02 · owner 07/Dec/2026: the hours text is in the server HTML, the live "Open now" is added
// by the browser). It reads no clock, so a cached page is never wrong. A day without a row, a closed day and a day
// without both times are closed, as in the hours table.
export type HoursDay = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export interface HoursRun {
  readonly from: HoursDay;
  readonly to: HoursDay;
  /** The opening and closing time (`HH:MM`), or null for a closed run. */
  readonly times: { readonly opensAt: string; readonly closesAt: string } | null;
}

const WEEK: readonly HoursDay[] = [1, 2, 3, 4, 5, 6, 7];

function timesOf(
  hours: readonly PublicHoursRow[],
  day: HoursDay,
): { readonly opensAt: string; readonly closesAt: string } | null {
  const row = hours.find((candidate) => candidate.day_of_week === day);
  if (row === undefined || row.is_closed || row.opens_at === null || row.closes_at === null) {
    return null;
  }
  return { opensAt: row.opens_at, closesAt: row.closes_at };
}

const sameTimes = (a: HoursRun['times'], b: HoursRun['times']): boolean =>
  a === null || b === null ? a === b : a.opensAt === b.opensAt && a.closesAt === b.closesAt;

/** Empty for a branch without hours (the caller draws nothing, as the status line does). */
export function hoursRuns(hours: readonly PublicHoursRow[]): readonly HoursRun[] {
  if (hours.length === 0) return [];
  const runs: HoursRun[] = [];
  for (const day of WEEK) {
    const times = timesOf(hours, day);
    const last = runs.at(-1);
    if (last !== undefined && sameTimes(last.times, times)) {
      runs[runs.length - 1] = { ...last, to: day };
    } else {
      runs.push({ from: day, to: day, times });
    }
  }
  return runs;
}
