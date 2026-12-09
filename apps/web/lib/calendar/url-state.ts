import { type BusinessDate, BookingStatus, businessDateOf, mmtDate } from '@point/shared';

// The address of the calendar (AD-STATE-04 · AD-LAY-05 · AD-NAV-03 · add-booking-calendar design D7 · spec "Calendar
// menu entry and address"; add-booking-calendar-views design D2): `/calendar?branch=<id>&date=YYYY-MM-DD` and,
// beside them, `view=week|list`, `employee=<id>`, `scope=all` (the Barber view), `barbers=<id>,<id>` and
// `status=0,1,2,3`. A default is left out of the address, so the plain Day view of #37 keeps its two parameters.

export const CALENDAR_PATH = '/calendar';

export type CalendarView = 'day' | 'week' | 'list';
const VIEWS: readonly CalendarView[] = ['day', 'week', 'list'];

/** The statuses shown unless the user adds Cancelled (D-BKG-18): Booked, Started, Completed. */
export const DEFAULT_STATUSES: readonly BookingStatus[] = [
  BookingStatus.BOOKED,
  BookingStatus.STARTED,
  BookingStatus.COMPLETED,
];
const STATUS_CODES: readonly BookingStatus[] = [BookingStatus.CANCELLED, ...DEFAULT_STATUSES];

export interface CalendarUrl {
  readonly branch: string | null;
  /** A real business date, or null when the address has none or it is not one (`2026-02-30`). */
  readonly date: BusinessDate | null;
  /** `day` unless the address says another known view. */
  readonly view: CalendarView;
  /** The employee of the Week view and the Barber view; null = the select's opening rule. */
  readonly employee: string | null;
  /** The Barber view: one employee across all branches (`scope=all`). */
  readonly barberView: boolean;
  /** The barber filter; empty = every barber. */
  readonly barbers: readonly string[];
  /** The status filter in status-code order; `DEFAULT_STATUSES` when the address has none. */
  readonly status: readonly BookingStatus[];
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A business date only when it names a real day. */
function validDate(text: string | null): BusinessDate | null {
  if (text === null || !DATE.test(text)) return null;
  try {
    return businessDateOf(mmtDate(text)) === text ? text : null;
  } catch {
    return null;
  }
}

const list = (text: string | null): string[] =>
  text === null
    ? []
    : [...new Set(text.split(',').filter((part) => part !== ''))];

/** The status codes of the address that are statuses, once each, in code order; the default when none is. */
function statuses(text: string | null): readonly BookingStatus[] {
  const wanted = new Set(list(text));
  const chosen = STATUS_CODES.filter((code) => wanted.has(String(code)));
  return chosen.length === 0 ? DEFAULT_STATUSES : chosen;
}

export function parseCalendarUrl(search: URLSearchParams): CalendarUrl {
  const branch = search.get('branch');
  const view = VIEWS.find((candidate) => candidate === search.get('view'));
  const employee = search.get('employee');
  return {
    branch: branch === null || branch === '' ? null : branch,
    date: validDate(search.get('date')),
    view: view ?? 'day',
    employee: employee === null || employee === '' ? null : employee,
    barberView: search.get('scope') === 'all',
    barbers: list(search.get('barbers')),
    status: statuses(search.get('status')),
  };
}

const sameStatuses = (a: readonly BookingStatus[], b: readonly BookingStatus[]): boolean =>
  a.length === b.length && a.every((code, index) => code === b[index]);

/**
 * The address of a view: the branch and the date, in that order, then what differs from the defaults — `view`,
 * `employee`, `scope`, `barbers`, `status`.
 */
export function calendarUrl(state: {
  readonly branch: string;
  readonly date: BusinessDate;
  readonly view?: CalendarView;
  readonly employee?: string | null;
  readonly barberView?: boolean;
  readonly barbers?: readonly string[];
  readonly status?: readonly BookingStatus[];
}): string {
  const query = new URLSearchParams();
  query.set('branch', state.branch);
  query.set('date', state.date);
  if (state.view !== undefined && state.view !== 'day') query.set('view', state.view);
  if (state.employee !== undefined && state.employee !== null) query.set('employee', state.employee);
  if (state.barberView === true) query.set('scope', 'all');
  if (state.barbers !== undefined && state.barbers.length > 0) {
    query.set('barbers', state.barbers.join(','));
  }
  if (state.status !== undefined) {
    const sorted = STATUS_CODES.filter((code) => state.status?.includes(code));
    if (sorted.length > 0 && !sameStatuses(sorted, DEFAULT_STATUSES)) {
      query.set('status', sorted.join(','));
    }
  }
  return `${CALENDAR_PATH}?${query.toString().replaceAll('%2C', ',')}`;
}
