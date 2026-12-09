import { Injectable } from '@nestjs/common';
import { ATTENDANCE_READ_MAX, AttendanceExceptionStatus, businessDateOf } from '@point/shared';

import type { ReadScope } from '../../../common/access/read-scope.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import type { ActiveShift } from './shifts.repository.js';
import { READ_ROW_CEILING, assertWithinCeiling } from '../../../common/limits.js';

// The grouped reads of the month's counts (P5.ATR.08 — add-attendance-records design D8: four grouped queries for
// the month and the branches in scope, joined in memory) and of the shifts of one branch today (P5.ATR.09). Reads
// only, each with a `take` (CG-PERF-02); a month that holds more rows than the ceiling is a loud error, not a cut.

/**
 * The most employees one summary answers (design D8 — a read of the employees in scope; the source is the `take` of
 * `ATTENDANCE_READ_MAX`), and from it the most rows a month query may return: 100 employees, 31 dates, 3 rows a date.
 */
export const SUMMARY_EMPLOYEES_MAX = ATTENDANCE_READ_MAX;
const MONTH_ROWS_MAX = SUMMARY_EMPLOYEES_MAX * 31 * 3;

function withinMonthCeiling<T>(rows: T[], read: string): T[] {
  if (rows.length > MONTH_ROWS_MAX) throw new Error(`${read}: more than ${MONTH_ROWS_MAX} rows`);
  return rows;
}

const dayOf = (date: string): Date => new Date(`${date}T00:00:00Z`);
const inScope = (scope: ReadScope): { branch_id?: { in: string[] } } =>
  scope === 'all' ? {} : { branch_id: { in: [...scope] } };

/** Filters shared by the month's four queries. */
export interface MonthFilter {
  readonly scope: ReadScope;
  readonly branch_id?: string;
  /** The employees the answer is about (absent = any, for the employee list itself). */
  readonly employee_ids?: readonly string[];
  readonly from: string;
  readonly to: string;
}

export interface MonthShift {
  readonly employee_id: string;
  readonly shift_date: string;
}
export interface MonthRecord {
  readonly employee_id: string;
  readonly business_date: string;
  readonly method: number;
  readonly clock_in_at: Date;
  readonly clock_out_at: Date | null;
  readonly schedule_shift_id: string | null;
}
export interface MonthException {
  readonly employee_id: string;
  readonly business_date: string;
  readonly exception_type: number;
  readonly status: number;
  readonly minutes: number | null;
}

export interface OpenException {
  readonly id: string;
  readonly employee_id: string;
  readonly exception_type: number;
  readonly status: number;
  readonly minutes: number | null;
}

@Injectable()
export class AttendanceBoardRepository {
  /**
   * The employees with a shift or a non-voided record in the month at the branches in scope, by id, at most
   * `SUMMARY_EMPLOYEES_MAX + 1` of them (the caller cuts at the maximum and logs the cut).
   */
  async employeesOfMonth(db: Tx, filter: MonthFilter): Promise<string[]> {
    const where = {
      ...inScope(filter.scope),
      ...(filter.branch_id === undefined ? {} : { branch_id: filter.branch_id }),
      ...(filter.employee_ids === undefined
        ? {}
        : { employee_id: { in: [...filter.employee_ids] } }),
    };
    const [shifts, records] = await Promise.all([
      db.schedule_shifts.findMany({
        where: {
          ...where,
          shift_date: { gte: dayOf(filter.from), lte: dayOf(filter.to) },
          archived_at: null,
        },
        distinct: ['employee_id'],
        select: { employee_id: true },
        orderBy: { employee_id: 'asc' },
        take: SUMMARY_EMPLOYEES_MAX + 1,
      }),
      db.attendance_records.findMany({
        where: {
          ...where,
          business_date: { gte: dayOf(filter.from), lte: dayOf(filter.to) },
          voided_at: null,
        },
        distinct: ['employee_id'],
        select: { employee_id: true },
        orderBy: { employee_id: 'asc' },
        take: SUMMARY_EMPLOYEES_MAX + 1,
      }),
    ]);
    return [...new Set([...shifts, ...records].map((row) => row.employee_id))]
      .sort()
      .slice(0, SUMMARY_EMPLOYEES_MAX + 1);
  }

