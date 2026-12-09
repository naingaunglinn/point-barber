import {
  type BookingWarning,
  BookingWarningCode,
  bookingWarningSchema,
  type WarningDto,
} from '@point/shared';

// The three booking warnings the catalogue, price and eligibility writes answer with (add-booking-config-warnings
// design D7 · D-BKG-19 · P2.SVC.04 / 05 / 06 · P2.PRC.02 / 04 · P2.ELG.02): the shared `Warning` keeps its `items`
// open, so each entry is parsed here and never cast; an entry that does not fit is left out.

const BOOKING_CODES: ReadonlySet<string> = new Set(Object.values(BookingWarningCode));

/** Whether `warning` is one of the booking warnings (the screens show the other warnings in their own way). */
export const isBookingWarning = (warning: WarningDto): boolean => BOOKING_CODES.has(warning.code);

/** The booking warnings of `warnings`, in the order the API gave them. */
export function bookingWarningsOf(warnings: readonly WarningDto[]): readonly BookingWarning[] {
  return warnings.flatMap((warning) => {
    if (!isBookingWarning(warning)) return [];
    const parsed = bookingWarningSchema.safeParse(warning);
    return parsed.success ? [parsed.data] : [];
  });
}
