import { Inject, Injectable } from '@nestjs/common';
import {
  type AttendanceException,
  type AttendanceStatus,
  AttendanceExceptionStatus,
  AttendanceExceptionType,
  ErrorCode,
  type MyAttendance as MyAttendanceAnswer,
  type MyAttendanceQuery,
  myAttendanceQuerySchema,
  toMmtIso,
  todayMmt,
} from '@point/shared';
import type { Logger } from 'pino';

import { Clock } from '../../../common/clock/clock.js';
import { PrismaService } from '../../../common/database/prisma.service.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { toFieldErrors } from '../../../common/http/zod-issues.js';
import { LOGGER } from '../../../common/logging/logger.js';
import { PayrollLock } from '../../payroll/index.js';
import { Assignments, BranchLocations, DisplayNames } from '../../people/index.js';
import { SettingsReader } from '../../platform/index.js';
import {
  AttendanceExceptionsRepository,
  type OwnExceptionRow,
} from '../repositories/attendance-exceptions.repository.js';
import { AttendanceRepository } from '../repositories/attendance.repository.js';
import { ShiftsRepository } from '../repositories/shifts.repository.js';
import { AttendanceRecordView } from './attendance-record-view.js';
import { callerEmployee } from './caller.js';
import { blocksOf } from './work-blocks.js';

// The own reads of the clock (P5.ATT.01 · P5.ATT.04 · P5-RULE-18 "Own data, no code" · add-attendance-clock
// design D1 / D8a). No endpoint reads another person's rows, and no branch coordinates leave the server here.

/** At most this many records, and as many exceptions, per answer (AC5 ★ · CG-PERF-02 · design D8a). */
export const OWN_ATTENDANCE_CAP = 100;

