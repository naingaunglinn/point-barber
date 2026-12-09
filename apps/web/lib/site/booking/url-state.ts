import type { Locale } from '@point/i18n';

// The URL contract of the booking modal (FE-BK-00 · FE-BK-12 · design D12): while the modal is open the address
// carries `?book=1&branch=…&svc=…&opt=…&barber=…&loc=shop|home&date=…&time=…`. The selections live here so Back, a
// refresh and a shared link all work; the name, phone and address never do (FE-BK-12). `svc` is a comma list of
// service ids and `opt` a list of the same length holding each service's chosen option cell id (empty where the
// service has none) — the only layout the rules leave open, so the cells stay with their service.
export type BookingLocation = 'shop' | 'home';

export interface BookingSelection {
  /** A branch code, upper case. */
  readonly branch: string | null;
  readonly services: readonly string[];
  /** The option cell id of each service, `null` where it has none; always as long as `services`. */
  readonly options: readonly (string | null)[];
  readonly barber: string | null;
  readonly location: BookingLocation;
  /** `YYYY-MM-DD`. */
  readonly date: string | null;
  /** `HH:MM`, 24-hour, Myanmar Time. */
  readonly time: string | null;
}

export const EMPTY_SELECTION: BookingSelection = {
  branch: null,
  services: [],
  options: [],
  barber: null,
  location: 'shop',
  date: null,
  time: null,
};

const BRANCH = /^[A-Za-z0-9]{1,10}$/;
const ID = /^[0-9a-fA-F-]{36}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

const valid = (value: string | null, pattern: RegExp): string | null =>
  value !== null && pattern.test(value) ? value : null;

/** What the address says; every member that does not fit its pattern is ignored (an unknown barber too — FE-BK-00). */
export function parseSelection(params: URLSearchParams): BookingSelection {
  const services: string[] = [];
  const options: (string | null)[] = [];
  const optList = (params.get('opt') ?? '').split(',');
  (params.get('svc') ?? '').split(',').forEach((id, index) => {
    if (!ID.test(id) || services.includes(id)) return;
    services.push(id);
    options.push(valid(optList[index] ?? null, ID));
  });
  const branch = valid(params.get('branch'), BRANCH);
  return {
    branch: branch === null ? null : branch.toUpperCase(),
    services,
    options,
    barber: valid(params.get('barber'), ID),
    location: params.get('loc') === 'home' ? 'home' : 'shop',
    date: valid(params.get('date'), DATE),
    time: valid(params.get('time'), TIME),
  };
}

/** The booking members of a query: written in a fixed order, the empty ones left out. */
export function writeSelection(selection: BookingSelection): URLSearchParams {
  const params = new URLSearchParams();
  params.set('book', '1');
  if (selection.branch !== null) params.set('branch', selection.branch);
  if (selection.services.length > 0) {
    params.set('svc', selection.services.join(','));
    if (selection.options.some((option) => option !== null))
      params.set('opt', selection.options.map((option) => option ?? '').join(','));
  }
  if (selection.barber !== null) params.set('barber', selection.barber);
  if (selection.location === 'home') params.set('loc', 'home');
  if (selection.date !== null) params.set('date', selection.date);
  if (selection.time !== null) params.set('time', selection.time);
  return params;
}

const MEMBERS = ['book', 'branch', 'svc', 'opt', 'barber', 'loc', 'date', 'time'] as const;

/** `search` with every booking member replaced by `selection`'s (the page's own members stay), or removed when null. */
export function withSelection(search: string, selection: BookingSelection | null): string {
  const params = new URLSearchParams(search);
  for (const member of MEMBERS) params.delete(member);
  if (selection !== null)
    for (const [key, value] of writeSelection(selection)) params.append(key, value);
  const text = params.toString();
  return text === '' ? '' : `?${text}`;
}

/** The modal is open on `?book=1` and on the `/<locale>/book` entry path (QR posters, shared links). */
export function isBookingOpen(pathname: string, params: URLSearchParams, locale: Locale): boolean {
  return (
    params.get('book') === '1' || pathname === `/${locale}/book` || pathname === `/${locale}/book/`
  );
}

/** Something was chosen: the leave question (FE-BK-00) and "Continue your booking?" (FE-BK-12) need it. */
export function hasChoices(selection: BookingSelection): boolean {
  return (
    selection.services.length > 0 ||
    selection.barber !== null ||
    selection.date !== null ||
    selection.time !== null ||
    selection.location === 'home'
  );
}
