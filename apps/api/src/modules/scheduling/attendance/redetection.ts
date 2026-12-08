import { Injectable } from '@nestjs/common';
import {
  AttendanceExceptionStatus,
  AttendanceExceptionType,
  LeaveStatus,
  plusDays,
  todayMmt,
} from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { PayrollLock } from '../../payroll/index.js';
import { BranchClosures, SettingsReader } from '../../platform/index.js';
import {
  type LiveExceptionRow,
  AttendanceExceptionsRepository,
} from '../repositories/attendance-exceptions.repository.js';
import { AttendanceRepository } from '../repositories/attendance.repository.js';
import { LeavesRepository } from '../repositories/leaves.repository.js';
import { ShiftsRepository } from '../repositories/shifts.repository.js';
import { AttendanceExceptions } from './attendance-exceptions.js';
import { AttendanceLock } from './attendance-lock.js';
import {
  type Expected,
  type ExpectedException,
  expectedExceptions,
} from './expected-exceptions.js';
import { SCHEDULE_CHANGED_REASON } from './resolution-reasons.js';

// Re-detection (P5-RULE-14 · add-attendance-records design D5 · AR5 ★ · AR7 ★): for each date of the caller's list
// that is today or earlier and outside a finalized payroll period, the exceptions that hold (`expectedExceptions`)
// are set against the employee's non-void exceptions of that date:
//   OPEN, no longer holds        → VOID (the actor) — an OPEN ABSENT an APPROVED leave covers → LEAVE with that leave
//   OPEN, minutes differ         → minutes refreshed
//   resolved, no longer holds or minutes differ → `updated_at` only (the board's "changed after resolution")
//   LEAVE, its leave REJECTED / CANCELLED → OPEN again, then judged as an OPEN row
//   holds and none exists        → created through `AttendanceExceptions.create`
// It runs in the caller's transaction, under the employee's attendance lock (re-entrant for a writer that holds it).

export interface RedetectionInput {
  readonly employee_id: string;
  readonly dates: readonly string[];
  readonly actor_user_id: string;
}

/** What a pass changed that a writer reports back (P5.ATR.03 `warnings[]`). */
export interface RedetectReport {
  /** OPEN ABSENT exceptions the pass made VOID — a record now covers their shift. */
  readonly absent_voided: number;
}

/** What is read for one date, once: the records, shifts, leaves, closures and the settings (design D5). */
interface DateContext {
  readonly date: string;
  readonly now: Date;
  readonly grace: number;
  readonly cutoff: string;
}

/** A leave still stands while it is PENDING or APPROVED; REJECTED and CANCELLED free what it covered. */
const STANDING: ReadonlySet<number> = new Set([LeaveStatus.PENDING, LeaveStatus.APPROVED]);

const keyOf = (item: {
  readonly exception_type: number;
  readonly schedule_shift_id: string | null;
  readonly attendance_record_id: string | null;
}): string =>
  item.exception_type === AttendanceExceptionType.INCOMPLETE
    ? `4:${item.attendance_record_id ?? ''}`
    : `${item.exception_type}:${item.schedule_shift_id ?? ''}`;

@Injectable()
export class Redetection {
  constructor(
    private readonly clock: Clock,
    private readonly settings: SettingsReader,
    private readonly payrollLock: PayrollLock,
    private readonly lock: AttendanceLock,
    private readonly records: AttendanceRepository,
    private readonly shifts: ShiftsRepository,
    private readonly leaves: LeavesRepository,
    private readonly closures: BranchClosures,
    private readonly existing: AttendanceExceptionsRepository,
    private readonly exceptions: AttendanceExceptions,
  ) {}

