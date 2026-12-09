import { BookingChannel, BookingStatus } from '@point/shared';

// The address of the Bookings list (AD-LIST-05 · AD-NAV-04 · add-booking-list design D7 · spec "The Bookings list
// screen filters …"): `/bookings/list?q=&from=&to=&status=…&branch=&employee=&channel=…&home=1&sort=`. `FilterBar` keeps
// `q`, `from`, `to` and `status`; this file keeps the other five and leaves every other member of the address —
// `drawer` above all — as it is. A code or id nobody can send is dropped on reading, so a hand-edited address
// never draws a 400 from the API.

export const BOOKING_LIST_PATH = '/bookings/list';

export type BookingListSort = 'starts_at' | '-starts_at';

export interface BookingListUrl {
  /** The branch the link was made for; the screen adopts it as the branch context. */
  readonly branch: string | null;
  readonly employee: string | null;
  readonly channel: readonly BookingChannel[];
  readonly home: boolean;
  readonly sort: BookingListSort;
}

const OWN = ['branch', 'employee', 'channel', 'home', 'sort'] as const;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const channels: readonly number[] = Object.values(BookingChannel);
const statuses: readonly number[] = Object.values(BookingStatus);

const isChannel = (code: number): code is BookingChannel => channels.includes(code);
const isStatus = (code: number): code is BookingStatus => statuses.includes(code);

/** The status codes of an address or a filter that the API accepts, once each (a value outside 0 – 3 is dropped). */
export function knownStatuses(codes: readonly number[]): BookingStatus[] {
  return [...new Set(codes)].filter(isStatus);
}

function uuidOrNull(text: string | null): string | null {
  return text !== null && UUID.test(text) ? text : null;
}

export function parseBookingListUrl(search: URLSearchParams): BookingListUrl {
  const channel = search
    .getAll('channel')
    .map((text) => (/^\d+$/.test(text) ? Number(text) : -1))
    .filter(isChannel);
  return {
    branch: uuidOrNull(search.get('branch')),
    employee: uuidOrNull(search.get('employee')),
    channel: [...new Set(channel)],
    home: search.get('home') === '1',
    sort: search.get('sort') === '-starts_at' ? '-starts_at' : 'starts_at',
  };
}

/** The search of the page with this change's five members written in; the page's other members are kept. */
export function bookingListSearchWith(
  current: URLSearchParams,
  state: BookingListUrl,
): URLSearchParams {
  const next = new URLSearchParams(current);
  for (const name of OWN) next.delete(name);
  if (state.branch !== null) next.set('branch', state.branch);
  if (state.employee !== null) next.set('employee', state.employee);
  for (const code of state.channel) next.append('channel', String(code));
  if (state.home) next.set('home', '1');
  if (state.sort !== 'starts_at') next.set('sort', state.sort);
  return next;
}

/** The address of the list for this state, the page's other members kept. */
export function bookingListUrl(current: URLSearchParams, state: BookingListUrl): string {
  const search = bookingListSearchWith(current, state).toString();
  return search === '' ? BOOKING_LIST_PATH : `${BOOKING_LIST_PATH}?${search}`;
}
