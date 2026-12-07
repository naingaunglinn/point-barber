import { type BusinessDate, type Mmk, divideMoneyHalfUp, multiplyMoney } from '@point/shared';

import { dayOf } from '../calc/period.js';

// SalaryProration — the basic salary of a payroll period (add-salaries-pay-tab design D4 · P5-RULE-04 ·
// P5-RULE-20 · owner C5). Pure: no database read, no float. Each non-archived row is cut at calendar-month
// boundaries and every segment is `round_half_up(amount × days ÷ days in that month)` on BigInt; the
// segments are summed. Dates are Myanmar calendar dates `YYYY-MM-DD`; the caller passes no archived row.

/** The members of a salary row the proration reads. */
export interface ProrationRow {
  readonly basic_salary_amount: Mmk;
  readonly effective_from: BusinessDate;
  readonly effective_to: BusinessDate | null;
}

const DAY_MS = 86_400_000;
const epochDay = (day: BusinessDate): number => Date.parse(`${day}T00:00:00Z`) / DAY_MS;
const daysInMonth = (day: BusinessDate): number =>
  new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)), 0)).getUTCDate();

/** The basic salary of `period` (both days inclusive) from the rows that overlap it; 0 for none. */
function basicFor(
  rows: readonly ProrationRow[],
  period: { readonly start: BusinessDate; readonly end: BusinessDate },
): Mmk {
  let total = 0n;
  for (const row of rows) {
    // `YYYY-MM-DD` strings sort as dates.
    const from = row.effective_from > period.start ? row.effective_from : period.start;
    const to =
      row.effective_to !== null && row.effective_to < period.end ? row.effective_to : period.end;
    let cursor = from;
    while (cursor <= to) {
      const month = cursor.slice(0, 7);
      const monthEnd = `${month}-${String(daysInMonth(cursor)).padStart(2, '0')}`;
      const segmentEnd = monthEnd < to ? monthEnd : to;
      const days = epochDay(segmentEnd) - epochDay(cursor) + 1;
      const share = divideMoneyHalfUp(
        multiplyMoney(row.basic_salary_amount, days),
        BigInt(daysInMonth(cursor)),
      );
      total += share ?? 0n;
      cursor = dayOf(epochDay(segmentEnd) * DAY_MS + DAY_MS);
    }
  }
  return total as Mmk;
}

export const SalaryProration = { basicFor } as const;
