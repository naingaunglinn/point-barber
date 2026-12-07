// add-pnl task 1.6 / 2.4 — the calendar months of a range (CG-TIME-05): `YYYY-MM` texts, ascending, both ends
// included. No cap: the P&L trend's 12-month limit is the caller's (`monthsBetween` in finance); `SalesRevenue.byMonth`
// fills its empty months from the same list.

const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;

function indexOf(month: string): number {
  const match = MONTH.exec(month);
  if (match === null) throw new RangeError(`Not a month YYYY-MM: ${month}`);
  return Number(match[1]) * 12 + (Number(match[2]) - 1);
}

/** `listMonths('2026-09', '2026-10')` → `['2026-09', '2026-10']`; an inverted range is `[]`. */
export function listMonths(from: string, to: string): string[] {
  const start = indexOf(from);
  const end = indexOf(to);
  return Array.from({ length: Math.max(0, end - start + 1) }, (_, i) => {
    const index = start + i;
    return `${String(Math.floor(index / 12)).padStart(4, '0')}-${String((index % 12) + 1).padStart(2, '0')}`;
  });
}