@Injectable()
export class MyAttendance {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly settings: SettingsReader,
    private readonly records: AttendanceRepository,
    private readonly exceptions: AttendanceExceptionsRepository,
    private readonly shifts: ShiftsRepository,
    private readonly assignments: Assignments,
    private readonly locations: BranchLocations,
    private readonly names: DisplayNames,
    private readonly payrollLock: PayrollLock,
    private readonly view: AttendanceRecordView,
    @Inject(LOGGER) private readonly log: Logger,
  ) {}

  /** P5.ATT.01 — what the clock screen needs: the mode, the open record, today's blocks and branches. */
  async status(): Promise<AttendanceStatus> {
    const caller = callerEmployee();
    const db: Tx = this.prisma;
    const today = todayMmt(this.clock.now());
    const mode = await this.settings.effective([
      'attendance.qr_required',
      'attendance.gps_required',
      'attendance.max_gps_accuracy_meters',
      'attendance.default_radius_meters',
    ]);
    const openRef = await this.records.openOf(db, caller.employee_id);
    const open = openRef === null ? null : await this.records.byId(db, openRef.id);
    const shifts = await this.shifts.activeShifts(db, {
      employee_ids: [caller.employee_id],
      from: today,
      to: today,
    });
    const periods = await this.assignments.assignmentsOf(db, caller.employee_id, {
      from: today,
      to: today,
    });
    const branchIds = [...new Set(periods.map((period) => period.branch_id))];
    const locations = await this.locations.locations(db, branchIds);
    return {
      mode: {
        qr_required: mode['attendance.qr_required'],
        gps_required: mode['attendance.gps_required'],
        manual_only: !mode['attendance.qr_required'],
        max_gps_accuracy_meters: mode['attendance.max_gps_accuracy_meters'],
      },
      open_record: open === null ? null : await this.view.one(db, open),
      today_blocks: blocksOf(shifts).map((block) => ({
        branch_id: block.branch_id,
        starts_at: toMmtIso(block.starts_at),
        ends_at: toMmtIso(block.ends_at),
        shift_ids: block.shifts.map((shift) => shift.id),
      })),
      branches: branchIds.flatMap((id) => {
        const location = locations.find((candidate) => candidate.id === id);
        return location === undefined
          ? []
          : [
              {
                id,
                name_mm: location.name_mm,
                name_en: location.name_en,
                radius_meters: location.radius_meters ?? mode['attendance.default_radius_meters'],
                has_location: location.latitude !== null && location.longitude !== null,
              },
            ];
      }),
    };
  }

  /** P5.ATT.04 — the caller's records (voided ones too) and exceptions of the dates, newest first. */
  async own(query: MyAttendanceQuery): Promise<MyAttendanceAnswer> {
    const caller = callerEmployee();
    const db: Tx = this.prisma;
    const today = todayMmt(this.clock.now());
    const range = { from: query.from ?? `${today.slice(0, 8)}01`, to: query.to ?? today };
    // The bounds of the query schema hold for the dates it was given; a default can break them too.
    const checked = myAttendanceQuerySchema.safeParse(range);
    if (!checked.success) {
      throw new ProblemException(ErrorCode.VALIDATION, 400, {
        errors: toFieldErrors(checked.error.issues),
      });
    }
    const take = OWN_ATTENDANCE_CAP + 1;
    const [rows, exceptionRows] = await Promise.all([
      this.records.ownIn(db, { employee_id: caller.employee_id, ...range, take }),
      this.exceptions.ownIn(db, { employee_id: caller.employee_id, ...range, take }),
    ]);
    if (rows.length > OWN_ATTENDANCE_CAP || exceptionRows.length > OWN_ATTENDANCE_CAP) {
      this.log.warn(
        { employee_id: caller.employee_id, cap: OWN_ATTENDANCE_CAP },
        'MyAttendance.own: the cap was hit',
      );
    }
    const records = rows.slice(0, OWN_ATTENDANCE_CAP);
    return {
      items: await this.view.many(db, records),
      exceptions: await this.exceptionViews(db, exceptionRows.slice(0, OWN_ATTENDANCE_CAP), range),
    };
  }

  private async exceptionViews(
    db: Tx,
    rows: readonly OwnExceptionRow[],
    range: { from: string; to: string },
  ): Promise<AttendanceException[]> {
    if (rows.length === 0) return [];
    const locale = await this.names.callerLocale();
    const [people, users, shifts, frozen] = await Promise.all([
      this.names.ofEmployees(
        rows.map((row) => row.employee_id),
        locale,
      ),
      this.names.ofUsers(
        rows.flatMap((row) => (row.resolved_by_user_id === null ? [] : [row.resolved_by_user_id])),
        locale,
      ),
      this.records.shiftRefs(
        db,
        rows.flatMap((row) => (row.schedule_shift_id === null ? [] : [row.schedule_shift_id])),
      ),
      this.payrollLock.frozenPeriodsIn(db, range),
    ]);
    return rows.map((row) => {
      const shift = shifts.find((candidate) => candidate.id === row.schedule_shift_id);
      const resolvedBy = row.resolved_by_user_id;
      return {
        id: row.id,
        employee: { id: row.employee_id, display_name: people.get(row.employee_id) ?? '' },
        branch_id: row.branch_id,
        business_date: row.business_date,
        exception_type: exceptionType(row.exception_type),
        minutes: row.minutes,
        shift:
          shift === undefined
            ? null
            : {
                id: shift.id,
                starts_at: toMmtIso(shift.starts_at),
                ends_at: toMmtIso(shift.ends_at),
              },
        attendance_record_id: row.attendance_record_id,
        detected_at: toMmtIso(row.detected_at),
        status: exceptionStatus(row.status),
        leave_id: row.leave_id,
        resolution_reason: row.resolution_reason,
        resolved_by:
          resolvedBy === null
            ? null
            : { user_id: resolvedBy, display_name: users.get(resolvedBy) ?? '' },
        resolved_at: row.resolved_at === null ? null : toMmtIso(row.resolved_at),
        payroll_effect: payrollEffectOf(row),
        locked: frozen.some(
          (period) => period.start <= row.business_date && row.business_date <= period.end,
        ),
        changed_after_resolution:
          row.status !== AttendanceExceptionStatus.OPEN &&
          row.resolved_at !== null &&
          row.updated_at.getTime() > row.resolved_at.getTime(),
        updated_at: toMmtIso(row.updated_at),
      };
    });
  }
}

/** OPEN and CONFIRMED are deducted, the others are not, and INCOMPLETE is never deductible (F-P5-05). */
function payrollEffectOf(row: OwnExceptionRow): AttendanceException['payroll_effect'] {
  if (row.exception_type === AttendanceExceptionType.INCOMPLETE) return 'not_deductible';
  return row.status === AttendanceExceptionStatus.OPEN ||
    row.status === AttendanceExceptionStatus.CONFIRMED
    ? 'deducted'
    : 'not_deducted';
}

function exceptionType(value: number): AttendanceException['exception_type'] {
  const found = Object.values(AttendanceExceptionType).find((code) => code === value);
  if (found === undefined) throw new Error(`unknown exception type ${value}`);
  return found;
}

function exceptionStatus(value: number): AttendanceException['status'] {
  const found = Object.values(AttendanceExceptionStatus).find((code) => code === value);
  if (found === undefined) throw new Error(`unknown exception status ${value}`);
  return found;
}
