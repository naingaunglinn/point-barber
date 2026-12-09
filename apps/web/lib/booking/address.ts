// The booking drawer is addressable (`?drawer=booking:new[&employee=<id>&starts_at=<iso>]` — AD-NAV-06 ·
// AD-LIST-03 · add-staff-booking design D12): the target the address names, and the address with the drawer
// opened or taken out. The other parameters of the page stay.

const DRAWER = 'drawer';
const EMPLOYEE = 'employee';
const STARTS_AT = 'starts_at';
/** The drawer key of a new booking (`Drawer`'s `urlKey`). */
export const BOOKING_NEW_KEY = 'booking:new';

/** The drawer key of one booking (`?drawer=booking:<id>`). */
export const bookingDrawerKey = (id: string): string => `booking:${id}`;

/** What a caller (the calendar of #37) prefills when it opens the drawer. */
export interface BookingPrefill {
  readonly employeeId?: string;
  readonly startsAt?: string;
}

interface Params {
  readonly get: (name: string) => string | null;
}

/** The prefill of a new-booking address, or null when the address names another drawer or none. */
export function newBookingInAddress(params: Params): BookingPrefill | null {
  if (params.get(DRAWER) !== BOOKING_NEW_KEY) return null;
  const employeeId = params.get(EMPLOYEE);
  const startsAt = params.get(STARTS_AT);
  return {
    ...(employeeId === null || employeeId === '' ? {} : { employeeId }),
    ...(startsAt === null || startsAt === '' ? {} : { startsAt }),
  };
}

/** The id a `?drawer=booking:<id>` address names — the detail drawer — or null (`booking:new` is the create drawer). */
export function bookingInAddress(params: Params): string | null {
  const value = params.get(DRAWER);
  const prefix = 'booking:';
  if (value === null || !value.startsWith(prefix) || value === BOOKING_NEW_KEY) return null;
  const id = value.slice(prefix.length);
  return id === '' ? null : id;
}

/** The address of the page with the new-booking drawer open (`:` stays unescaped, as `Drawer` writes it). */
export function newBookingAddress(
  page: { readonly pathname: string; readonly search: string },
  prefill: BookingPrefill = {},
): string {
  const params = new URLSearchParams(page.search);
  for (const name of [DRAWER, EMPLOYEE, STARTS_AT]) params.delete(name);
  const rest = params.toString();
  const own = [`${DRAWER}=${BOOKING_NEW_KEY}`];
  if (prefill.employeeId !== undefined)
    own.push(`${EMPLOYEE}=${encodeURIComponent(prefill.employeeId)}`);
  if (prefill.startsAt !== undefined) {
    own.push(`${STARTS_AT}=${encodeURIComponent(prefill.startsAt).replace(/%3A/gi, ':')}`);
  }
  return `${page.pathname}?${[rest, ...own].filter((part) => part !== '').join('&')}`;
}

/** The address of the page with the booking drawer and its prefill taken out. */
export function withoutBookingDrawer(page: {
  readonly pathname: string;
  readonly search: string;
}): string {
  const params = new URLSearchParams(page.search);
  for (const name of [DRAWER, EMPLOYEE, STARTS_AT]) params.delete(name);
  const rest = params.toString();
  return rest === '' ? page.pathname : `${page.pathname}?${rest}`;
}

/**
 * The address of the page with the detail drawer of one booking open (`?drawer=booking:<id>` — AD-LIST-03 ·
 * add-booking-list design D7): the page's other parameters stay and a prefill left over from the create drawer
 * goes. Pushed, so Back closes the drawer first and leaves the list and its filters as they were (AD-NAV-06).
 */
export function bookingDetailAddress(
  page: { readonly pathname: string; readonly search: string },
  id: string,
): string {
  const params = new URLSearchParams(page.search);
  for (const name of [DRAWER, EMPLOYEE, STARTS_AT]) params.delete(name);
  const rest = params.toString();
  return `${page.pathname}?${[rest, `${DRAWER}=${bookingDrawerKey(id)}`].filter((part) => part !== '').join('&')}`;
}
