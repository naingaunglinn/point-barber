import { plusDays } from '../time/business-date.js';
import { type BusinessDate } from '../time/instant.js';
import { REPORT_MAX_DAYS, REPORT_MAX_MONTHS } from './constants.js';

// ReportPeriod.resolve (add-reports-sales task 1.4 · design D2 · readings 2 and 3): a pure function of the
// request's `from` / `to`, the report's shape and today's Myanmar date. The checks come in this order:
// `from` after `to` → 400 `validation`; `to` after today (⑨: after today + `futureDays`) → 422 `date_in_future`;
// more than 366 dates counted inclusively → 422 `range_too_long { max_days: 366 }`. A monthly report (⑥ ⑦ ⑧) then snaps `from` to the 1st of its
// month and `to` to the last day of its month and refuses more than 12 months with the same code.

export interface ReportPeriod {
  readonly from: BusinessDate;
  readonly to: BusinessDate;
}

export type PeriodResult =
  | {
      readonly ok: true;
      readonly period: ReportPeriod;
      /** The months of a monthly report, `YYYY-MM` oldest first; empty for the other reports. */
      readonly months: readonly string[];
    }
  | {
      readonly ok: false;
      readonly code: 'validation' | 'date_in_future' | 'range_too_long';
      readonly maxDays?: number;
    };

export interface PeriodShape {
  /** ⑥ ⑦ ⑧: the range snaps to whole months. */
  readonly monthly: boolean;
  /**
   * ⑨ only (add-reports-operations D2): `to` may be this many days after today — `booking.advance_window_days`,
   * read once per request. Absent = 0: `to ≤ today`.
   */
  readonly futureDays?: number;
  /** The default range of a request without dates: This month (the default, ①–⑦) or Today (⑧ ⑨ ⑩ — AD-RPT-02). */
  readonly preset?: 'this_month' | 'today';
}

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86_400_000;

function utcDay(day: BusinessDate): number {
  const match = DATE.exec(day);
  if (match === null) throw new RangeError(`Not a business date: ${day}`);
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) / DAY_MS;
}

/** The business dates from `from` to `to` inclusive (`2026-10-05` to `2026-10-05` is 1). */
export function datesInRange(from: BusinessDate, to: BusinessDate): number {
  return utcDay(to) - utcDay(from) + 1;
}

function parts(day: BusinessDate): { year: number; month: number } {
  const match = DATE.exec(day);
  if (match === null) throw new RangeError(`Not a business date: ${day}`);
  return { year: Number(match[1]), month: Number(match[2]) };
}

const two = (value: number): string => String(value).padStart(2, '0');

/** The first day of the month of a business date (`2026-09-15` → `2026-09-01`). */
export function firstOfMonth(day: BusinessDate): BusinessDate {
  const { year, month } = parts(day);
  return `${year}-${two(month)}-01`;
}

/** The last day of the month of a business date (`2026-10-05` → `2026-10-31`). */
export function lastOfMonth(day: BusinessDate): BusinessDate {
  const { year, month } = parts(day);
  const next = month === 12 ? `${year + 1}-01-01` : `${year}-${two(month + 1)}-01`;
  return plusDays(next, -1);
}

/** The months from the month of `from` to the month of `to`, `YYYY-MM`. */
export function monthsInRange(from: BusinessDate, to: BusinessDate): string[] {
  const start = parts(from);
  const end = parts(to);
  const count = (end.year - start.year) * 12 + (end.month - start.month) + 1;
  return Array.from({ length: Math.max(count, 0) }, (_, index) => {
    const ordinal = start.month - 1 + index;
    return `${start.year + Math.floor(ordinal / 12)}-${two((ordinal % 12) + 1)}`;
  });
}

export function resolveReportPeriod(
  query: { readonly from?: BusinessDate | undefined; readonly to?: BusinessDate | undefined },
  shape: PeriodShape,
  today: BusinessDate,
): PeriodResult {
  // The preset is This month (RS2 ★: the 1st of the current month to today) unless the report opens on Today.
  const from = query.from ?? (shape.preset === 'today' ? today : firstOfMonth(today));
  const to = query.to ?? today;
  if (from > to) return { ok: false, code: 'validation' };
  if (to > plusDays(today, shape.futureDays ?? 0)) return { ok: false, code: 'date_in_future' };
  if (datesInRange(from, to) > REPORT_MAX_DAYS) {
    return { ok: false, code: 'range_too_long', maxDays: REPORT_MAX_DAYS };
  }
  if (!shape.monthly) return { ok: true, period: { from, to }, months: [] };
  const snapped = { from: firstOfMonth(from), to: lastOfMonth(to) };
  const months = monthsInRange(snapped.from, snapped.to);
  if (months.length > REPORT_MAX_MONTHS) {
    return { ok: false, code: 'range_too_long', maxDays: REPORT_MAX_DAYS };
  }
  return { ok: true, period: snapped, months };
}
