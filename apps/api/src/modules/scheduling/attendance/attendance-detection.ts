import { Inject, Injectable } from '@nestjs/common';
import { ClockOutSource, EmployeeStatus, plusDays, toMmtIso, todayMmt } from '@point/shared';
import type { Logger } from 'pino';

import { Clock } from '../../../common/clock/clock.js';
import { type Tx, TransactionRunner } from '../../../common/database/transaction-runner.js';
import { LOGGER } from '../../../common/logging/logger.js';
import { PayrollLock } from '../../payroll/index.js';
import { PeopleDirectory } from '../../people/index.js';
import { Audit, SettingsReader } from '../../platform/index.js';
import { AttendanceRepository } from '../repositories/attendance.repository.js';
import { ShiftsRepository } from '../repositories/shifts.repository.js';
import { AttendanceDetector } from './attendance-detector.js';
import { AttendanceLock } from './attendance-lock.js';
import { blockOfShift, blocksOf } from './work-blocks.js';

// The three runs of the job `attendance.detect_exceptions` (add-attendance-records design D6 · P5-RULE-14 ·
// ADR-002): `detectAbsences` and `autoClockOut` at every 15 minutes, `flagIncomplete` at 23:55 Myanmar time.
// One transaction per employee under the employee's attendance lock, the payroll check per date; the job
// creates exceptions and never voids or changes one. A failing employee does not stop the others: each run
// finishes them all and then throws, so pg-boss retries (a finished employee is a no-op the second time).

export const ATTENDANCE_AUTO_SWITCH = 'attendance.auto_switch';
const ENTITY = 'attendance_records';
const MINUTE_MS = 60_000;
/** How far back the 15-minute run looks for ended shifts: a missed run is caught by the next one (design D6). */
export const ABSENCE_LOOK_BACK_MS = 24 * 60 * MINUTE_MS;

@Injectable()
export class AttendanceDetection {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly clock: Clock,
    private readonly detector: AttendanceDetector,
    private readonly lock: AttendanceLock,
    private readonly records: AttendanceRepository,
    private readonly shifts: ShiftsRepository,
    private readonly directory: PeopleDirectory,
    private readonly payrollLock: PayrollLock,
    private readonly settings: SettingsReader,
    private readonly audit: Audit,
    @Inject(LOGGER) private readonly log: Logger,
  ) {}

  /** ABSENT for each ended shift of the last 24 hours of an ACTIVE employee (P5-RULE-14 · owner C9 · AR7 ★). */
  async detectAbsences(): Promise<void> {
    const now = this.clock.now();
    const pairs = await this.runner.run((tx) =>
      this.shifts.endedBetween(tx, {
        after: new Date(now.getTime() - ABSENCE_LOOK_BACK_MS),
        until: now,
      }),
    );
    const statuses = await this.runner.run((tx) =>
      this.directory.statusesOf(tx, [...new Set(pairs.map((pair) => pair.employee_id))]),
    );
    const datesOf = new Map<string, string[]>();
    for (const pair of pairs) {
      if (statuses.get(pair.employee_id) !== EmployeeStatus.ACTIVE) continue;
      datesOf.set(pair.employee_id, [...(datesOf.get(pair.employee_id) ?? []), pair.shift_date]);
    }
    await this.eachEmployee('detectAbsences', [...datesOf.keys()], async (tx, employeeId) => {
      await this.detector.detectAbsences(tx, {
        employee_id: employeeId,
        dates: datesOf.get(employeeId) ?? [],
      });
    });
  }

  /**
   * With `attendance.auto_clock_out_after_shift_minutes` = M > 0: every open record whose matched block ended
   * more than M minutes ago is closed at the block's end (source 3) with a source-3 `attendance.auto_switch`
   * row (P5-RULE-14 · D-ATT-04 · reading 19). M = 0: nothing.
   */
  async autoClockOut(): Promise<void> {
    const minutes = (
      await this.settings.effective(['attendance.auto_clock_out_after_shift_minutes'])
    )['attendance.auto_clock_out_after_shift_minutes'];
    if (minutes <= 0) return;
    const employeeIds = await this.runner.run((tx) => this.records.employeesWithOpenRecord(tx));
    await this.eachEmployee('autoClockOut', employeeIds, (tx, employeeId) =>
      this.closeAfter(tx, employeeId, minutes),
    );
  }

  /** INCOMPLETE for each record of today still open or closed by the automatic rule; the record is untouched. */
  async flagIncomplete(): Promise<void> {
    const today = todayMmt(this.clock.now());
    const employeeIds = await this.runner.run((tx) =>
      this.records.employeesWithUnfinishedOn(tx, today),
    );
    await this.eachEmployee('flagIncomplete', employeeIds, async (tx, employeeId) => {
      await this.lock.acquire(tx, employeeId);
      const records = await this.records.nonVoidedOn(tx, employeeId, today);
      for (const record of records) {
        if (
          record.clock_out_at === null ||
          record.clock_out_source === ClockOutSource.AUTO_SHIFT_END
        ) {
          await this.detector.atStaleClose(tx, record);
        }
      }
    });
  }

  private async closeAfter(tx: Tx, employeeId: string, minutes: number): Promise<void> {
    await this.lock.acquire(tx, employeeId);
    const open = await this.records.openForUpdate(tx, employeeId);
    if (open === null || open.schedule_shift_id === null) return;
    if ((await this.payrollLock.finalizedRunFor(tx, open.business_date)) !== null) return;
    const shifts = await this.shifts.activeShifts(tx, {
      employee_ids: [employeeId],
      branch_id: open.branch_id,
      from: open.business_date,
      to: plusDays(open.business_date, 1),
    });
    const block = blockOfShift(blocksOf(shifts), open.schedule_shift_id);
    const now = this.clock.now();
    if (block === null || now.getTime() - block.ends_at.getTime() <= minutes * MINUTE_MS) return;
    const closedAt = new Date(Math.max(open.clock_in_at.getTime(), block.ends_at.getTime()));
    const closed = await this.records.close(
      tx,
      open.id,
      {
        clock_out_at: closedAt,
        clock_out_source: ClockOutSource.AUTO_SHIFT_END,
        latitude: null,
        longitude: null,
        distance_meters: null,
        early_leave_minutes: 0,
      },
      now,
    );
    // Owner AR10 = A: a record dated before today that the rule closes is flagged INCOMPLETE in the same run (today's
    // records wait for the 23:55 run; INCOMPLETE is never deducted).
    if (closed.business_date < todayMmt(now)) await this.detector.atStaleClose(tx, closed);
    this.audit.emitSystem({
      action: ATTENDANCE_AUTO_SWITCH,
      entity_type: ENTITY,
      entity_id: closed.id,
      branch_id: closed.branch_id,
      after: {
        id: closed.id,
        branch_id: closed.branch_id,
        business_date: closed.business_date,
        clock_out_at: toMmtIso(closedAt),
        clock_out_source: ClockOutSource.AUTO_SHIFT_END,
        early_leave_minutes: 0,
      },
    });
  }

  private async eachEmployee(
    run: string,
    employeeIds: readonly string[],
    work: (tx: Tx, employeeId: string) => Promise<void>,
  ): Promise<void> {
    const failed: string[] = [];
    for (const employeeId of employeeIds) {
      try {
        await this.runner.run((tx) => work(tx, employeeId));
      } catch (error) {
        failed.push(employeeId);
        this.log.error({ err: error, employee_id: employeeId }, `attendance.detect: ${run} failed`);
      }
    }
    if (failed.length > 0) {
      throw new Error(`attendance.detect: ${run}: ${String(failed.length)} employee(s) failed`);
    }
  }
}
