import { plusDays } from './business-date.js';
import type { BusinessDate } from './instant.js';

// add-cash-outs-returns task 1.6 — the Myanmar calendar month of a business date (CG-TIME-04 · CG-TIME-05 ·
// P7-RULE-12 · design D3). Calendar dates only; no offset arithmetic.

export interface MonthBounds {
  readonly first: BusinessDate;
  readonly last: BusinessDate;
}

/** `2026-10-31` → `{ first: '2026-10-01', last: '2026-10-31' }`; February follows the calendar year. */
export function monthBounds(date: BusinessDate): MonthBounds {
  const match = /^(\d{4})-(\d{2})-\d{2}$/.exec(date);
  if (match === null) throw new RangeError(`Not a business date: ${date}`);
  const year = Number(match[1]);
  const month = Number(match[2]);
  const first = `${match[1]}-${match[2]}-01`;
  const nextFirst =
    month === 12
      ? `${String(year + 1).padStart(4, '0')}-01-01`
      : `${match[1]}-${String(month + 1).padStart(2, '0')}-01`;
  return { first, last: plusDays(nextFirst, -1) };
}
