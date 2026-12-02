import { type BusinessDate, isoWeekdayOf, plusDays } from '@point/shared';

// The week of the roster (AD-SCH-02): Monday first, seven dates (P2.SHF.01 reads at most 42).

/** The Monday on or before `day`. */
export function mondayOf(day: BusinessDate): BusinessDate {
  return plusDays(day, 1 - isoWeekdayOf(day));
}

/** The seven dates of the week that starts on `monday`. */
export function weekDates(monday: BusinessDate): BusinessDate[] {
  return Array.from({ length: 7 }, (_, index) => plusDays(monday, index));
}

/** `week=` of the address: a Monday as `YYYY-MM-DD`, else null. */
export function weekOfAddress(value: string | null): BusinessDate | null {
  if (value === null || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  return Number.isNaN(Date.parse(`${value}T00:00:00Z`)) ? null : mondayOf(value);
}
