import { Injectable } from '@nestjs/common';
import { AttendanceExceptionStatus, AttendanceExceptionType, LeaveStatus } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { Prisma } from '../../../generated/prisma/client.js';
import type { TableSpec } from '../../platform/index.js';

// The statements of report ⑧ Attendance & leave that the attendance board does not already give (add-reports-operations
// part D · design D4 · P8-RULE-15 ⑧ · D-LV-03 / 05 · P5-RULE-07): read-only, run inside the report's one snapshot.
// Leave is employee-level (D-LV-03), so a leave counts once however many branches the employee is assigned to; the
// employee must hold an `employee_branches` row for a branch read that overlaps the dates (owner OP-S1 = A).

const inIds = (column: string, ids: readonly string[]): Prisma.Sql =>
  Prisma.sql`${Prisma.raw(column)} = ANY(${[...ids]}::uuid[])`;

const cell = (alias: string): Prisma.Sql => {
  const a = Prisma.raw(alias);
  return Prisma.sql`CASE WHEN ${a}.id IS NULL THEN NULL ELSE jsonb_build_object('id', ${a}.id,
    'name_mm', ${a}.name_mm, 'name_en', ${a}.name_en) END`;
};

/** The employee is assigned to a branch read on a date of `from … to` (the leave rule of owner OP-S1 = A). */
const assignedIn = (
  employee: string,
  branchIds: readonly string[],
  from: string,
  to: string,
): Prisma.Sql => Prisma.sql`EXISTS (
  SELECT 1 FROM employee_branches eb
  WHERE eb.employee_id = ${Prisma.raw(employee)} AND ${inIds('eb.branch_id', branchIds)}
    AND eb.effective_from <= ${to}::date AND (eb.effective_to IS NULL OR eb.effective_to >= ${from}::date))`;

export interface AttendanceReportFilter {
  readonly branchIds: readonly string[];
  /** Business dates `YYYY-MM-DD`, both ends included (already cut at today). */
  readonly from: string;
  readonly to: string;
  readonly employeeIds: readonly string[] | undefined;
}

export interface EmployeeNameRow {
  readonly id: string;
  readonly name_mm: string;
  readonly name_en: string | null;
}

export interface LeaveByTypeRow {
  readonly leave_type: unknown;
  readonly approved_days: number;
  readonly pending_days: number;
  readonly half_days: number;
}

export interface DayFiguresRow {
  readonly scheduled_count: number;
  readonly present_count: number;
  readonly late_count: number;
  readonly absent_count: number;
  readonly on_leave_count: number;
}

@Injectable()
export class AttendanceReportRepository {
  /** Names of employees for the by-employee rows (`name_mm`, `name_en`). */
  employeeNames(db: Tx, ids: readonly string[]): Promise<EmployeeNameRow[]> {
    if (ids.length === 0) return Promise.resolve([]);
    return db.$queryRaw<EmployeeNameRow[]>`
      SELECT id, name_mm, name_en FROM employees WHERE ${inIds('id', ids)}`;
  }

  /** Records with `voided_at` per employee (the summary of the board counts only the others). */
  async voidedByEmployee(
    db: Tx,
    f: AttendanceReportFilter & { readonly employeeIds: readonly string[] },
  ): Promise<Map<string, number>> {
    if (f.employeeIds.length === 0) return new Map();
    const rows = await db.$queryRaw<{ employee_id: string; n: number }[]>`
      SELECT employee_id, count(*)::int AS n FROM attendance_records
      WHERE ${inIds('branch_id', f.branchIds)} AND ${inIds('employee_id', f.employeeIds)}
        AND business_date BETWEEN ${f.from}::date AND ${f.to}::date AND voided_at IS NOT NULL
      GROUP BY employee_id`;
    return new Map(rows.map((row) => [row.employee_id, row.n]));
  }

  /**
   * Leave days by type: PENDING and APPROVED leaves with dates in the range (FULL = 1 per date, MORNING / AFTERNOON =
   * 0.5, OP7 ★) of employees assigned to a branch read; the number of half days counts the same dates.
   */
  leaveByType(db: Tx, f: AttendanceReportFilter): Promise<LeaveByTypeRow[]> {
    const employees =
      f.employeeIds === undefined
        ? Prisma.empty
        : Prisma.sql`AND ${inIds('l.employee_id', f.employeeIds)}`;
    return db.$queryRaw<LeaveByTypeRow[]>`
      SELECT ${cell('lt')} AS leave_type,
        coalesce(sum(d.n * CASE WHEN l.day_portion = 1 THEN 1 ELSE 0.5 END)
          FILTER (WHERE l.status = ${LeaveStatus.APPROVED}), 0)::float8 AS approved_days,
        coalesce(sum(d.n * CASE WHEN l.day_portion = 1 THEN 1 ELSE 0.5 END)
          FILTER (WHERE l.status = ${LeaveStatus.PENDING}), 0)::float8 AS pending_days,
        coalesce(sum(d.n) FILTER (WHERE l.day_portion <> 1), 0)::int AS half_days
      FROM leaves l
      JOIN leave_types lt ON lt.id = l.leave_type_id
      CROSS JOIN LATERAL (
        SELECT (LEAST(l.end_date, ${f.to}::date) - GREATEST(l.start_date, ${f.from}::date) + 1) AS n) d
      WHERE l.status IN (${LeaveStatus.PENDING}, ${LeaveStatus.APPROVED})
        AND l.start_date <= ${f.to}::date AND l.end_date >= ${f.from}::date
        AND ${assignedIn('l.employee_id', f.branchIds, f.from, f.to)} ${employees}
      GROUP BY lt.id, lt.sort_order
      ORDER BY lt.sort_order, lt.id`;
  }

