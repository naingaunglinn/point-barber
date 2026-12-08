import { AttendanceExceptionType, ClockOutSource, LeaveStatus } from '@point/shared';

import { leaveInterval } from '../leave/leave-interval.rule.js';
import type { ActiveShift } from '../repositories/shifts.repository.js';
import { blockOfShift, blocksOf, earlyLeaveMinutes, lateMinutes } from './work-blocks.js';

// `ExpectedExceptions` — the exceptions that hold for one employee on one Myanmar date (add-attendance-records
// design D1 / D5 · P5-RULE-14 · owner C8 / C9 · AR7 ★), computed from what the caller read and nothing else: pure, so
// `redetect` (the writes, the leave and shift writers) and the job (`detectAbsences`, `flagIncomplete`) share one rule.
//   LATE / EARLY_LEAVE  per non-voided record, on the shift the record stored, when the minutes pass the grace
//   ABSENT              per ended shift without an overlapping record, covering leave or branch closure
//   INCOMPLETE          per record of an earlier date that is open or was closed by the automatic rule
// A shift whose time a PENDING / APPROVED leave covers is reported in `covered` (so `redetect` can resolve an OPEN
// ABSENT to LEAVE for an APPROVED leave); a closure or a record leaves it out of both lists.

/** The members of a stored record the rule reads. */
export interface ExpectedRecord {
  readonly id: string;
  readonly branch_id: string;
  readonly clock_in_at: Date;
  readonly clock_out_at: Date | null;
  readonly clock_out_source: number | null;
  /** The shift the record stored when it was written (a clock-in, a manual entry or a correction matched it). */
  readonly schedule_shift_id: string | null;
}

/** A PENDING or APPROVED leave of the employee (a rejected or cancelled one is never passed). */
export interface ExpectedLeave {
  readonly id: string;
  readonly status: number;
  readonly start_date: string;
  readonly end_date: string;
  readonly day_portion: number;
}

export interface ExpectedInput {
  /** The Myanmar date examined, `YYYY-MM-DD`. */
  readonly date: string;
  /** The non-voided records whose `business_date` is `date`. */
  readonly records: readonly ExpectedRecord[];
  /** The non-archived shifts of the employee dated `date` and the next date (a block may end after midnight). */
  readonly shifts: readonly ActiveShift[];
  readonly leaves: readonly ExpectedLeave[];
  /** The branches closed on `date` (`BranchClosures.onDates`). */
  readonly closed_branch_ids: ReadonlySet<string>;
  /** `payroll.late_grace_minutes` — minutes equal to it are within it (owner C8). */
  readonly grace: number;
  /** `leave.half_day_cutoff_time`, `HH:mm`. */
  readonly cutoff: string;
  /** Today's Myanmar date. */
  readonly today: string;
  readonly now: Date;
}

/** An exception that holds. LATE / EARLY_LEAVE carry their record and minutes, ABSENT its shift, INCOMPLETE its record. */
export interface ExpectedException {
  readonly exception_type: number;
  readonly branch_id: string;
  readonly schedule_shift_id: string | null;
  readonly attendance_record_id: string | null;
  readonly minutes: number | null;
}

/** A shift that ended unattended but is covered by a leave (AR7): the leave that covers it, APPROVED first. */
export interface LeaveCover {
  readonly schedule_shift_id: string;
  readonly leave_id: string;
  readonly leave_status: number;
}

export interface Expected {
  readonly exceptions: readonly ExpectedException[];
  readonly covered: readonly LeaveCover[];
}

const OPEN_END = Number.POSITIVE_INFINITY;

/** The record's time as a half-open interval; an open record runs on without end (DB `attendance_records_no_overlap`). */
function intervalOf(record: ExpectedRecord): { start: number; end: number } {
  const start = record.clock_in_at.getTime();
  return {
    start,
    end:
      record.clock_out_at === null ? OPEN_END : Math.max(record.clock_out_at.getTime(), start + 1),
  };
}

/** `[start, end)` of the record meets `[start, end)` of the shift. */
function overlapsShift(record: ExpectedRecord, shift: ActiveShift): boolean {
  const span = intervalOf(record);
  return span.start < shift.ends_at.getTime() && span.end > shift.starts_at.getTime();
}

/** The exceptions that hold on `input.date` and the shifts a leave covers. */
export function expectedExceptions(input: ExpectedInput): Expected {
  const exceptions: ExpectedException[] = [];
  const covered: LeaveCover[] = [];
  const blocks = blocksOf(input.shifts);

  for (const record of input.records) {
    const block =
      record.schedule_shift_id === null ? null : blockOfShift(blocks, record.schedule_shift_id);
    const shift = block?.shifts.find((candidate) => candidate.id === record.schedule_shift_id);
    if (block !== null && shift !== undefined) {
      const late = lateMinutes(shift, record.clock_in_at);
      if (late > input.grace) {
        exceptions.push({
          exception_type: AttendanceExceptionType.LATE,
          branch_id: record.branch_id,
          schedule_shift_id: shift.id,
          attendance_record_id: record.id,
          minutes: late,
        });
      }
      const early =
        record.clock_out_at === null ? null : earlyLeaveMinutes(block, record.clock_out_at);
      if (early !== null && early.minutes > input.grace) {
        exceptions.push({
          exception_type: AttendanceExceptionType.EARLY_LEAVE,
          branch_id: record.branch_id,
          schedule_shift_id: early.shift.id,
          attendance_record_id: record.id,
          minutes: early.minutes,
        });
      }
    }
    const closedByRule = record.clock_out_source === ClockOutSource.AUTO_SHIFT_END;
    if (input.date < input.today && (record.clock_out_at === null || closedByRule)) {
      exceptions.push({
        exception_type: AttendanceExceptionType.INCOMPLETE,
        branch_id: record.branch_id,
        schedule_shift_id: null,
        attendance_record_id: record.id,
        minutes: null,
      });
    }
  }

  for (const shift of input.shifts) {
    if (shift.shift_date !== input.date || shift.ends_at.getTime() > input.now.getTime()) continue;
    if (input.closed_branch_ids.has(shift.branch_id)) continue;
    const attended = input.records.some(
      (record) => record.branch_id === shift.branch_id && overlapsShift(record, shift),
    );
    if (attended) continue;
    const cover = coveringLeave(input, shift);
    if (cover !== null) {
      covered.push({
        schedule_shift_id: shift.id,
        leave_id: cover.id,
        leave_status: cover.status,
      });
      continue;
    }
    exceptions.push({
      exception_type: AttendanceExceptionType.ABSENT,
      branch_id: shift.branch_id,
      schedule_shift_id: shift.id,
      attendance_record_id: null,
      minutes: null,
    });
  }
  return { exceptions, covered };
}

/** A leave whose covered time of the date overlaps the shift (AR7); an APPROVED one wins over a PENDING one. */
function coveringLeave(input: ExpectedInput, shift: ActiveShift): ExpectedLeave | null {
  const hits = input.leaves.filter((leave) => {
    const interval = leaveInterval(leave, input.date, input.cutoff);
    return (
      interval !== null &&
      interval.start < shift.ends_at.getTime() &&
      interval.end > shift.starts_at.getTime()
    );
  });
  return hits.find((leave) => leave.status === LeaveStatus.APPROVED) ?? hits[0] ?? null;
}
