import {
  type BusinessDate,
  type CalendarBookingDto,
  type LeaveBlock,
  type Roster,
  type Shift,
  toMmtIso,
} from '@point/shared';

import type { Axis } from './layout';
import { type SlotState, slotMinutes, slotStartOf, slotState } from './slots';

// The free-slot layer of one column (add-booking-calendar design D6 · D7 · AD-CAL-04): one cell per row of the
// axis with the state of `slotState`; a `busy` row is left out — the booking block over it takes the tap. Pure, so
// the Week and Barber views of #86 reuse it.

export interface SlotCell {
  /** The row of the axis (0 = the first). */
  readonly row: number;
  /** The first instant of the slot, as the wire writes it (`2026-10-05T11:30:00+06:30`). */
  readonly startsAt: string;
  readonly state: Exclude<SlotState, 'busy'>;
}

export function slotCellsOf(input: {
  readonly employeeId: string;
  readonly branchId: string;
  readonly date: BusinessDate;
  readonly axis: Axis;
  readonly now: Date;
  readonly today: BusinessDate;
  readonly windowDays: number;
  readonly closures: Roster['closures'];
  readonly shifts: readonly Shift[];
  readonly leaves: readonly LeaveBlock[];
  readonly items: readonly CalendarBookingDto[];
}): SlotCell[] {
  const cells: SlotCell[] = [];
  slotMinutes(input.axis).forEach((minute, row) => {
    const slotStart = slotStartOf(input.date, minute);
    const state = slotState({
      employeeId: input.employeeId,
      branchId: input.branchId,
      slotStart,
      interval: input.axis.interval,
      now: input.now,
      today: input.today,
      windowDays: input.windowDays,
      closures: input.closures,
      shifts: input.shifts,
      leaves: input.leaves,
      items: input.items,
    });
    if (state !== 'busy') cells.push({ row, startsAt: toMmtIso(slotStart), state });
  });
  return cells;
}
