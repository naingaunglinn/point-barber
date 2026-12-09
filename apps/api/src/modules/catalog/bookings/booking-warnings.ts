import {
  type BookingWarning,
  type BookingWarningItem,
  BookingWarningCode,
  toMmtIso,
} from '@point/shared';

import { WARNING_ITEMS_MAX } from '../../../common/limits.js';
import type { CatalogueBooking } from './catalogue-bookings.port.js';

// The booking warnings of the catalogue, price and eligibility writes (add-booking-config-warnings design D6 ·
// owner BW5 ★ · API-DATA-10): the item names the booking, its barber, branch and times — never the customer, a
// phone, an amount or a note. Items are in `starts_at`, then booking id order (the port's order); a warning holds
// at most `WARNING_ITEMS_MAX` of them (CG-ARCH-09), and `params.count` is the number it holds.

/** The item of a booking; `serviceId` only for `not_eligible_with_bookings`. */
export function bookingItem(row: CatalogueBooking, serviceId?: string): BookingWarningItem {
  return {
    booking_id: row.booking_id,
    employee_id: row.employee_id,
    branch_id: row.branch_id,
    starts_at: toMmtIso(row.starts_at),
    ends_at: toMmtIso(row.ends_at),
    ...(serviceId === undefined ? {} : { service_id: serviceId }),
  };
}

/** The first `WARNING_ITEMS_MAX` rows; `cut` is true when more came back (the caller logs one `warn` line). */
export function cut<T>(rows: readonly T[]): { readonly kept: readonly T[]; readonly cut: boolean } {
  return rows.length > WARNING_ITEMS_MAX
    ? { kept: rows.slice(0, WARNING_ITEMS_MAX), cut: true }
    : { kept: rows, cut: false };
}

function warningOf(
  code: BookingWarning['code'],
  items: readonly BookingWarningItem[],
): BookingWarning | null {
  return items.length === 0 ? null : { code, params: { count: items.length }, items: [...items] };
}

/** P2.SVC.04 / 05 / 06 — the bookings that still hold the service. */
export const serviceInactiveWarning = (items: readonly BookingWarningItem[]) =>
  warningOf(BookingWarningCode.SERVICE_INACTIVE_WITH_BOOKINGS, items);

/** P2.PRC.02 / 04 — the bookings whose price this write raised. */
export const priceRaisedWarning = (items: readonly BookingWarningItem[]) =>
  warningOf(BookingWarningCode.PRICE_RAISED_WITH_BOOKINGS, items);

/** P2.ELG.02 — the bookings of an employee who no longer does the service there. */
export const notEligibleWarning = (items: readonly BookingWarningItem[]) =>
  warningOf(BookingWarningCode.NOT_ELIGIBLE_WITH_BOOKINGS, items);
