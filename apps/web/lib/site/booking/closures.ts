import { businessDateOf, todayMmt, type PublicClosure } from '@point/shared';

// The booking window is `booking.advance_window_days` long and starts today (D-BKG-07; default 14). Before a branch is
// chosen its own setting is not known, so the branch card uses the default: it is disabled only when one closure covers
// every day of that window (FE-BK-02 — a closure never blocks the branch beyond its own dates).
export const DEFAULT_WINDOW_DAYS = 14;

// Myanmar Time has no daylight saving: a day is 24 hours, so the last day of the window is the date of `now` + n days.
const DAY_MS = 24 * 60 * 60 * 1000;

export function allWindowClosed(
  closures: readonly PublicClosure[],
  now: Date,
  windowDays: number = DEFAULT_WINDOW_DAYS,
): boolean {
  const first = todayMmt(now);
  const last = businessDateOf(new Date(now.getTime() + (windowDays - 1) * DAY_MS));
  return closures.some((closure) => closure.start_date <= first && closure.end_date >= last);
}