  /** `detail=exceptions`: one row per exception of the dates at a branch read, `business_date` and `id` descending. */
  exceptionsSpec(f: AttendanceReportFilter): TableSpec {
    const employees =
      f.employeeIds === undefined
        ? Prisma.empty
        : Prisma.sql`AND ${inIds('x.employee_id', f.employeeIds)}`;
    return {
      key: 'exceptions',
      columns: [
        { key: 'business_date', type: 'date', label_key: 'report.attendance.business_date' },
        { key: 'branch', type: 'branch', label_key: 'report.attendance.branch' },
        { key: 'employee', type: 'employee', label_key: 'report.attendance.employee' },
        { key: 'exception_type', type: 'count', label_key: 'report.attendance.exception_type' },
        { key: 'minutes', type: 'minutes', label_key: 'report.attendance.minutes' },
        { key: 'status', type: 'count', label_key: 'report.attendance.status' },
        {
          key: 'resolution_reason',
          type: 'string',
          label_key: 'report.attendance.resolution_reason',
        },
        { key: 'resolved_by', type: 'employee', label_key: 'report.attendance.resolved_by' },
      ],
      source: Prisma.sql`
        SELECT x.id, to_char(x.business_date, 'YYYY-MM-DD') AS business_date, ${cell('b')} AS branch, ${cell('e')} AS employee,
          x.exception_type::int AS exception_type, x.minutes, x.status::int AS status,
          x.resolution_reason, ${cell('r')} AS resolved_by
        FROM attendance_exceptions x
        JOIN branches b ON b.id = x.branch_id
        JOIN employees e ON e.id = x.employee_id
        LEFT JOIN employees r ON r.user_id = x.resolved_by_user_id
        WHERE ${inIds('x.branch_id', f.branchIds)}
          AND x.business_date BETWEEN ${f.from}::date AND ${f.to}::date ${employees}`,
      sorts: { business_date: { column: 'business_date', type: 'date' } },
      allowed: ['-business_date'],
    };
  }

  /**
   * One day's figures in one statement: employees with a non-archived shift, a non-voided record, an OPEN / CONFIRMED
   * LATE or ABSENT exception at a branch read, and an APPROVED leave covering the date (employee-level, as above).
   */
  async dayFigures(db: Tx, branchIds: readonly string[], date: string): Promise<DayFiguresRow> {
    const held = Prisma.sql`status IN (${AttendanceExceptionStatus.OPEN}, ${AttendanceExceptionStatus.CONFIRMED})`;
    const rows = await db.$queryRaw<DayFiguresRow[]>`
      SELECT
        (SELECT count(DISTINCT employee_id) FROM schedule_shifts
          WHERE ${inIds('branch_id', branchIds)} AND shift_date = ${date}::date AND archived_at IS NULL)::int
          AS scheduled_count,
        (SELECT count(DISTINCT employee_id) FROM attendance_records
          WHERE ${inIds('branch_id', branchIds)} AND business_date = ${date}::date AND voided_at IS NULL)::int
          AS present_count,
        (SELECT count(DISTINCT employee_id) FROM attendance_exceptions
          WHERE ${inIds('branch_id', branchIds)} AND business_date = ${date}::date
            AND exception_type = ${AttendanceExceptionType.LATE} AND ${held})::int AS late_count,
        (SELECT count(DISTINCT employee_id) FROM attendance_exceptions
          WHERE ${inIds('branch_id', branchIds)} AND business_date = ${date}::date
            AND exception_type = ${AttendanceExceptionType.ABSENT} AND ${held})::int AS absent_count,
        (SELECT count(DISTINCT l.employee_id) FROM leaves l
          WHERE l.status = ${LeaveStatus.APPROVED} AND l.start_date <= ${date}::date AND l.end_date >= ${date}::date
            AND ${assignedIn('l.employee_id', branchIds, date, date)})::int AS on_leave_count`;
    return (
      rows[0] ?? {
        scheduled_count: 0,
        present_count: 0,
        late_count: 0,
        absent_count: 0,
        on_leave_count: 0,
      }
    );
  }
}