  /** The non-archived shifts of the month (the employee and the date only). */
  async shiftsOfMonth(db: Tx, filter: MonthFilter): Promise<MonthShift[]> {
    const rows = await db.schedule_shifts.findMany({
      where: {
        ...inScope(filter.scope),
        ...(filter.branch_id === undefined ? {} : { branch_id: filter.branch_id }),
        ...(filter.employee_ids === undefined
          ? {}
          : { employee_id: { in: [...filter.employee_ids] } }),
        shift_date: { gte: dayOf(filter.from), lte: dayOf(filter.to) },
        archived_at: null,
      },
      select: { employee_id: true, shift_date: true },
      orderBy: [{ employee_id: 'asc' }, { shift_date: 'asc' }, { id: 'asc' }],
      take: MONTH_ROWS_MAX + 1,
    });
    return withinMonthCeiling(rows, 'AttendanceBoardRepository.shiftsOfMonth').map((row) => ({
      employee_id: row.employee_id,
      shift_date: businessDateOf(row.shift_date),
    }));
  }

  /** The non-voided records of the month (no coordinate column is selected). */
  async recordsOfMonth(db: Tx, filter: MonthFilter): Promise<MonthRecord[]> {
    const rows = await db.attendance_records.findMany({
      where: {
        ...inScope(filter.scope),
        ...(filter.branch_id === undefined ? {} : { branch_id: filter.branch_id }),
        ...(filter.employee_ids === undefined
          ? {}
          : { employee_id: { in: [...filter.employee_ids] } }),
        business_date: { gte: dayOf(filter.from), lte: dayOf(filter.to) },
        voided_at: null,
      },
      select: {
        employee_id: true,
        business_date: true,
        method: true,
        clock_in_at: true,
        clock_out_at: true,
        schedule_shift_id: true,
      },
      orderBy: [{ employee_id: 'asc' }, { business_date: 'asc' }, { id: 'asc' }],
      take: MONTH_ROWS_MAX + 1,
    });
    return withinMonthCeiling(rows, 'AttendanceBoardRepository.recordsOfMonth').map((row) => ({
      ...row,
      business_date: businessDateOf(row.business_date),
    }));
  }

  /** Every exception of the month, whatever its status (the by-status counts need them all). */
  async exceptionsOfMonth(db: Tx, filter: MonthFilter): Promise<MonthException[]> {
    const rows = await db.attendance_exceptions.findMany({
      where: {
        ...inScope(filter.scope),
        ...(filter.branch_id === undefined ? {} : { branch_id: filter.branch_id }),
        ...(filter.employee_ids === undefined
          ? {}
          : { employee_id: { in: [...filter.employee_ids] } }),
        business_date: { gte: dayOf(filter.from), lte: dayOf(filter.to) },
      },
      select: {
        employee_id: true,
        business_date: true,
        exception_type: true,
        status: true,
        minutes: true,
      },
      orderBy: [{ employee_id: 'asc' }, { business_date: 'asc' }, { id: 'asc' }],
      take: MONTH_ROWS_MAX + 1,
    });
    return withinMonthCeiling(rows, 'AttendanceBoardRepository.exceptionsOfMonth').map((row) => ({
      ...row,
      business_date: businessDateOf(row.business_date),
    }));
  }

  /** The non-archived shifts of one branch on one date, by start (P5.ATR.09). */
  async shiftsAt(db: Tx, branchId: string, date: string): Promise<ActiveShift[]> {
    const rows = await db.schedule_shifts.findMany({
      where: { branch_id: branchId, shift_date: dayOf(date), archived_at: null },
      select: {
        id: true,
        employee_id: true,
        branch_id: true,
        shift_date: true,
        starts_at: true,
        ends_at: true,
      },
      orderBy: [{ starts_at: 'asc' }, { id: 'asc' }],
      take: READ_ROW_CEILING + 1,
    });
    return assertWithinCeiling(rows, 'AttendanceBoardRepository.shiftsAt').map((row) => ({
      ...row,
      shift_date: businessDateOf(row.shift_date),
    }));
  }

  /** The OPEN exceptions of one branch on one date (P5.ATR.09 — `open_exceptions`). */
  async openAt(db: Tx, branchId: string, date: string): Promise<OpenException[]> {
    const rows = await db.attendance_exceptions.findMany({
      where: {
        branch_id: branchId,
        business_date: dayOf(date),
        status: AttendanceExceptionStatus.OPEN,
      },
      select: { id: true, employee_id: true, exception_type: true, status: true, minutes: true },
      orderBy: [{ employee_id: 'asc' }, { exception_type: 'asc' }, { id: 'asc' }],
      take: READ_ROW_CEILING + 1,
    });
    return assertWithinCeiling(rows, 'AttendanceBoardRepository.openAt');
  }
}
