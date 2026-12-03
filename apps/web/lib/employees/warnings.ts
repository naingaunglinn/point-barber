import { z } from 'zod';

import { type WarningDto, wireDateTime } from '@point/shared';

// The `future_bookings` warning of P1.EMP.05 / P1.EMP.08 (add-employee-management design D7 · spec "Leaving
// lists the barber's future bookings"): `{ code: "future_bookings", items: [{ id, starts_at, customer_name }] }`,
// ordered by `starts_at` and `id`. The shared `Warning` keeps its `items` open, so the rows are parsed here
// and never cast; an item that does not fit is left out.

const futureBookingSchema = z.object({
  id: z.uuid(),
  starts_at: wireDateTime,
  customer_name: z.string(),
});

export type FutureBooking = z.infer<typeof futureBookingSchema>;

/** The bookings of the `future_bookings` entry of `warnings`; none when the entry is absent. */
export function futureBookingsOf(warnings: readonly WarningDto[]): readonly FutureBooking[] {
  const entry = warnings.find((warning) => warning.code === 'future_bookings');
  return (entry?.items ?? []).flatMap((item) => {
    const parsed = futureBookingSchema.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  });
}
