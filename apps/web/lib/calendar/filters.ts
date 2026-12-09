import { BookingStatus, type CalendarBookingDto, type Shift } from '@point/shared';

// The barber and status filters (add-booking-calendar-views design D5 · AD-CAL-06 · AD-LIST-01 · D-BKG-18): they
// narrow what the views are built from — the shifts and the bookings — so a column that no chosen barber works in
// is gone, and so is its share of the time axis. Pure.

export interface CalendarFilters {
  /** The chosen barbers; empty = every barber. */
  readonly barbers: readonly string[];
  /** The chosen statuses (the address keeps the default Booked · Started · Completed). */
  readonly statuses: readonly BookingStatus[];
}

/**
 * The feed's extra parameter: choosing CANCELLED asks for the cancelled bookings (`include_cancelled=true`);
 * without it the feed never returns them (P3.BKG.02 · D-BKG-18).
 */
export function feedParams(statuses: readonly BookingStatus[]): {
  readonly include_cancelled: boolean;
} {
  return { include_cancelled: statuses.includes(BookingStatus.CANCELLED) };
}

const chosen = (filters: CalendarFilters, employeeId: string): boolean =>
  filters.barbers.length === 0 || filters.barbers.includes(employeeId);

/**
 * The shifts and the bookings the chosen barbers and statuses leave. A redacted booking has no status — it is an
 * "At branch" block of its barber, so only the barber filter applies to it.
 */
export function applyFilters(
  input: { readonly shifts: readonly Shift[]; readonly items: readonly CalendarBookingDto[] },
  filters: CalendarFilters,
): { readonly shifts: readonly Shift[]; readonly items: readonly CalendarBookingDto[] } {
  return {
    shifts: input.shifts.filter((shift) => chosen(filters, shift.employee_id)),
    items: input.items.filter(
      (item) =>
        chosen(filters, item.booked_employee_id) &&
        (item.redacted || filters.statuses.includes(item.status)),
    ),
  };
}
