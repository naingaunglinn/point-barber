import { z } from 'zod';

import { NOSHOW_SNOOZE_LIMIT } from '../constants/noshow.js';
import { bookingNoshowSchema } from './booking.js';
import { wireDateTime } from './wire.js';

// add-booking-noshow task 2.1 — the two answers of the timer (OpenAPI Part 3 `NoshowState` · the 200 of
// `POST /v1/bookings/{id}/noshow/snooze` — P3.BKG.10 · D-BKG-17).

/** OpenAPI `NoshowState` — `Booking.noshow`: `snoozes_left` 0 – 4, `next_alarm_at` an instant or null. */
export const noshowStateSchema = bookingNoshowSchema;

/**
 * The 200 of the snooze: `snoozes_left` 0 – 3 (the snooze just made has used one of the 4), `next_alarm_at` null
 * when no re-alarm fits before the auto-cancel (NS-1 ★ — design D6).
 */
export const snoozeResultSchema = z.strictObject({
  booking_id: z.uuid(),
  snoozes_left: z
    .int()
    .min(0)
    .max(NOSHOW_SNOOZE_LIMIT - 1),
  next_alarm_at: wireDateTime.nullable(),
});

export type NoshowState = z.infer<typeof noshowStateSchema>;
export type SnoozeResult = z.infer<typeof snoozeResultSchema>;
