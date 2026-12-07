import { Injectable } from '@nestjs/common';
import {
  AttendanceExceptionStatus,
  AttendanceExceptionType,
  type BusinessDate,
  LeaveStatus,
  businessDateOf,
} from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import {
  type AttendanceExceptionRow,
  type AttendanceRecordRow,
  type LeaveRow,
  PAYROLL_INPUT_ROW_CEILING,
  type ShiftRow,
  assertInputWithinCeiling,
} from '../../payroll/index.js';

// The four reads `scheduling` serves to the payroll run (add-payroll-runs design D1 · tasks 3.4 / 3.5): one
// set-based statement each for all employees, bounded by `PAYROLL_INPUT_ROW_CEILING` (a longer set fails loudly,
// CG-PERF-02). `scheduling` owns the tables; `payroll` never reads them (ADR-001 rule 1). The attendance reads
// never select a coordinate (CG-SEC-07).

const day = (value: BusinessDate): Date => new Date(`${value}T00:00:00Z`);
const take = PAYROLL_INPUT_ROW_CEILING + 1;

function portion(value: number): 1 | 2 | 3 {
  if (value === 1 || value === 2 || value === 3) return value;
  throw new Error(`leaves.day_portion ${value} is not 1, 2 or 3`);
}

@Injectable()
export class PayrollInputsRepository {
  /** The active (non-archived) shifts with `shift_date` in `from` … `to`. */
  async shifts(db: Tx, from: BusinessDate, to: BusinessDate): Promise<ShiftRow[]> {
    const rows = await db.schedule_shifts.findMany({
      where: { archived_at: null, shift_date: { gte: day(from), lte: day(to) } },
      orderBy: { id: 'asc' },
      take,
      select: {
        id: true,
        employee_id: true,
        branch_id: true,
        shift_date: true,
        starts_at: true,
        ends_at: true,
        updated_at: true,
      },
    });
    assertInputWithinCeiling(rows, 'schedule_shifts of a payroll period');
    return rows.map(({ shift_date, ...row }) => ({
      ...row,
      business_date: businessDateOf(shift_date),
    }));
  }

  /** The PENDING and APPROVED leaves overlapping `from` … `to`, each with `is_paid` of its type. */
  async leaves(db: Tx, from: BusinessDate, to: BusinessDate): Promise<LeaveRow[]> {
    const rows = await db.leaves.findMany({
      where: {
        status: { in: [LeaveStatus.PENDING, LeaveStatus.APPROVED] },
        start_date: { lte: day(to) },
        end_date: { gte: day(from) },
      },
      orderBy: { id: 'asc' },
      take,
      select: {
        id: true,
        employee_id: true,
        start_date: true,
        end_date: true,
        day_portion: true,
        status: true,
        updated_at: true,
        leave_types: { select: { is_paid: true } },
      },
    });
    assertInputWithinCeiling(rows, 'leaves of a payroll period');
    return rows.map((row) => ({
      id: row.id,
      employee_id: row.employee_id,
      start_date: businessDateOf(row.start_date),
      end_date: businessDateOf(row.end_date),
      day_portion: portion(row.day_portion),
      status: row.status === LeaveStatus.PENDING ? LeaveStatus.PENDING : LeaveStatus.APPROVED,
      is_paid: row.leave_types.is_paid,
      updated_at: row.updated_at,
    }));
  }

  /** The LATE, EARLY_LEAVE and ABSENT exceptions with status OPEN or CONFIRMED and `business_date` in the range. */
  async exceptions(
    db: Tx,
    from: BusinessDate,
    to: BusinessDate,
  ): Promise<AttendanceExceptionRow[]> {
    const rows = await db.attendance_exceptions.findMany({
      where: {
        exception_type: {
          in: [
            AttendanceExceptionType.LATE,
            AttendanceExceptionType.EARLY_LEAVE,
            AttendanceExceptionType.ABSENT,
          ],
        },
        status: { in: [AttendanceExceptionStatus.OPEN, AttendanceExceptionStatus.CONFIRMED] },
        business_date: { gte: day(from), lte: day(to) },
      },
      orderBy: { id: 'asc' },
      take,
      select: {
        id: true,
        employee_id: true,
        branch_id: true,
        business_date: true,
        exception_type: true,
        minutes: true,
        schedule_shift_id: true,
        status: true,
        leave_id: true,
        updated_at: true,
      },
    });
    assertInputWithinCeiling(rows, 'attendance_exceptions of a payroll period');
    return rows.map(({ business_date, exception_type, ...row }) => ({
      ...row,
      type: exception_type,
      business_date: businessDateOf(business_date),
    }));
  }

  /** The attendance records that are not voided, with `business_date` in the range. */
  async records(db: Tx, from: BusinessDate, to: BusinessDate): Promise<AttendanceRecordRow[]> {
    const rows = await db.attendance_records.findMany({
      where: { voided_at: null, business_date: { gte: day(from), lte: day(to) } },
      orderBy: { id: 'asc' },
      take,
      select: {
        id: true,
        employee_id: true,
        branch_id: true,
        business_date: true,
        clock_in_at: true,
        clock_out_at: true,
        updated_at: true,
      },
    });
    assertInputWithinCeiling(rows, 'attendance_records of a payroll period');
    return rows.map(({ business_date, ...row }) => ({
      ...row,
      business_date: businessDateOf(business_date),
    }));
  }
}
