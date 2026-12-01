import { Injectable } from '@nestjs/common';
import {
  type DayReset,
  type DayResetRequest,
  type ScheduleWarning,
  ErrorCode,
  businessDateOf,
  isoWeekdayOf,
} from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import { TransactionRunner } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { RequestContext } from '../../../common/http/request-context.js';
import { PayrollLock } from '../../payroll/index.js';
import { Audit, SettingsReader, SiteContent } from '../../platform/index.js';
import { AttendanceDetector } from '../attendance/attendance-detector.js';
import { BookingsOutsideShift } from '../bookings/bookings-outside-shift.js';
import { ScheduleLock } from '../patterns/schedule-lock.js';
import { PatternsRepository } from '../repositories/patterns.repository.js';
import { ShiftWritesRepository } from '../repositories/shift-writes.repository.js';
import { SHIFT_SOURCE, ShiftsRepository } from '../repositories/shifts.repository.js';
import { ScheduleEvents } from './schedule-events.js';
import type { ChangedShift } from './shift-generator.js';
import { ShiftGenerator } from './shift-generator.js';
import { ShiftDateWindow } from './shift-date-window.js';
import { shiftAudit, toShift } from './shift-dto.js';
import type { ShiftCaller } from './shift-writer.js';

// P2.SHF.08 — return a manual day to the pattern (P2-RULE-07 · design D4), in one READ COMMITTED
// transaction:
//   2. ShiftDateWindow('reset') → 422 `outside_window { from, to }` (owner RS2).
//   3. The caller's own employee and today → 422 `self_action` (owner C11).
//   5. PayrollLock → 423.   6. ScheduleLock.   7. The date's shifts FOR UPDATE.
//   4. Scope, read under the lock: every branch of the date's active shifts ∪ the pattern's segments of
//      that weekday must be reached by `schedule.update` → 403 `forbidden`.
//   Not a manual day (no MANUAL shift, active or archived) → the active shifts unchanged, no audit, no event.
//   8. Archive the active shifts, then turn every archived MANUAL row of the date into history
//      (`source` 1) — in this order, so the generator no longer sees a manual day.
//   9. ShiftGenerator for the one date.  10. Today → AttendanceDetector.redetect.
//  11. Warnings, audit `schedule.day_reset` (the date's shifts before / after), events, `barbers` for today.

export const SCHEDULE_DAY_RESET = 'schedule.day_reset';
const CODE = 'schedule.update';

@Injectable()
export class DayResetter {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly clock: Clock,
    private readonly settings: SettingsReader,
    private readonly payroll: PayrollLock,
    private readonly lock: ScheduleLock,
    private readonly rows: ShiftWritesRepository,
    private readonly shifts: ShiftsRepository,
    private readonly patterns: PatternsRepository,
    private readonly generator: ShiftGenerator,
    private readonly detector: AttendanceDetector,
    private readonly outsideShift: BookingsOutsideShift,
    private readonly audit: Audit,
    private readonly events: ScheduleEvents,
    private readonly site: SiteContent,
  ) {}

  run(body: DayResetRequest, caller: ShiftCaller): Promise<DayReset> {
    const { employee_id: employeeId, date } = body;
    return this.runner.run(async (tx) => {
      const now = this.clock.now();
      const today = businessDateOf(now);
      const { 'booking.advance_window_days': windowDays } = await this.settings.effective([
        'booking.advance_window_days',
      ]);
      const outside = ShiftDateWindow.check('reset', date, today, windowDays);
      if (outside !== null) {
        throw new ProblemException(ErrorCode.OUTSIDE_WINDOW, 422, {
          context: { from: outside.from, to: outside.to },
        });
      }
      if (employeeId === caller.employee_id && date === today) {
        throw new ProblemException(ErrorCode.SELF_ACTION, 422);
      }

      await this.payroll.assertNotFinalized(tx, { employee_ids: [employeeId], dates: [date] });
      await this.lock.acquire(tx, employeeId);
      const day = await this.rows.day(tx, employeeId, date);
      const active = day.filter((row) => row.archived_at === null);

      const segments = (await this.patterns.effectiveOn(tx, employeeId, date)).filter(
        (row) => row.day_of_week === isoWeekdayOf(date),
      );
      const branches = new Set([...active, ...segments].map((row) => row.branch_id));
      if ([...branches].some((branchId) => !caller.grants.covers(CODE, branchId))) {
        throw new ProblemException(ErrorCode.FORBIDDEN, 403, { context: { required: CODE } });
      }

      if (!day.some((row) => row.source === SHIFT_SOURCE.MANUAL)) {
        this.audit.skip();
        return { items: active.map(toShift), warnings: [] };
      }

      await this.shifts.archive(
        tx,
        active.map((row) => row.id),
        now,
      );
      await this.rows.markersToHistory(
        tx,
        day.filter((row) => row.source === SHIFT_SOURCE.MANUAL).map((row) => row.id),
        now,
      );
      const generated = await this.generator.run(tx, {
        employee_id: employeeId,
        from: date,
        to: date,
      });
      if (date <= today) {
        await this.detector.redetect(tx, {
          employee_id: employeeId,
          dates: [date],
          actor_user_id: RequestContext.current()?.user_id ?? null,
        });
      }

      const after = await this.rows.activeOn(tx, employeeId, date);
      const outsideWarning = await this.outsideShift.check(tx, employeeId, [date]);
      const touched = new Map<string, ChangedShift>(
        [...active, ...after].map((row) => [
          row.branch_id,
          { branch_id: row.branch_id, shift_date: date },
        ]),
      );
      await this.audit.emit({
        action: SCHEDULE_DAY_RESET,
        entity_type: 'employees',
        entity_id: employeeId,
        employee_id: employeeId,
        branch_id: touched.size === 1 ? ([...touched.keys()][0] ?? null) : null,
        before: { date, shifts: active.map(shiftAudit) },
        after: { date, shifts: after.map(shiftAudit) },
      });
      await this.events.collect(tx, employeeId, [...touched.values()]);
      if (date === today) await this.site.touch(tx, ['barbers']);

      const warnings: ScheduleWarning[] = [
        ...(outsideWarning === null ? [] : [outsideWarning]),
        ...generated.warnings,
      ];
      return { items: after.map(toShift), warnings };
    });
  }
}
