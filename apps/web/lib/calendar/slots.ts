import {
  type BusinessDate,
  BookingStatus,
  type CalendarBookingDto,
  type LeaveBlock,
  type Roster,
  type Shift,
  businessDateOf,
  mmtInstant,
  plusDays,
  toDate,
} from '@point/shared';

import type { Axis } from './layout';

// The slot rules of the Day view (add-booking-calendar design D6 · D-BKG-06 · D-BKG-23 · D-LV-04 · D-PLT-15 ·
// P2-RULE-10): pure, so the Week and Barber views of #86 reuse them. They only pre-filter what the screen offers;
// the create drawer's availability check and the database EXCLUDE decide the final time (AD-CAL-05).

/** Why a free-looking slot may not be booked, or `bookable`. */
export type SlotState =
  'bookable' | 'busy' | 'closed' | 'outsideWindow' | 'past' | 'onLeave' | 'offShift';

export interface SlotInput {
  readonly employeeId: string;
  readonly branchId: string;
  /** The first instant of the slot. */
  readonly slotStart: Date;
  /** The slot interval in minutes (`booking.slot_interval_minutes`). */
  readonly interval: number;
  /** Now, from the clock the screen ticks each minute — never read here. */
  readonly now: Date;
  /** Today in Myanmar Time, recomputed with `now` (a page left open past 00:00). */
  readonly today: BusinessDate;
  /** `booking.advance_window_days`. */
  readonly windowDays: number;
  readonly closures: Roster['closures'];
  readonly shifts: readonly Shift[];
  readonly leaves: readonly LeaveBlock[];
  readonly items: readonly CalendarBookingDto[];
}

const MS_PER_MINUTE = 60_000;

const within = (instant: number, from: string, to: string): boolean =>
  Date.parse(from) <= instant && instant < Date.parse(to);

/**
 * The state of one slot of one employee's column, checked in the order of design D6: a slot under a booking
 * block is `busy` (it opens the block, not the drawer); then `closed` (a closure of the branch on the date),
 * `outsideWindow` (a date after today + the window), `past` (the slot starts at or before now — the first
 * bookable start is the boundary strictly after now, D-BKG-23), `onLeave` (inside a leave block) and
 * `offShift` (not inside a shift of the employee at the branch).
 */
export function slotState(input: SlotInput): SlotState {
  const start = input.slotStart.getTime();
  const end = start + input.interval * MS_PER_MINUTE;
  const date = businessDateOf(input.slotStart);
  const busy = input.items.some(
    (item) =>
      item.booked_employee_id === input.employeeId &&
      (item.redacted || item.status !== BookingStatus.CANCELLED) &&
      Date.parse(item.block_starts_at) < end &&
      Date.parse(item.block_ends_at) > start,
  );
  if (busy) return 'busy';
  if (
    input.closures.some((closure) => closure.branch_id === input.branchId && closure.date === date)
  ) {
    return 'closed';
  }
  if (date > plusDays(input.today, input.windowDays)) return 'outsideWindow';
  if (start <= input.now.getTime()) return 'past';
  if (
    input.leaves.some(
      (leave) =>
        leave.employee_id === input.employeeId && within(start, leave.start_at, leave.end_at),
    )
  ) {
    return 'onLeave';
  }
  const onShift = input.shifts.some(
    (shift) =>
      shift.employee_id === input.employeeId &&
      shift.branch_id === input.branchId &&
      within(start, shift.starts_at, shift.ends_at),
  );
  return onShift ? 'bookable' : 'offShift';
}

/** The first instant of the row at `minute` (from midnight) of `date`. */
export function slotStartOf(date: BusinessDate, minute: number): Date {
  const hours = String(Math.floor(minute / 60)).padStart(2, '0');
  const minutes = String(minute % 60).padStart(2, '0');
  return toDate(mmtInstant(date, `${hours}:${minutes}`));
}

/** The first minute of every row of the axis. */
export function slotMinutes(axis: Axis): number[] {
  return Array.from({ length: axis.rows }, (_, row) => axis.start + row * axis.interval);
}
