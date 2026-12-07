import { type BusinessDate, plusDays } from '@point/shared';

// The dates of a leave (add-leave-requests design D5 · D1): the payroll lock is asked for every date a write
// touches (an edit: the old and the new range), and attendance is asked to re-detect the dates up to today.
// Pure; no clock and no I/O (CG-TIME-02).

/** The business dates of `start` … `end`, both included, ascending. */
export function leaveDates(start: BusinessDate, end: BusinessDate): BusinessDate[] {
  const dates: BusinessDate[] = [];
  for (let day = start; day <= end; day = plusDays(day, 1)) dates.push(day);
  return dates;
}

export interface LeaveRange {
  readonly start: BusinessDate;
  readonly end: BusinessDate;
}

/** The dates of the ranges together, each once, ascending. */
export function unionDates(ranges: readonly LeaveRange[]): BusinessDate[] {
  return [...new Set(ranges.flatMap((range) => leaveDates(range.start, range.end)))].sort();
}

/** The dates of the ranges that are `today` or earlier — what attendance re-detects (P2-RULE-09 · P5-RULE-14). */
export function redetectDates(ranges: readonly LeaveRange[], today: BusinessDate): BusinessDate[] {
  return unionDates(ranges).filter((day) => day <= today);
}