  async run(tx: Tx, input: RedetectionInput): Promise<RedetectReport> {
    const now = this.clock.now();
    const today = todayMmt(now);
    const dates = [...new Set(input.dates)].filter((date) => date <= today).sort();
    let absentVoided = 0;
    if (dates.length === 0) return { absent_voided: absentVoided };
    await this.lock.acquire(tx, input.employee_id);
    const values = await this.settings.effective([
      'payroll.late_grace_minutes',
      'leave.half_day_cutoff_time',
    ]);
    for (const date of dates) {
      if ((await this.payrollLock.finalizedRunFor(tx, date)) !== null) continue;
      absentVoided += await this.reconcile(tx, input, {
        date,
        now,
        grace: values['payroll.late_grace_minutes'],
        cutoff: values['leave.half_day_cutoff_time'],
      });
    }
    return { absent_voided: absentVoided };
  }

  /**
   * The job's write (design D6 · P5-RULE-14): one OPEN ABSENT for each ended shift of `dates` that still holds
   * and has no non-void exception and no ABSENT a person VOIDed (owner AR11 = A); it never voids, links or
   * changes one. Dates after today and inside a
   * finalized payroll period are skipped. Returns the number written.
   */
  async createAbsent(
    tx: Tx,
    input: { readonly employee_id: string; readonly dates: readonly string[] },
  ): Promise<number> {
    const now = this.clock.now();
    const today = todayMmt(now);
    const dates = [...new Set(input.dates)].filter((date) => date <= today).sort();
    if (dates.length === 0) return 0;
    await this.lock.acquire(tx, input.employee_id);
    const values = await this.settings.effective([
      'payroll.late_grace_minutes',
      'leave.half_day_cutoff_time',
    ]);
    let written = 0;
    for (const date of dates) {
      if ((await this.payrollLock.finalizedRunFor(tx, date)) !== null) continue;
      const ctx: DateContext = {
        date,
        now,
        grace: values['payroll.late_grace_minutes'],
        cutoff: values['leave.half_day_cutoff_time'],
      };
      const expected = await this.expected(tx, input.employee_id, ctx);
      const have = new Set((await this.existing.liveOn(tx, input.employee_id, date)).map(keyOf));
      // Owner AR11 = A: an ABSENT that a person VOIDed is never written again by the job.
      const voidedByPerson = await this.existing.personVoidedAbsentShifts(
        tx,
        input.employee_id,
        date,
      );
      for (const item of expected.exceptions) {
        if (item.exception_type !== AttendanceExceptionType.ABSENT || have.has(keyOf(item)))
          continue;
        if (item.schedule_shift_id !== null && voidedByPerson.has(item.schedule_shift_id)) continue;
        await this.create(tx, input.employee_id, ctx, item);
        written += 1;
      }
    }
    return written;
  }

  /** The exceptions that hold for the employee on `ctx.date` (the shifts of the next date are read for blocks only). */
  private async expected(tx: Tx, employeeId: string, ctx: DateContext): Promise<Expected> {
    const [records, shifts, leaves] = await Promise.all([
      this.records.nonVoidedOn(tx, employeeId, ctx.date),
      this.shifts.activeShifts(tx, {
        employee_ids: [employeeId],
        from: ctx.date,
        to: plusDays(ctx.date, 1),
      }),
      this.leaves.blocksFor(tx, { employee_ids: [employeeId], from: ctx.date, to: ctx.date }),
    ]);
    const closed = await this.closures.onDates(
      {
        branch_ids: [...new Set(shifts.map((shift) => shift.branch_id))],
        from: ctx.date,
        to: ctx.date,
      },
      tx,
    );
    return expectedExceptions({
      date: ctx.date,
      records,
      shifts,
      leaves,
      closed_branch_ids: new Set(closed.map((day) => day.branch_id)),
      grace: ctx.grace,
      cutoff: ctx.cutoff,
      today: todayMmt(ctx.now),
      now: ctx.now,
    });
  }

