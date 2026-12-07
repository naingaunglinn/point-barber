import { Injectable } from '@nestjs/common';
import {
  type AttendanceException,
  AttendanceExceptionStatus,
  AttendanceExceptionType,
  toMmtIso,
} from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { PayrollLock } from '../../payroll/index.js';
import { DisplayNames } from '../../people/index.js';
import type { OwnExceptionRow } from '../repositories/attendance-exceptions.repository.js';
import { AttendanceRepository } from '../repositories/attendance.repository.js';

// `AttendanceException` as P5.ATT.04 (the own list) and P5.EXC.01 (the board) answer it (OpenAPI Part 5 ·
// P5-RULE-16 · F-P5-05 · AR5 ★): the names, the shift, who resolved it, its payroll effect, `locked` from one read of
// the frozen periods of the page's dates, and `changed_after_resolution = status ≠ OPEN and updated_at >
// resolved_at`. One mapper, so the two answers cannot drift (add-attendance-records D8).

@Injectable()
export class AttendanceExceptionView {
  constructor(
    private readonly names: DisplayNames,
    private readonly records: AttendanceRepository,
    private readonly payrollLock: PayrollLock,
  ) {}

  /** The rows in the order given; `range` bounds the one read of the frozen periods (the page's dates). */
  async many(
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
export function payrollEffectOf(
  row: Pick<OwnExceptionRow, 'exception_type' | 'status'>,
): AttendanceException['payroll_effect'] {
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
