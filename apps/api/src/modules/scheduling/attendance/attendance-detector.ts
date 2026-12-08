import { Injectable } from '@nestjs/common';
import { AttendanceExceptionType } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { PayrollLock } from '../../payroll/index.js';
import { SettingsReader } from '../../platform/index.js';
import type { ActiveShift } from '../repositories/shifts.repository.js';
import { AttendanceExceptions } from './attendance-exceptions.js';
import { type RedetectReport, Redetection } from './redetection.js';

// The re-detection seam (add-schedule-roster design D1 · cross-change alignment 05/Nov/2026 · API Part 2
// P2-RULE-07 / 09): a shift write or a leave write that touches today or a past date asks attendance to
// detect ABSENT / LATE / EARLY_LEAVE again for the employee on those dates, inside the same transaction.
// `add-attendance-records` (#48) gives `redetect` its body (`Redetection`, design D5). The shift writes
// (P2.SHF.03 / 04 / 05 / 08) and `add-leave-requests` (#32) call it.
//
// add-attendance-clock (design D1 / D7 · P5-RULE-14) adds what the own clock writes: LATE at a clock-in,
// EARLY_LEAVE at a clock-out, INCOMPLETE at the automatic close of a stale record. Each is one row through
// `AttendanceExceptions.create`, and only when the minutes pass `payroll.late_grace_minutes` (owner C8 —
// the grace is a threshold; the raw minutes stay on the record).

export interface RedetectInput {
  readonly employee_id: string;
  /** Myanmar business dates, each today or earlier. */
  readonly dates: readonly string[];
  /** The user whose request caused it — never null: a VOID or a LEAVE link names who did it (design D5). */
  readonly actor_user_id: string;
}

/** The members of a record the detectors read. */
export interface DetectedRecord {
  readonly id: string;
  readonly employee_id: string;
  readonly branch_id: string;
  /** The Myanmar date of the clock-in, `YYYY-MM-DD`. */
  readonly business_date: string;
}

/** What a detector wrote: the exception's id and its minutes, or null when nothing was owed. */
export interface DetectedException {
  readonly id: string;
  readonly minutes: number | null;
}

@Injectable()
export class AttendanceDetector {
  constructor(
    private readonly exceptions: AttendanceExceptions,
    private readonly settings: SettingsReader,
    private readonly payrollLock: PayrollLock,
    private readonly redetection: Redetection,
  ) {}

  /** Detects the employee's exceptions again for each date that is today or earlier (P5-RULE-14 · design D5). */
  redetect(tx: Tx, input: RedetectInput): Promise<RedetectReport> {
    return this.redetection.run(tx, input);
  }

  /** The job's ABSENT for the employee's ended shifts of `dates` — creates only, never voids (design D6). */
  detectAbsences(
    tx: Tx,
    input: { readonly employee_id: string; readonly dates: readonly string[] },
  ): Promise<number> {
    return this.redetection.createAbsent(tx, input);
  }

  /** LATE on the attended shift when `minutes` pass the grace (owner C8 · AC3 ★). */
  atClockIn(
    tx: Tx,
    record: DetectedRecord,
    shift: ActiveShift | null,
    minutes: number,
  ): Promise<DetectedException | null> {
    return this.beyondGrace(tx, record, AttendanceExceptionType.LATE, shift, minutes);
  }

  /** EARLY_LEAVE on the last attended shift when `minutes` pass the grace (owner C10 · AC3 ★). */
  atClockOut(
    tx: Tx,
    record: DetectedRecord,
    shift: ActiveShift | null,
    minutes: number,
  ): Promise<DetectedException | null> {
    return this.beyondGrace(tx, record, AttendanceExceptionType.EARLY_LEAVE, shift, minutes);
  }

  /**
   * INCOMPLETE for a record closed by a later clock-in (design D4): none inside a finalized payroll period
   * (P5-RULE-13 — the one write allowed there creates no exception) and not twice for one record.
   */
  async atStaleClose(tx: Tx, record: DetectedRecord): Promise<DetectedException | null> {
    if ((await this.payrollLock.finalizedRunFor(tx, record.business_date)) !== null) return null;
    if (await this.exceptions.hasLiveIncomplete(tx, record.id)) return null;
    const row = await this.exceptions.create(tx, {
      employee_id: record.employee_id,
      branch_id: record.branch_id,
      business_date: record.business_date,
      exception_type: AttendanceExceptionType.INCOMPLETE,
      schedule_shift_id: null,
      attendance_record_id: record.id,
      minutes: null,
    });
    return { id: row.id, minutes: null };
  }

  private async beyondGrace(
    tx: Tx,
    record: DetectedRecord,
    type: AttendanceExceptionType,
    shift: ActiveShift | null,
    minutes: number,
  ): Promise<DetectedException | null> {
    if (shift === null) return null;
    const grace = (await this.settings.effective(['payroll.late_grace_minutes']))[
      'payroll.late_grace_minutes'
    ];
    if (minutes <= grace) return null;
    const row = await this.exceptions.create(tx, {
      employee_id: record.employee_id,
      branch_id: record.branch_id,
      business_date: record.business_date,
      exception_type: type,
      schedule_shift_id: shift.id,
      attendance_record_id: record.id,
      minutes,
    });
    return { id: row.id, minutes };
  }
}
