import { type BusinessDate, dateRangeForPreset, plusDays } from '@point/shared';

// The week of the calendar (add-booking-calendar-views design D3 · proposal reading 1 · D-PLT-15): Monday to
// Sunday of the Myanmar week that holds the date — the `thisWeek` preset of the shared date logic, on business
// dates only (no instant, no device zone).

/** The 7 business dates Monday … Sunday of the week that holds `date`. */
export function weekOf(date: BusinessDate): BusinessDate[] {
  const { from } = dateRangeForPreset('thisWeek', date);
  return Array.from({ length: 7 }, (_, index) => plusDays(from, index));
}

/** The first and the last date of the week: the `from` and `to` of its one feed and one roster request. */
export function weekRange(date: BusinessDate): {
  readonly from: BusinessDate;
  readonly to: BusinessDate;
} {
  const { from, to } = dateRangeForPreset('thisWeek', date);
  return { from, to };
}

/** What a view reads: its dates. The Day and the List view read the one date; the Week view the week. */
export function datesOf(view: 'day' | 'week' | 'list', date: BusinessDate): BusinessDate[] {
  return view === 'week' ? weekOf(date) : [date];
}

/** How far Previous and Next move: 7 days in the Week view, else 1 (design D3). */
export const stepOf = (view: 'day' | 'week' | 'list'): number => (view === 'week' ? 7 : 1);
