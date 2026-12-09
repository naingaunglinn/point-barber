import { bookingDrawerKey } from '../booking/address';

// The address that opens the detail of a booking over the calendar (AD-NAV-06 · AD-BKG-03 · add-booking-calendar
// design D7 · add-staff-booking design D12): the page's own parameters stay and `drawer=booking:<id>` is added — the
// booking drawer host of the signed-in area reads it. Back closes the drawer first and keeps the view.

export function bookingDetailAddress(
  page: { readonly pathname: string; readonly search: string },
  bookingId: string,
): string {
  const params = new URLSearchParams(page.search);
  params.delete('drawer');
  const rest = params.toString();
  return `${page.pathname}?${[rest, `drawer=${bookingDrawerKey(bookingId)}`].filter((part) => part !== '').join('&')}`;
}
