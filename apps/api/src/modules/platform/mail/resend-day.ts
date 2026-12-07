// Resend's day (ADR-007 · add-employee-management design D9): the free plan allows 100 e-mails a day and
// the day starts at 00:00 UTC, which is 06:30 Myanmar Time. The boundaries are pure functions of `now`.
export const RESEND_DAILY_LIMIT = 100;

const DAY_MS = 86_400_000;

/** The last 06:30 Myanmar time (00:00 UTC) at or before `now`: the start of Resend's current day. */
export function lastResendBoundary(now: Date): Date {
  return new Date(Math.floor(now.getTime() / DAY_MS) * DAY_MS);
}

/** The next 06:30 Myanmar time after `now`: when a held e-mail may go. */
export function nextResendBoundary(now: Date): Date {
  return new Date(lastResendBoundary(now).getTime() + DAY_MS);
}
