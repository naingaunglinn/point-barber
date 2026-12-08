import { type BookingPrefill, newBookingAddress } from './address';

/**
 * Opens the New booking drawer over the page the user is on (AD-NAV-06 · add-staff-booking design D12): the
 * address gets `?drawer=booking:new` and the prefill — a barber and a start the calendar of #37 passes from an
 * empty slot — and `BookingDrawerHost` opens it. Back closes it first.
 */
export function openBookingDrawer(
  router: { readonly push: (address: string) => void },
  page: { readonly pathname: string; readonly search: string },
  prefill: BookingPrefill = {},
): void {
  router.push(newBookingAddress(page, prefill));
}
