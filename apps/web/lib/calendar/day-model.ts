import {
  type BusinessDate,
  type CalendarBookingDto,
  type EmployeePickDto,
  type LeaveBlock,
  type LeaveType,
  type Locale,
  type Shift,
  localized,
} from '@point/shared';

import {
  type Axis,
  type DayColumn,
  type Span,
  axisOf,
  blockSpan,
  clipToAxis,
  columnsOf,
  minuteOf,
  shiftSpan,
} from './layout';

// What the Day view draws, worked out from the feed and the roster (add-booking-calendar design D5 · D7): the
// axis, the columns and, in each column, the shift spans (the rest is hatched) and the entries — booking blocks,
// "At branch" blocks and leave blocks. Pure, so #86's Week and Barber views build theirs the same way.

/** A booking inside the read scope (`redacted` = false). */
export type WholeItem = Extract<CalendarBookingDto, { redacted: false }>;

/** One thing drawn in a column; `start` / `end` are minutes from midnight of the date, clipped to the axis. */
export type ColumnEntry = Span & { readonly key: string } & (
    | {
        readonly kind: 'booking';
        readonly item: WholeItem;
        /** The Barber view labels each booking with its branch (AD-CAL-03 · #86); a branch view leaves it out. */
        readonly branchName?: string;
      }
    | {
        readonly kind: 'away';
        readonly item: CalendarBookingDto;
        /** The name of the other branch, in the language of the screen. */
        readonly branchName: string;
      }
    | { readonly kind: 'leave'; readonly label: string | null; readonly pending: boolean }
  );

export interface ColumnModel {
  readonly column: DayColumn;
  /** Unique among the columns of a grid when `column.employee_id` is not — the Week view's seven dates. */
  readonly key?: string;
  /** The date of a Week / Barber column; the Day view has one date, the screen's. */
  readonly date?: BusinessDate;
  /** The Barber view draws no off-shift hatching (design D4: there is no viewed branch); default true. */
  readonly offShift?: boolean;
  /** The Barber view's label over each shift (`Point 1.0`); the other views leave it out. */
  readonly shiftLabels?: readonly { readonly span: Span; readonly label: string }[];
  /** The employee's shifts at the viewed branch on the date — everything else in the column is off shift. */
  readonly shiftSpans: readonly Span[];
  readonly entries: readonly ColumnEntry[];
}

export interface DayModel {
  /** Null when nobody works at the branch on the date and nothing is booked: the empty state. */
  readonly axis: Axis | null;
  readonly columns: readonly ColumnModel[];
}

const MINUTES_PER_DAY = 1_440;
const LEAVE_PENDING = 1;

export function dayModelOf(input: {
  readonly date: BusinessDate;
  readonly branchId: string;
  /** `booking.slot_interval_minutes`. */
  readonly interval: number;
  readonly locale: Locale;
  readonly shifts: readonly Shift[];
  readonly leaves: readonly LeaveBlock[];
  readonly items: readonly CalendarBookingDto[];
  readonly people: readonly Pick<
    EmployeePickDto,
    'id' | 'employee_code' | 'display_name' | 'photo_url'
  >[];
  readonly leaveTypes: readonly LeaveType[];
  readonly branches: readonly {
    readonly id: string;
    readonly name_mm: string;
    readonly name_en: string | null;
  }[];
}): DayModel {
  const { date, branchId } = input;
  const atBranch = input.shifts.filter(
    (shift) => shift.branch_id === branchId && shift.shift_date === date,
  );
  const columns = columnsOf({
    branchId,
    date,
    shifts: atBranch,
    items: input.items,
    people: input.people,
  });
  const shown = new Set(columns.map((column) => column.employee_id));
  const items = input.items.filter((item) => shown.has(item.booked_employee_id));
  const axis = axisOf(
    [
      ...atBranch
        .filter((shift) => shown.has(shift.employee_id))
        .map((shift) => shiftSpan(shift, date)),
      ...items.map((item) => blockSpan(item, date)),
    ],
    input.interval,
  );
  if (axis === null) return { axis: null, columns: [] };

  const branchName = branchNamer(input.branches, input.locale);
  const leaveLabel = leaveLabeler(input.leaveTypes, input.locale);

  return {
    axis,
    columns: columns.map((column): ColumnModel => {
      const mine = (employeeId: string) => employeeId === column.employee_id;
      const entries = entriesOf({
        date,
        axis,
        employeeId: column.employee_id,
        items,
        leaves: input.leaves,
        branchId,
        branchName,
        leaveLabel,
      });
      return {
        column,
        shiftSpans: atBranch
          .filter((shift) => mine(shift.employee_id))
          .map((shift) => shiftSpan(shift, date)),
        entries,
      };
    }),
  };
}

/** The name of a branch in the language of the screen; empty for a branch the list does not hold. */
export const branchNamer =
  (
    branches: readonly {
      readonly id: string;
      readonly name_mm: string;
      readonly name_en: string | null;
    }[],
    locale: Locale,
  ) =>
  (id: string): string => {
    const branch = branches.find((candidate) => candidate.id === id);
    return branch === undefined ? '' : localized(branch, 'name', locale);
  };

/** The name of a leave type in the language of the screen; null for a type the list does not hold. */
export const leaveLabeler =
  (leaveTypes: readonly LeaveType[], locale: Locale) =>
  (typeId: string): string | null => {
    const type = leaveTypes.find((candidate) => candidate.id === typeId);
    return type === undefined ? null : localized(type, 'name', locale);
  };

/**
 * What one employee's column draws on `date`: the booking blocks at the viewed branch, the "At branch" blocks of
 * every other booking and the leave blocks, each clipped to the axis. `branchId` null is the Barber view: every
 * whole booking is a booking block, labelled with its branch, and only a redacted one is an "At branch" block.
 */
export function entriesOf(input: {
  readonly date: BusinessDate;
  readonly axis: Axis;
  readonly employeeId: string;
  readonly items: readonly CalendarBookingDto[];
  readonly leaves: readonly LeaveBlock[];
  readonly branchId: string | null;
  readonly branchName: (id: string) => string;
  readonly leaveLabel: (typeId: string) => string | null;
}): ColumnEntry[] {
  const { date, axis, branchId } = input;
  const entries: ColumnEntry[] = [];
  for (const item of input.items.filter(
    (candidate) => candidate.booked_employee_id === input.employeeId,
  )) {
    const span = clipToAxis(blockSpan(item, date), axis);
    if (span === null) continue;
    if (!item.redacted && (branchId === null || item.branch_id === branchId)) {
      entries.push({
        ...span,
        key: item.id,
        kind: 'booking',
        item,
        ...(branchId === null ? { branchName: input.branchName(item.branch_id) } : {}),
      });
    } else {
      entries.push({
        ...span,
        key: `${item.branch_id}-${item.block_starts_at}`,
        kind: 'away',
        item,
        branchName: input.branchName(item.branch_id),
      });
    }
  }
  for (const leave of input.leaves.filter(
    (candidate) => candidate.employee_id === input.employeeId,
  )) {
    const start = minuteOf(leave.start_at, date);
    const end = minuteOf(leave.end_at, date);
    // A block belongs to the date it starts on (one block per covered date); a stray one is ignored.
    if (start >= MINUTES_PER_DAY || end <= 0) continue;
    const span = clipToAxis({ start, end }, axis);
    if (span === null) continue;
    entries.push({
      ...span,
      key: leave.leave_id,
      kind: 'leave',
      label: input.leaveLabel(leave.leave_type_id),
      pending: leave.status === LEAVE_PENDING,
    });
  }
  return entries;
}