  /** Reconciles one date; answers how many OPEN ABSENT exceptions it voided. */
  private async reconcile(tx: Tx, input: RedetectionInput, ctx: DateContext): Promise<number> {
    let absentVoided = 0;
    const expected = await this.expected(tx, input.employee_id, ctx);
    const rows = await this.existing.liveOn(tx, input.employee_id, ctx.date);
    const leaveStatus = await this.leaves.statusesOf(
      tx,
      rows.flatMap((row) => (row.leave_id === null ? [] : [row.leave_id])),
    );
    const holds = new Map(expected.exceptions.map((item) => [keyOf(item), item]));
    const covers = new Map(expected.covered.map((cover) => [cover.schedule_shift_id, cover]));
    const seen = new Set<string>();

    for (const row of rows) {
      let status = row.status;
      const leaveGone =
        status === AttendanceExceptionStatus.LEAVE &&
        row.leave_id !== null &&
        !STANDING.has(leaveStatus.get(row.leave_id) ?? LeaveStatus.CANCELLED);
      if (leaveGone) {
        await this.existing.reopen(tx, row.id, ctx.now);
        status = AttendanceExceptionStatus.OPEN;
      }
      const key = keyOf(row);
      const item = holds.get(key);
      seen.add(key);
      if (status === AttendanceExceptionStatus.OPEN) {
        const voided = await this.reconcileOpen(
          tx,
          row,
          item,
          covers.get(row.schedule_shift_id ?? ''),
          input,
          ctx,
        );
        if (voided && row.exception_type === AttendanceExceptionType.ABSENT) absentVoided += 1;
      } else if (
        !(
          row.exception_type === AttendanceExceptionType.ABSENT &&
          status === AttendanceExceptionStatus.LEAVE &&
          covers.has(row.schedule_shift_id ?? '')
        ) &&
        (item === undefined || item.minutes !== row.minutes)
      ) {
        await this.existing.touch(tx, row.id, ctx.now);
      }
    }
    // Owner AR11 = A: "a manager's VOID stands" — no automatic re-detection writes an ABSENT again for a shift whose
    // ABSENT a person VOIDed (the system's own VOIDs do not count).
    const voidedByPerson = await this.existing.personVoidedAbsentShifts(
      tx,
      input.employee_id,
      ctx.date,
    );
    for (const item of expected.exceptions) {
      if (seen.has(keyOf(item))) continue;
      if (
        item.exception_type === AttendanceExceptionType.ABSENT &&
        item.schedule_shift_id !== null &&
        voidedByPerson.has(item.schedule_shift_id)
      ) {
        continue;
      }
      await this.create(tx, input.employee_id, ctx, item);
    }
    return absentVoided;
  }

  private async reconcileOpen(
    tx: Tx,
    row: LiveExceptionRow,
    item: ExpectedException | undefined,
    cover: Expected['covered'][number] | undefined,
    input: RedetectionInput,
    ctx: DateContext,
  ): Promise<boolean> {
    if (item !== undefined) {
      if (item.minutes !== row.minutes && item.minutes !== null) {
        await this.existing.setMinutes(tx, row.id, item.minutes, ctx.now);
      }
      return false;
    }
    if (cover?.leave_status === LeaveStatus.APPROVED) {
      await this.existing.linkLeave(tx, row.id, {
        actor_user_id: input.actor_user_id,
        leave_id: cover.leave_id,
        at: ctx.now,
      });
      return false;
    }
    await this.existing.voidRow(tx, row.id, {
      actor_user_id: input.actor_user_id,
      reason: SCHEDULE_CHANGED_REASON,
      at: ctx.now,
    });
    return true;
  }

  private async create(
    tx: Tx,
    employeeId: string,
    ctx: DateContext,
    item: ExpectedException,
  ): Promise<void> {
    await this.exceptions.create(tx, {
      employee_id: employeeId,
      branch_id: item.branch_id,
      business_date: ctx.date,
      exception_type: item.exception_type,
      schedule_shift_id: item.schedule_shift_id,
      attendance_record_id: item.attendance_record_id,
      minutes: item.minutes,
    });
  }
}
