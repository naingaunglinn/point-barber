import { type BusinessDate, PayrollPeriodType } from '@point/shared';

// Does a period fit its type? (P5.RUN.02 · P5-RULE-05 · D-PAYR-01.) Pure, on Myanmar calendar dates
// (`YYYY-MM-DD`); a malformed date is the caller's 400 `validation`, not decided here.

const DAY_MS = 86_400_000;
const WEEK = 7;
const CUSTOM_MAX_DAYS = 31;

const epochDay = (date: BusinessDate): number => Date.parse(`${date}T00:00:00Z`) / DAY_MS;

/** `YYYY-MM-DD` of a UTC-midnight instant given in epoch milliseconds (no toISOString cut, CG-TIME-02). */
export function dayOf(epochMs: number): BusinessDate {
  const day = new Date(epochMs);
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${day.getUTCFullYear()}-${pad(day.getUTCMonth() + 1)}-${pad(day.getUTCDate())}`;
}

/** The last day of the month of `date`, as `YYYY-MM-DD`. */
function lastDayOfMonth(date: BusinessDate): BusinessDate {
  return dayOf(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)), 0));
}

/**
 * MONTHLY = exactly one calendar month, WEEKLY = 7 days, BIWEEKLY = 14 days, CUSTOM = 1 to 31 days, the
 * end day counted; an end before the start is never valid. No weekday is required (reading 3).
 */
export function periodValid(
  type: PayrollPeriodType,
  start: BusinessDate,
  end: BusinessDate,
): boolean {
  const days = epochDay(end) - epochDay(start) + 1;
  if (!Number.isInteger(days) || days < 1) return false;
  switch (type) {
    case PayrollPeriodType.MONTHLY:
      return start.endsWith('-01') && end === lastDayOfMonth(start);
    case PayrollPeriodType.WEEKLY:
      return days === WEEK;
    case PayrollPeriodType.BIWEEKLY:
      return days === 2 * WEEK;
    case PayrollPeriodType.CUSTOM:
      return days <= CUSTOM_MAX_DAYS;
    default:
      return false;
  }
}
