import { type BusinessDate, firstOfMonth, lastOfMonth, plusDays } from '@point/shared';

import { Comparison } from '../reports/comparison.js';

// ComparisonPeriods (add-dashboards task 1.2 · design D4 · P8-RULE-16 · DS4 ★ · DS11 ★ · D-PLT-15): the period a
// tile reads and the period it is compared with. *Today* = `date` against the previous day; *month* = the 1st … `date`
// against the same day range of the previous month, ending at that month's last day when it is shorter (31/Oct →
// 01 – 30/Sep; 31/Mar → 01 – 28/Feb, or 29 in a leap year). Calendar arithmetic only — no offsets.

export interface DatePeriod {
  readonly from: BusinessDate;
  readonly to: BusinessDate;
}

export interface ComparedPeriods {
  readonly current: DatePeriod;
  readonly previous: DatePeriod;
}

const dayOf = (date: BusinessDate): number => Number(date.slice(8, 10));

export const ComparisonPeriods = {
  /** `date` against the day before it. */
  today(date: BusinessDate): ComparedPeriods {
    const before = plusDays(date, -1);
    return { current: { from: date, to: date }, previous: { from: before, to: before } };
  },

  /** The 1st … `date` against the 1st … the same day (clamped) of the previous month. */
  month(date: BusinessDate): ComparedPeriods {
    const firstOfThis = firstOfMonth(date);
    const lastOfPrevious = plusDays(firstOfThis, -1);
    const previousFrom = firstOfMonth(lastOfPrevious);
    const previousDay = Math.min(dayOf(date), dayOf(lastOfPrevious));
    const previousTo = `${previousFrom.slice(0, 8)}${String(previousDay).padStart(2, '0')}`;
    return {
      current: { from: firstOfThis, to: date },
      previous: { from: previousFrom, to: previousTo },
    };
  },

  /** The last day of the month of `date` — kept here so a provider never does its own month arithmetic. */
  endOfMonth: lastOfMonth,

  /** The report layer's rounding (RS4 ★), so a tile and the report's `compare=true` agree; null for a previous 0 or null (DS11 ★). */
  changePercent(current: number | null, previous: number | null): number | null {
    return Comparison.changePercent(current, previous);
  },
};
