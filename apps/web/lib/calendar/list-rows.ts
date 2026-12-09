import type { CalendarBookingDto } from '@point/shared';

import type { WholeItem } from './day-model';

// The rows of the List view (add-booking-calendar-views design D5 · proposal reading 2 · P1-RULE-05 · AD-CAL-07):
// the feed's items that are whole — a redacted item is never a row — in time order. A branch view lists only the
// bookings at that branch (the feed also carries the shown employees' bookings at other branches as busy time);
// the Barber view (`branchId` null) lists every branch's.

export function listRows(
  items: readonly CalendarBookingDto[],
  view: { readonly branchId: string | null },
): WholeItem[] {
  return items
    .filter((item): item is WholeItem => !item.redacted)
    .filter((item) => view.branchId === null || item.branch_id === view.branchId)
    .sort(
      (a, b) =>
        a.starts_at.localeCompare(b.starts_at) ||
        a.booked_employee_id.localeCompare(b.booked_employee_id) ||
        a.id.localeCompare(b.id),
    );
}
