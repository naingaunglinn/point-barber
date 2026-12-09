import { z } from 'zod';

import { wireAmount, wireDateTime } from './wire.js';

// add-booking-config-warnings — the three booking warnings of the catalogue, price and eligibility writes and the
// item they list (API Part 2 v1.6: P2.SVC.04 / 05 / 06 · P2.OPT.02 · P2.PRC.02 / 04 · P2.ELG.02 · P2.SHF.07 ·
// owner BW2 – BW6 ★ · D-BKG-19). A warning lists the booking and its barber and times; never the customer, a
// phone, an amount or a note (owner BW5 ★).

export const BookingWarningCode = {
  SERVICE_INACTIVE_WITH_BOOKINGS: 'service_inactive_with_bookings',
  PRICE_RAISED_WITH_BOOKINGS: 'price_raised_with_bookings',
  NOT_ELIGIBLE_WITH_BOOKINGS: 'not_eligible_with_bookings',
} as const;
export type BookingWarningCode = (typeof BookingWarningCode)[keyof typeof BookingWarningCode];

/**
 * One booking of a warning. Strict: a member the API does not name — a customer name, a phone, an amount —
 * fails. `service_id` is only in `not_eligible_with_bookings` (the service the booking is listed for).
 */
export const bookingWarningItemSchema = z.strictObject({
  booking_id: z.uuid(),
  employee_id: z.uuid(),
  branch_id: z.uuid(),
  starts_at: wireDateTime,
  ends_at: wireDateTime,
  service_id: z.uuid().optional(),
});
export type BookingWarningItem = z.infer<typeof bookingWarningItemSchema>;

/** A booking warning: `params.count` is the number of items (at most 1,000 — `WARNING_ITEMS_MAX`). */
export const bookingWarningSchema = z.strictObject({
  code: z.enum([
    BookingWarningCode.SERVICE_INACTIVE_WITH_BOOKINGS,
    BookingWarningCode.PRICE_RAISED_WITH_BOOKINGS,
    BookingWarningCode.NOT_ELIGIBLE_WITH_BOOKINGS,
  ]),
  params: z.strictObject({ count: z.int().min(1) }),
  items: z.array(bookingWarningItemSchema),
});
export type BookingWarning = z.infer<typeof bookingWarningSchema>;

/**
 * An item of `variants_archived_with_prices` (P2.OPT.02 · owner BW6): the archived combination, the rows closed
 * (empty for a combination archived with bookings only) and its bookings.
 */
export const variantsArchivedItemSchema = z.strictObject({
  service_variant_id: z.uuid(),
  label_mm: z.string(),
  label_en: z.string(),
  rows: z.array(
    z.strictObject({
      branch_id: z.uuid(),
      location_type: z.int(),
      price_amount: wireAmount,
    }),
  ),
  bookings: z.array(bookingWarningItemSchema),
});
export type VariantsArchivedItem = z.infer<typeof variantsArchivedItemSchema>;
