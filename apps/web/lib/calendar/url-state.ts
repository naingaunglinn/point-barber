import { type BusinessDate, businessDateOf, mmtDate } from '@point/shared';

// The address of the calendar (AD-STATE-04 · AD-LAY-05 · add-booking-calendar design D7 · spec "Calendar menu entry
// and address"): `/calendar?branch=<id>&date=YYYY-MM-DD`. add-booking-calendar-views (#86) extends it with `view`,
// `employee`, `scope`, `barbers` and `status`; the members of this change keep their names.

export const CALENDAR_PATH = '/calendar';

export interface CalendarUrl {
  readonly branch: string | null;
  /** A real business date, or null when the address has none or it is not one (`2026-02-30`). */
  readonly date: BusinessDate | null;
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

export function parseCalendarUrl(search: URLSearchParams): CalendarUrl {
  const branch = search.get('branch');
  return {
    branch: branch === null || branch === '' ? null : branch,
    date: validDate(search.get('date')),
  };
}

/** The address of a view: the branch and the date, in that order. */
export function calendarUrl(state: {
  readonly branch: string;
  readonly date: BusinessDate;
}): string {
  const query = new URLSearchParams();
  query.set('branch', state.branch);
  query.set('date', state.date);
  return `${CALENDAR_PATH}?${query.toString()}`;
}
