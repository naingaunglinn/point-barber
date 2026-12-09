import {
  type BusinessDate,
  type CalendarBookingDto,
  type EmployeePickDto,
  type LeaveBlock,
  type LeaveType,
  type Locale,
  type Shift,
} from '@point/shared';

import { type ColumnModel, type DayModel, branchNamer, entriesOf, leaveLabeler } from './day-model';
import { type Span, axisOf, blockSpan, dateOf, shiftSpan } from './layout';

// What the Week and the Barber view draw (add-booking-calendar-views design D3 · D4 · AD-CAL-06 · AD-CAL-03 ·
// P1-RULE-05): one employee over a list of dates — the 7 days of the week, or the one day of the Barber view —
// worked out from the feed and the roster. One axis over every date (earliest start … latest end, whole hours), so
// the rows line up; one column per date. `branchId` is the Week view's branch, or null for the Barber view: its
// feed and roster were read with `employee_id` alone, so every shift and booking of every branch is here, each
// labelled with its branch, and a redacted booking is a hatched, not interactive "At branch" block. Pure.

type Person = Pick<EmployeePickDto, 'id' | 'employee_code' | 'display_name' | 'photo_url'>;

export function rangeModelOf(input: {
  readonly dates: readonly BusinessDate[];
  readonly employeeId: string;
  readonly person: Person | null;
  /** The Week view's branch; null = the Barber view (every branch). */
  readonly branchId: string | null;
  /** `booking.slot_interval_minutes`. */
  readonly interval: number;
  readonly locale: Locale;
  readonly shifts: readonly Shift[];
  readonly leaves: readonly LeaveBlock[];
  readonly items: readonly CalendarBookingDto[];
  readonly leaveTypes: readonly LeaveType[];
  readonly branches: readonly {
    readonly id: string;
    readonly name_mm: string;
    readonly name_en: string | null;
  }[];
}): DayModel {
  const { employeeId, branchId } = input;
  const shiftsOf = (date: BusinessDate): Shift[] =>
    input.shifts.filter(
      (shift) =>
        shift.employee_id === employeeId &&
        shift.shift_date === date &&
        (branchId === null || shift.branch_id === branchId),
    );
  const itemsOf = (date: BusinessDate): CalendarBookingDto[] =>
    input.items.filter(
      (item) => item.booked_employee_id === employeeId && dateOf(item.block_starts_at) === date,
    );

  const spans: Span[] = input.dates.flatMap((date) => [
    ...shiftsOf(date).map((shift) => shiftSpan(shift, date)),
    ...itemsOf(date).map((item) => blockSpan(item, date)),
  ]);
  const axis = axisOf(spans, input.interval);
  if (axis === null) return { axis: null, columns: [] };

  const branchName = branchNamer(input.branches, input.locale);
  const leaveLabel = leaveLabeler(input.leaveTypes, input.locale);
  const column = {
    employee_id: employeeId,
    code: input.person?.employee_code ?? null,
    display_name: input.person?.display_name ?? null,
    photo_url: input.person?.photo_url ?? null,
    unassigned: input.person === null,
  };
  return {
    axis,
    columns: input.dates.map((date): ColumnModel => {
      const shifts = shiftsOf(date);
      return {
        column,
        key: date,
        date,
        shiftSpans: shifts.map((shift) => shiftSpan(shift, date)),
        ...(branchId === null
          ? {
              offShift: false,
              shiftLabels: shifts.map((shift) => ({
                span: shiftSpan(shift, date),
                label: branchName(shift.branch_id),
              })),
            }
          : {}),
        entries: entriesOf({
          date,
          axis,
          employeeId,
          items: itemsOf(date),
          leaves: input.leaves,
          branchId,
          branchName,
          leaveLabel,
        }),
      };
    }),
  };
}
