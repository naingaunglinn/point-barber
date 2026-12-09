import { todayMmt, type PublicClosure } from '@point/shared';

// The booking window is `booking.advance_window_days` long and starts today (D-BKG-07; default 14). Before a branch is
// chosen its own setting is not known, so the branch card uses the default: it is disabled only when one closure covers
// every day of that window (FE-BK-02 — a closure never blocks the branch beyond its own dates).
export const DEFAULT_WINDOW_DAYS = 14;

const addDays = (date: string, days: number): string => {
  const moved = new Date(`${date}T00:00:00Z`);
  moved.setUTCDate(moved.getUTCDate() + days);
  return moved.toISOString().slice(0, 10);
};

export function allWindowClosed(
  closures: readonly PublicClosure[],
  now: Date,
  windowDays: number = DEFAULT_WINDOW_DAYS,
): boolean {
  const first = todayMmt(now);
  const last = addDays(first, windowDays - 1);
  return closures.some((closure) => closure.start_date <= first && closure.end_date >= last);
}
