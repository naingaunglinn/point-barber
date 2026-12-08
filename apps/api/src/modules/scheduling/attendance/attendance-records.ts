import { Injectable } from '@nestjs/common';
import {
  type AttendanceRecord,
  AttendanceExceptionType,
  ErrorCode,
  type CorrectionBody,
  type ManualAttendanceBody,
  type ManualClockOutBody,
  type VoidBody,
  toMmtIso,
} from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import { type Tx, TransactionRunner } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { RequestContext } from '../../../common/http/request-context.js';
import { uuidV7 } from '../../../common/http/uuid-v7.js';
import { Assignments } from '../../people/index.js';
import { Audit } from '../../platform/index.js';
import { AttendanceExceptionsRepository } from '../repositories/attendance-exceptions.repository.js';
import {
  type AttendanceRecordRow,
  AttendanceRepository,
} from '../repositories/attendance.repository.js';
import { AttendanceDetector } from './attendance-detector.js';
import { AttendanceGuardrails } from './attendance-guardrails.js';
import { AttendanceLock } from './attendance-lock.js';
import { type AttendanceWarning, AttendanceRecordView } from './attendance-record-view.js';
import { callerUserId } from './caller.js';
import { RecordMatching } from './record-matching.js';
import { SCHEDULE_CHANGED_REASON } from './resolution-reasons.js';

// The managers' four writes of an attendance record (P5.ATR.03 – 06 · P5-RULE-15 · add-attendance-records design D2 –
// D4). One transaction each, in the one order of design D2 / reading 1: the record → not one's own → its state →
// the assignment and the times (422) → the payroll freeze (423) → the attendance key → the row `FOR UPDATE` → the
// overlap and open checks (409) → the write → re-detection → the audit row. Unchanged repeats answer 200 through
// `Audit.skip()`. The announcements (notifications and events) come with part A6.

export const ATTENDANCE_MANUAL_CREATE = 'attendance.manual_create';
export const ATTENDANCE_MANUAL_CLOCK_OUT = 'attendance.manual_clock_out';
export const ATTENDANCE_CORRECT = 'attendance.correct';
export const ATTENDANCE_VOID = 'attendance.void';

const ENTITY = 'attendance_records';

