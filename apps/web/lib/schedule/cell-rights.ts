import { type BusinessDate, plusDays } from '@point/shared';

import type { ScheduleAccess } from './access';

// What a cell of the roster offers (AD-SCH-02 · AD-PERM-02 · design D6): a control is shown only when the
// caller holds the code for the branch, the date is inside the write window of the API (owners RS1 / RS2 —
// `ShiftDateWindow`: create `today − 7 … today + advance window + 7`, edit and remove from `today − 7`, reset
// `today … horizon`), the row is not the caller's own for today or earlier (owner C11) and the date is not in
// a period a 423 refused. The API checks every request again; this only keeps the screen from offering what
// it will refuse.

/** Days before today a single-day write still reaches (RS1). */
export const WRITE_DAYS_BACK = 7;
/** Days added to the booking window for the last shift date (the generation horizon). */
export const WRITE_DAYS_EXTRA = 7;

export interface CellContext {
  readonly date: BusinessDate;
  readonly today: BusinessDate;
  /** `booking.advance_window_days`. */
  readonly advanceWindowDays: number;
  /** The row is the caller's own employee. */
  readonly own: boolean;
  /** A period a 423 `payroll_finalized` named, read-only for the session. */
  readonly locked: { readonly start: BusinessDate; readonly end: BusinessDate } | null;
}

export interface CellRights {
  readonly add: boolean;
  readonly edit: boolean;
  readonly remove: boolean;
  readonly reset: boolean;
}

const NONE: CellRights = { add: false, edit: false, remove: false, reset: false };

export function cellRights(
  access: Pick<ScheduleAccess, 'createsAt' | 'updatesAt' | 'deletesAt'>,
  branchId: string,
  cell: CellContext,
): CellRights {
  const { date, today, own, locked } = cell;
  if (locked !== null && date >= locked.start && date <= locked.end) return NONE;
  if (own && date <= today) return NONE;
  const first = plusDays(today, -WRITE_DAYS_BACK);
  const horizon = plusDays(today, cell.advanceWindowDays + WRITE_DAYS_EXTRA);
  return {
    add: access.createsAt(branchId) && date >= first && date <= horizon,
    edit: access.updatesAt(branchId) && date >= first,
    remove: access.deletesAt(branchId) && date >= first,
    reset: access.updatesAt(branchId) && date >= today && date <= horizon,
  };
}
