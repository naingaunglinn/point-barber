import type { CalendarBookingDto } from '@point/shared';

// Who may do what on the calendar (add-booking-calendar reading 10 · P3.BKG.04 · P3.BKG.05 · AD-PERM-02): the
// screen never offers a control that would answer 403 or 404. Pure — the screen passes `can` of the grants and the
// caller's own employee id; the API checks every request again.

export type BookingCode = 'booking.view' | 'booking.create' | 'booking.update' | 'booking.delete';
export type BookingCan = (code: BookingCode, options?: { readonly branchId: string }) => boolean;

const CODES: readonly BookingCode[] = [
  'booking.view',
  'booking.create',
  'booking.update',
  'booking.delete',
];

export interface CalendarWho {
  /** The caller's own employee id; null for a user without an employee record. */
  readonly employeeId: string | null;
  readonly can: BookingCan;
}

/** Any `booking.*` code, at any branch — the Calendar entry and the route (reading 1). */
export const holdsAnyBooking = (can: BookingCan): boolean => CODES.some((code) => can(code));

/** Any `booking.*` code over the branch — `booking.view⁺` (P3.BKG.05). */
export const holdsBookingAt = (can: BookingCan, branchId: string): boolean =>
  CODES.some((code) => can(code, { branchId }));

/** A free slot opens the create drawer for a `booking.create` holder of the branch, or on one's own column. */
export function canCreate(
  column: { readonly employee_id: string },
  branchId: string,
  who: CalendarWho,
): boolean {
  return (
    who.can('booking.create', { branchId }) ||
    (who.employeeId !== null && column.employee_id === who.employeeId)
  );
}

/**
 * A block opens the detail drawer unless it is redacted, for a holder of a `booking.*` code at its branch or its
 * booked barber (P3.BKG.05); the "At branch" block of a redacted booking is never interactive.
 */
export function canOpen(item: CalendarBookingDto, who: CalendarWho): boolean {
  if (item.redacted) return false;
  return (
    holdsBookingAt(who.can, item.branch_id) ||
    (who.employeeId !== null && item.booked_employee_id === who.employeeId)
  );
}
