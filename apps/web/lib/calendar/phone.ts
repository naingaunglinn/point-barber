// The phone layout of the Day view (add-booking-calendar design D7 · AD-CAL-07 · owner CAL-2): which column shows,
// and what a horizontal swipe on the grid does. Pure.

/** The least horizontal travel of a swipe, in px (design D7). */
export const SWIPE_PX = 48;

/**
 * The day a swipe moves to: a swipe to the left shows the next day (+1), to the right the previous one (-1); a
 * short swipe or one that is more vertical than horizontal (a scroll) moves nothing (0).
 */
export function swipeStep(dx: number, dy: number): -1 | 0 | 1 {
  if (Math.abs(dx) < SWIPE_PX || Math.abs(dx) <= Math.abs(dy)) return 0;
  return dx < 0 ? 1 : -1;
}

/**
 * The column a phone shows: the one the user chose when it is still a column, else the caller's own column, else
 * the first in order (owner CAL-2 ★). Null when there is no column.
 */
export function phoneColumnId(
  columns: readonly { readonly employee_id: string }[],
  chosen: string | null,
  own: string | null,
): string | null {
  const has = (id: string | null): id is string =>
    id !== null && columns.some((column) => column.employee_id === id);
  if (has(chosen)) return chosen;
  if (has(own)) return own;
  return columns[0]?.employee_id ?? null;
}
