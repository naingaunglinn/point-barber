import { type BusinessDate, mmtInstant, plusDays } from '@point/shared';

// The interval of a leave on one date (D-LV-04 · D-LV-05 · add-availability-lookup design D6 — its owner;
// add-schedule-roster creates it first, exactly as D6 defines it, "Shared pieces"): a pure rule over the
// shared time helpers, instants as epoch milliseconds, half-open `[start, end)`.
//   FULL      → 00:00 of the date to 00:00 of the next date (Myanmar Time)
//   MORNING   → 00:00 to the cut-off (`leave.half_day_cutoff_time`, default 13:00)
//   AFTERNOON → the cut-off to 00:00 of the next date
// A date outside `start_date … end_date` (both inclusive) has none.

/**
 * The half-day cut-off, `HH:mm` Myanmar Time (D-LV-05): the setting `leave.half_day_cutoff_time` defaults to
 * this value. The setting belongs to add-leave-requests (#32, with its label / help texts), so until it
 * merges the reads that need the cut-off take it from here (add-schedule-roster departure).
 */
export const LEAVE_HALF_DAY_CUTOFF = '13:00';

/** `leaves.day_portion` (DB Part 2 — 1 FULL · 2 MORNING · 3 AFTERNOON; a half day is one date only). */
export const DAY_PORTION = { FULL: 1, MORNING: 2, AFTERNOON: 3 } as const;

export interface LeaveSpan {
  readonly start_date: BusinessDate;
  readonly end_date: BusinessDate;
  readonly day_portion: number;
}

/** `[start, end)` in epoch milliseconds. */
export interface LeaveInterval {
  readonly start: number;
  readonly end: number;
}

const at = (date: BusinessDate, time: string): number => Date.parse(mmtInstant(date, time));

/** `cutoff` = `HH:mm`, Myanmar Time. */
export function leaveInterval(
  leave: LeaveSpan,
  date: BusinessDate,
  cutoff: string,
): LeaveInterval | null {
  if (date < leave.start_date || date > leave.end_date) return null;
  const midnight = at(date, '00:00');
  const nextMidnight = at(plusDays(date, 1), '00:00');
  if (leave.day_portion === DAY_PORTION.MORNING) return { start: midnight, end: at(date, cutoff) };
  if (leave.day_portion === DAY_PORTION.AFTERNOON) {
    return { start: at(date, cutoff), end: nextMidnight };
  }
  return { start: midnight, end: nextMidnight };
}