@Injectable()
export class AttendanceRecords {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly clock: Clock,
    private readonly records: AttendanceRepository,
    private readonly exceptions: AttendanceExceptionsRepository,
    private readonly assignments: Assignments,
    private readonly guardrails: AttendanceGuardrails,
    private readonly lock: AttendanceLock,
    private readonly matching: RecordMatching,
    private readonly detector: AttendanceDetector,
    private readonly view: AttendanceRecordView,
    private readonly audit: Audit,
  ) {}

  /** P5.ATR.03 — 201 with the new MANUAL record and its `warnings[]`. */
  createManual(body: ManualAttendanceBody): Promise<AttendanceRecord> {
    const actor = callerUserId();
    return this.runner.run(async (tx) => {
      const now = this.clock.now();
      this.guardrails.assertNotSelf(body.employee_id);
      const clockIn = new Date(body.clock_in_at);
      const clockOut =
        body.clock_out_at === undefined || body.clock_out_at === null
          ? null
          : new Date(body.clock_out_at);
      assertTimes(now, clockIn, clockOut);
      const times = await this.matching.match(tx, {
        employee_id: body.employee_id,
        branch_id: body.branch_id,
        clock_in_at: clockIn,
        clock_out_at: clockOut,
      });
      const assigned = await this.assignments.isAssigned(tx, {
        employee_id: body.employee_id,
        branch_id: body.branch_id,
        date: times.business_date,
      });
      if (!assigned) throw new ProblemException(ErrorCode.NOT_ASSIGNED_TO_BRANCH, 422);

      await this.guardrails.freeze(tx, body.employee_id, [times.business_date]);
      await this.lock.acquire(tx, body.employee_id);
      await this.assertRoom(tx, body.employee_id, clockIn, clockOut, null);

      const row = await this.records.insertManual(tx, {
        id: uuidV7(now.getTime()),
        employee_id: body.employee_id,
        branch_id: body.branch_id,
        business_date: times.business_date,
        clock_in_at: clockIn,
        clock_out_at: clockOut,
        manual_reason: body.manual_reason,
        manual_note: body.manual_note ?? null,
        entered_by_user_id: actor,
        schedule_shift_id: times.schedule_shift_id,
        late_minutes: times.late_minutes,
        early_leave_minutes: times.early_leave_minutes,
      });
      const report = await this.detector.redetect(tx, {
        employee_id: row.employee_id,
        dates: [row.business_date],
        actor_user_id: actor,
      });
      const warnings = await this.warningsOf(tx, row.id);
      if (report.absent_voided > 0) warnings.unshift({ code: 'absent_voided' });
      await this.audit.emit({
        action: ATTENDANCE_MANUAL_CREATE,
        entity_type: ENTITY,
        entity_id: row.id,
        branch_id: row.branch_id,
        reason: body.manual_note ?? null,
        after: {
          id: row.id,
          employee_id: row.employee_id,
          branch_id: row.branch_id,
          business_date: row.business_date,
          clock_in_at: toMmtIso(clockIn),
          clock_out_at: clockOut === null ? null : toMmtIso(clockOut),
          manual_reason: row.manual_reason,
          schedule_shift_id: row.schedule_shift_id,
          late_minutes: row.late_minutes,
        },
      });
      return this.present(tx, row, warnings);
    });
  }

  /** P5.ATR.04 — closes an open record by hand: source 2, `corrected_*` with the reason, early leave measured. */
  manualClockOut(id: string, body: ManualClockOutBody): Promise<AttendanceRecord> {
    const actor = callerUserId();
    return this.runner.run(async (tx) => {
      const now = this.clock.now();
      const first = await this.load(tx, id);
      this.guardrails.assertNotSelf(first.employee_id);
      assertOpen(first);
      const clockOut = new Date(body.clock_out_at);
      assertTimes(now, first.clock_in_at, clockOut);

      await this.guardrails.freeze(tx, first.employee_id, [first.business_date]);
      await this.lock.acquire(tx, first.employee_id);
      const row = await this.relock(tx, id);
      assertOpen(row);
      const closed = await this.records.closeManual(tx, id, {
        clock_out_at: clockOut,
        early_leave_minutes: await this.matching.earlyOf(tx, row, clockOut),
        by_user_id: actor,
        reason: body.reason,
        at: now,
      });
      await this.detector.redetect(tx, {
        employee_id: closed.employee_id,
        dates: [closed.business_date],
        actor_user_id: actor,
      });
      await this.audit.emit({
        action: ATTENDANCE_MANUAL_CLOCK_OUT,
        entity_type: ENTITY,
        entity_id: id,
        branch_id: closed.branch_id,
        reason: body.reason,
        before: { clock_out_at: null },
        after: { clock_out_at: toMmtIso(clockOut), clock_out_source: closed.clock_out_source },
      });
      const warnings = (await this.warningsOf(tx, id)).filter(
        (item) => item.code === 'early_leave',
      );
      return this.present(tx, closed, warnings);
    });
  }

  /** P5.ATR.05 — changes the times of a record, never closes an open one (owner AR-S2 = A); an unchanged repeat is 200. */
  correct(id: string, body: CorrectionBody): Promise<AttendanceRecord> {
    const actor = callerUserId();
    return this.runner.run(async (tx) => {
      const now = this.clock.now();
      const first = await this.load(tx, id);
      this.guardrails.assertNotSelf(first.employee_id);
      assertNotVoided(first);
      if (body.clock_out_at !== undefined && first.clock_out_at === null) {
        throw new ProblemException(ErrorCode.INVALID_TRANSITION, 409);
      }
      assertFresh(first, body.expected_updated_at);
      const clockIn =
        body.clock_in_at === undefined ? first.clock_in_at : new Date(body.clock_in_at);
      const clockOut =
        body.clock_out_at === undefined ? first.clock_out_at : new Date(body.clock_out_at);
      assertTimes(now, clockIn, clockOut);
      const moved = await this.matching.match(tx, {
        employee_id: first.employee_id,
        branch_id: first.branch_id,
        clock_in_at: clockIn,
        clock_out_at: clockOut,
        except_record_id: id,
      });

      await this.guardrails.freeze(tx, first.employee_id, [
        first.business_date,
        moved.business_date,
      ]);
      await this.lock.acquire(tx, first.employee_id);
      const row = await this.relock(tx, id);
      assertNotVoided(row);
      assertFresh(row, body.expected_updated_at);
      const unchanged =
        clockIn.getTime() === row.clock_in_at.getTime() &&
        clockOut?.getTime() === row.clock_out_at?.getTime();
      if (unchanged) {
        this.audit.skip();
        return this.present(tx, row, []);
      }
      if (
        await this.records.overlaps(tx, {
          employee_id: row.employee_id,
          clock_in_at: clockIn,
          clock_out_at: clockOut,
          except_id: id,
        })
      ) {
        throw new ProblemException(ErrorCode.ATTENDANCE_OVERLAP, 409);
      }
      const updated = await this.records.correct(tx, id, {
        ...moved,
        clock_in_at: clockIn,
        clock_out_at: clockOut,
        by_user_id: actor,
        reason: body.correction_reason,
        at: now,
      });
      await this.detector.redetect(tx, {
        employee_id: updated.employee_id,
        dates: [row.business_date, updated.business_date],
        actor_user_id: actor,
      });
      await this.audit.emit({
        action: ATTENDANCE_CORRECT,
        entity_type: ENTITY,
        entity_id: id,
        branch_id: updated.branch_id,
        reason: body.correction_reason,
        before: timesOf(row),
        after: timesOf(updated),
      });
      return this.present(tx, updated, await this.warningsOf(tx, id));
    });
  }

  /** P5.ATR.06 — voids a record (the row stays); its exceptions become VOID and ABSENT is re-detected (AR4 ★). */
  voidRecord(id: string, body: VoidBody): Promise<AttendanceRecord> {
    const actor = callerUserId();
    return this.runner.run(async (tx) => {
      const now = this.clock.now();
      const first = await this.load(tx, id);
      this.guardrails.assertNotSelf(first.employee_id);
      if (first.voided_at !== null) {
        this.audit.skip();
        return this.present(tx, first, []);
      }
      await this.guardrails.freeze(tx, first.employee_id, [first.business_date]);
      await this.lock.acquire(tx, first.employee_id);
      const row = await this.relock(tx, id);
      if (row.voided_at !== null) {
        this.audit.skip();
        return this.present(tx, row, []);
      }
      const voided = await this.records.voidRecord(tx, id, {
        by_user_id: actor,
        reason: body.void_reason,
        at: now,
      });
      await this.exceptions.voidOfRecord(tx, id, {
        actor_user_id: actor,
        reason: SCHEDULE_CHANGED_REASON,
        at: now,
      });
      await this.detector.redetect(tx, {
        employee_id: voided.employee_id,
        dates: [voided.business_date],
        actor_user_id: actor,
      });
      await this.audit.emit({
        action: ATTENDANCE_VOID,
        entity_type: ENTITY,
        entity_id: id,
        branch_id: voided.branch_id,
        reason: body.void_reason,
        after: { voided_at: toMmtIso(now) },
      });
      return this.present(tx, voided, []);
    });
  }

  private async load(tx: Tx, id: string): Promise<AttendanceRecordRow> {
    const row = await this.records.byId(tx, id);
    if (row === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    return row;
  }

  private async relock(tx: Tx, id: string): Promise<AttendanceRecordRow> {
    const row = await this.records.lockById(tx, id);
    if (row === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    return row;
  }

  /** 409 `already_clocked_in` for an open entry beside another open record, else 409 `attendance_overlap` (reading 1). */
  private async assertRoom(
    tx: Tx,
    employeeId: string,
    clockIn: Date,
    clockOut: Date | null,
    exceptId: string | null,
  ): Promise<void> {
    if (clockOut === null) {
      const open = await this.records.otherOpenId(tx, employeeId, exceptId);
      if (open !== null) {
        throw new ProblemException(ErrorCode.ALREADY_CLOCKED_IN, 409, {
          context: { record_id: open },
        });
      }
    }
    if (
      await this.records.overlaps(tx, {
        employee_id: employeeId,
        clock_in_at: clockIn,
        clock_out_at: clockOut,
        except_id: exceptId,
      })
    ) {
      throw new ProblemException(ErrorCode.ATTENDANCE_OVERLAP, 409);
    }
  }

  /** `late` and `early_leave` warnings for the exceptions the record now carries (as the own clock reports them). */
  private async warningsOf(tx: Tx, recordId: string): Promise<AttendanceWarning[]> {
    const briefs = await this.exceptions.briefsOf(tx, [recordId]);
    return briefs.flatMap((brief) => {
      if (brief.status === 0 || brief.minutes === null) return [];
      if (brief.exception_type === AttendanceExceptionType.LATE) {
        return [{ code: 'late', params: { minutes: brief.minutes } }];
      }
      return brief.exception_type === AttendanceExceptionType.EARLY_LEAVE
        ? [{ code: 'early_leave', params: { minutes: brief.minutes } }]
        : [];
    });
  }

  /**
   * The record as answered to the caller: the four raw coordinates only for a caller who holds `attendance.update`
   * for its branch (P5-RULE-13 — `attendance.create` alone, as the manual clock-out needs, does not show them).
   */
  private present(
    tx: Tx,
    row: AttendanceRecordRow,
    warnings: readonly AttendanceWarning[],
  ): Promise<AttendanceRecord> {
    const sees =
      RequestContext.current()?.grants?.covers('attendance.update', row.branch_id) === true;
    return this.view.one(
      tx,
      sees
        ? row
        : {
            ...row,
            clock_in_latitude: null,
            clock_in_longitude: null,
            clock_out_latitude: null,
            clock_out_longitude: null,
          },
      warnings,
    );
  }
}

/** 422 `clock_time_invalid`: both times at most now, out on or after in (reading 2). */
function assertTimes(now: Date, clockIn: Date, clockOut: Date | null): void {
  if (
    clockIn.getTime() > now.getTime() ||
    (clockOut !== null &&
      (clockOut.getTime() > now.getTime() || clockOut.getTime() < clockIn.getTime()))
  ) {
    throw new ProblemException(ErrorCode.CLOCK_TIME_INVALID, 422);
  }
}

function assertNotVoided(row: AttendanceRecordRow): void {
  if (row.voided_at !== null) throw new ProblemException(ErrorCode.RECORD_VOIDED, 422);
}

/** A voided record is 422, a closed one 409 `not_clocked_in` (the manual clock-out takes an open record only). */
function assertOpen(row: AttendanceRecordRow): void {
  assertNotVoided(row);
  if (row.clock_out_at !== null) throw new ProblemException(ErrorCode.NOT_CLOCKED_IN, 409);
}

/** 409 `conflict` when the record changed since the client read it (compared to the millisecond). */
function assertFresh(row: AttendanceRecordRow, expectedUpdatedAt: string): void {
  if (new Date(expectedUpdatedAt).getTime() !== row.updated_at.getTime()) {
    throw new ProblemException(ErrorCode.CONFLICT, 409);
  }
}

/** The times the audit row's before / after hold — never a coordinate. */
function timesOf(row: AttendanceRecordRow): Record<string, unknown> {
  return {
    business_date: row.business_date,
    clock_in_at: toMmtIso(row.clock_in_at),
    clock_out_at: row.clock_out_at === null ? null : toMmtIso(row.clock_out_at),
    late_minutes: row.late_minutes,
    early_leave_minutes: row.early_leave_minutes,
  };
}
