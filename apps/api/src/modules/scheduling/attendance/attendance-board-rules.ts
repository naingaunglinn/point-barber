import {
  AttendanceExceptionStatus,
  AttendanceExceptionType,
  AttendanceMethod,
  type AttendanceSummaryItem,
  type TodayAttendanceItem,
} from '@point/shared';

import type { WorkBlock } from './work-blocks.js';

// The rules of the two board reads (add-attendance-records design D8 · AR2 ★ "who is in" · AR3 ★ the month's counts ·
// P5-RULE-07), pure: the caller reads the rows and hands them in. No clock, no database.

const MINUTE_MS = 60_000;

/** A record as the month's counts need it (non-voided only). */
export interface CountedRecord {
  readonly business_date: string;
  readonly method: number;
  readonly clock_in_at: Date;
  readonly clock_out_at: Date | null;
  readonly schedule_shift_id: string | null;
}

/** An exception as the month's counts need it. */
export interface CountedException {
  readonly business_date: string;
  readonly exception_type: number;
  readonly status: number;
  readonly minutes: number | null;
}

export interface MonthOfEmployee {
  /** The `YYYY-MM-DD` date of each non-archived shift. */
  readonly shift_dates: readonly string[];
  readonly records: readonly CountedRecord[];
  readonly exceptions: readonly CountedException[];
}

type Counts = Omit<AttendanceSummaryItem, 'employee'>;

const COUNTS_AS_HELD: ReadonlySet<number> = new Set([
  AttendanceExceptionStatus.OPEN,
  AttendanceExceptionStatus.CONFIRMED,
]);

/** AR3 ★: the counts of one employee over the dates already given (the caller cut the month at today). */
export function monthCounts(month: MonthOfEmployee): Counts {
  const held = month.exceptions.filter((item) => COUNTS_AS_HELD.has(item.status));
  const late = held.filter((item) => item.exception_type === AttendanceExceptionType.LATE);
  const attendedDates = new Set(
    month.records
      .filter((item) => item.schedule_shift_id !== null)
      .map((item) => item.business_date),
  );
  const absentDates = new Set(
    held
      .filter((item) => item.exception_type === AttendanceExceptionType.ABSENT)
      .map((item) => item.business_date),
  );
  const byStatus = (status: number): number =>
    month.exceptions.filter((item) => item.status === status).length;
  return {
    scheduled_days: new Set(month.shift_dates).size,
    present_days: new Set(month.records.map((item) => item.business_date)).size,
    worked_minutes: month.records.reduce(
      (sum, item) =>
        item.clock_out_at === null
          ? sum
          : sum +
            Math.max(
              0,
              Math.floor((item.clock_out_at.getTime() - item.clock_in_at.getTime()) / MINUTE_MS),
            ),
      0,
    ),
    late_count: late.length,
    late_minutes: late.reduce((sum, item) => sum + (item.minutes ?? 0), 0),
    early_leave_count: held.filter(
      (item) => item.exception_type === AttendanceExceptionType.EARLY_LEAVE,
    ).length,
    // P5-RULE-07: a date with an absence counts 1, or 0.5 when the employee attended another shift that date.
    absent_days: [...absentDates].reduce(
      (sum, date) => sum + (attendedDates.has(date) ? 0.5 : 1),
      0,
    ),
    incomplete_count: month.exceptions.filter(
      (item) =>
        item.exception_type === AttendanceExceptionType.INCOMPLETE &&
        item.status !== AttendanceExceptionStatus.VOID,
    ).length,
    manual_count: month.records.filter((item) => item.method === AttendanceMethod.MANUAL).length,
    exceptions_by_status: {
      open: byStatus(AttendanceExceptionStatus.OPEN),
      excused: byStatus(AttendanceExceptionStatus.EXCUSED),
      confirmed: byStatus(AttendanceExceptionStatus.CONFIRMED),
      leave: byStatus(AttendanceExceptionStatus.LEAVE),
      void: byStatus(AttendanceExceptionStatus.VOID),
    },
  };
}

/** What the "who is in" state of one employee is decided from. */
export interface TodayOfEmployee {
  readonly now: Date;
  /** `payroll.late_grace_minutes`. */
  readonly grace: number;
  /** Today's work blocks at the branch, by start. */
  readonly blocks: readonly Pick<WorkBlock, 'starts_at' | 'ends_at'>[];
  /** Today's non-voided records at the branch: `clock_out_at` null = open. */
  readonly records: readonly { readonly clock_out_at: Date | null }[];
  /** A PENDING or APPROVED leave covers the first block (`coveredTime` / `leaveInterval` of today). */
  readonly leave_covers_first_block: boolean;
  /** An OPEN ABSENT exception of today at the branch exists. */
  readonly has_absent: boolean;
}

/** AR2 ★: the first state that holds, in the order of the spec. */
export function todayState(input: TodayOfEmployee): TodayAttendanceItem['state'] {
  const hasRecord = input.records.length > 0;
  const hasOpen = input.records.some((item) => item.clock_out_at === null);
  const first = input.blocks[0];
  if (!hasRecord && input.leave_covers_first_block) return 'on_leave';
  if (hasOpen) return first === undefined ? 'unscheduled_in' : 'clocked_in';
  if (hasRecord) return 'clocked_out';
  if (input.has_absent) return 'absent';
  if (
    first !== undefined &&
    input.now.getTime() - first.starts_at.getTime() > input.grace * MINUTE_MS
  ) {
    return 'late';
  }
  return 'not_yet';
}
