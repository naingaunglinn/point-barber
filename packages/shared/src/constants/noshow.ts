// The no-show timer of a BOOKED booking (add-booking-noshow design D1 · D3 · D6): the alarm is due at the booking's
// start, the auto-cancel 40 minutes later, and the alarm can be snoozed 4 times by 10 minutes (D-BKG-17 ·
// P3-RULE-08 · P3.BKG.10). The values are the locked ones, not settings.

/** One snooze moves the next alarm 10 minutes on (D-BKG-17 · P3.BKG.10). */
export const NOSHOW_SNOOZE_MINUTES = 10;

/** At most 4 snoozes per booking and start time (D-BKG-17 — a fifth is 422 `snooze_limit`). */
export const NOSHOW_SNOOZE_LIMIT = 4;

/** The auto-cancel is due 40 minutes after `starts_at` (D-BKG-17 · P3-RULE-08). */
export const NOSHOW_AUTOCANCEL_MINUTES = 40;

/** The two queues of the timer (ADR-002 job table — `JOB_CATALOGUE` has their rows). */
export const JOB = {
  BOOKING_NOSHOW_ALARM: 'booking.noshow_alarm',
  BOOKING_NOSHOW_AUTOCANCEL: 'booking.noshow_autocancel',
} as const;
