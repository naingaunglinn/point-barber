import { type BusinessDate, plusDays } from '@point/shared';

// The date window of the single-day writes (owners RS1 · RS2 · D-PLT-15 · add-schedule-roster design D3
// step 3 · D4 step 2), pure over Myanmar business dates:
//   create (P2.SHF.03)         today − 7 … today + booking.advance_window_days + 7, both inclusive
//   update / archive (.04/.05) a shift dated on or after today − 7 (no upper bound — the shift exists)
//   reset (P2.SHF.08)          today … today + booking.advance_window_days + 7
// A date outside answers 422 `outside_window` with `context { from, to }` = the allowed first and last
// date; for an update or archive that pair is the create window.

export type ShiftWindowKind = 'create' | 'update' | 'reset';

/** The days a corrected shift may lie back (P2-RULE-07 — "past 7 days for corrections before payroll"). */
export const SHIFT_CORRECTION_DAYS = 7;

/** The days past the booking window that shifts are generated for (the horizon of the generator). */
export const SHIFT_HORIZON_EXTRA_DAYS = 7;

export interface ShiftWindow {
  readonly from: BusinessDate;
  readonly to: BusinessDate;
}

/** The allowed `from` … `to` of `kind` on `today`; `advanceWindowDays` = `booking.advance_window_days`. */
export function windowOf(
  kind: ShiftWindowKind,
  today: BusinessDate,
  advanceWindowDays: number,
): ShiftWindow {
  const to = plusDays(today, advanceWindowDays + SHIFT_HORIZON_EXTRA_DAYS);
  return { from: kind === 'reset' ? today : plusDays(today, -SHIFT_CORRECTION_DAYS), to };
}

export const ShiftDateWindow = {
  /** null when `date` is allowed; else the window for the `context` of the 422. */
  check(
    kind: ShiftWindowKind,
    date: BusinessDate,
    today: BusinessDate,
    advanceWindowDays: number,
  ): ShiftWindow | null {
    const window = windowOf(kind, today, advanceWindowDays);
    if (date < window.from) return window;
    if (kind !== 'update' && date > window.to) return window;
    return null;
  },
} as const;
