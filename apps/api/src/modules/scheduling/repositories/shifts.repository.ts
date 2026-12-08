import { Injectable } from '@nestjs/common';
import { BranchStatus, businessDateOf } from '@point/shared';
import { z } from 'zod';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { READ_ROW_CEILING, assertWithinCeiling } from '../../../common/limits.js';
import type { PlannedShift } from '../shifts/shift-planner.js';

// `schedule_shifts` (DB Part 2 v1.3 — the scheduling module owns it) and the attendance rows that point at
// a shift (`attendance_records`, `attendance_exceptions` — Part 5, also the scheduling module's, design D1).
// `source` 1 PATTERN · 2 MANUAL; `shift_date` = the Myanmar date of `starts_at`; `archived_at` marks a
// removed shift; rows are never deleted (D-DAT-05). EXCLUDE `schedule_shifts_no_overlap` forbids two
// non-archived shifts of one employee overlapping — the generator archives before it inserts.

export const SHIFT_SOURCE = { PATTERN: 1, MANUAL: 2 } as const;

const shiftSchema = z.object({
  id: z.uuid(),
  branch_id: z.uuid(),
  shift_date: z.string(),
  starts_at: z.date(),
  ends_at: z.date(),
  source: z.number(),
  schedule_pattern_id: z.uuid().nullable(),
  archived: z.boolean(),
});

const activeShiftSchema = z.object({
  id: z.uuid(),
  employee_id: z.uuid(),
  branch_id: z.uuid(),
  shift_date: z.string(),
  starts_at: z.date(),
  ends_at: z.date(),
});

/** A stored shift of an employee, archived ones included. */
export type StoredShift = z.infer<typeof shiftSchema>;

/** A non-archived shift of an employee at a branch (`ShiftsRepository.activeShifts`). */
export interface ActiveShift {
  readonly id: string;
  readonly employee_id: string;
  readonly branch_id: string;
  /** The Myanmar date of the shift, `YYYY-MM-DD`. */
  readonly shift_date: string;
  readonly starts_at: Date;
  readonly ends_at: Date;
}

/** A non-archived shift as the roster answers it (P2.SHF.01 / 02 — the `Shift` DTO's stored members). */
export interface RosterShiftRow {
  readonly id: string;
  readonly employee_id: string;
  readonly branch_id: string;
  readonly shift_date: string;
  readonly starts_at: Date;
  readonly ends_at: Date;
  readonly source: number;
  readonly schedule_pattern_id: string | null;
  readonly updated_at: Date;
}

/** A non-archived shift at a public ACTIVE branch. */
export interface ShiftBranchRow {
  readonly employee_id: string;
  readonly starts_at: Date;
  readonly ends_at: Date;
  readonly branch: {
    readonly id: string;
    readonly code: string;
    readonly name_mm: string;
    readonly name_en: string | null;
  };
}

@Injectable()
export class ShiftsRepository {
  /**
   * Every shift of the employee dated `from` … `to`, active and archived, `FOR UPDATE` (design D4 step 2,
   * under `ScheduleLock`), by date and start.
   */
  async inRange(tx: Tx, employeeId: string, from: string, to: string): Promise<StoredShift[]> {
    const rows = await tx.$queryRaw<unknown[]>`
      SELECT id, branch_id, shift_date::text AS shift_date, starts_at, ends_at, source,
             schedule_pattern_id, archived_at IS NOT NULL AS archived
      FROM schedule_shifts
      WHERE employee_id = ${employeeId}::uuid
        AND shift_date BETWEEN ${from}::date AND ${to}::date
      ORDER BY shift_date, starts_at, id
      FOR UPDATE`;
    return z.array(shiftSchema).parse(rows);
  }

  /** The ids among `shiftIds` that an attendance record or exception points at (P2-RULE-07 · P5-RULE-14). */
  async attendedAmong(tx: Tx, shiftIds: readonly string[]): Promise<Set<string>> {
    if (shiftIds.length === 0) return new Set();
    const rows = await tx.$queryRaw<unknown[]>`
      SELECT schedule_shift_id AS id FROM attendance_records
      WHERE schedule_shift_id = ANY(${shiftIds}::uuid[])
      UNION
      SELECT schedule_shift_id AS id FROM attendance_exceptions
      WHERE schedule_shift_id = ANY(${shiftIds}::uuid[])`;
    return new Set(
      z
        .array(z.object({ id: z.uuid() }))
        .parse(rows)
        .map((row) => row.id),
    );
  }

  async archive(tx: Tx, ids: readonly string[], at: Date): Promise<void> {
    if (ids.length === 0) return;
    await tx.$executeRaw`
      UPDATE schedule_shifts SET archived_at = ${at}, updated_at = ${at}
      WHERE id = ANY(${ids}::uuid[]) AND archived_at IS NULL`;
  }

  /** Makes the shifts MANUAL, keeping their times and pattern row (design D4 step 5). */
  async convertToManual(tx: Tx, ids: readonly string[], at: Date): Promise<void> {
    if (ids.length === 0) return;
    await tx.$executeRaw`
      UPDATE schedule_shifts SET source = ${SHIFT_SOURCE.MANUAL}, updated_at = ${at}
      WHERE id = ANY(${ids}::uuid[]) AND archived_at IS NULL`;
  }

  async insertPattern(
    tx: Tx,
    employeeId: string,
    rows: readonly (PlannedShift & { readonly id: string })[],
    at: Date,
  ): Promise<void> {
    for (const row of rows) {
      await tx.$executeRaw`
        INSERT INTO schedule_shifts
          (id, employee_id, branch_id, shift_date, starts_at, ends_at, source, schedule_pattern_id,
           created_at, updated_at)
        VALUES (${row.id}::uuid, ${employeeId}::uuid, ${row.branch_id}::uuid, ${row.shift_date}::date,
                ${row.starts_at}, ${row.ends_at}, ${SHIFT_SOURCE.PATTERN},
                ${row.schedule_pattern_id}::uuid, ${at}, ${at})`;
    }
  }

  /** The employee's active shifts on `dates`, by date and start — the booking warning's yardstick (D8). */
  async activeOn(tx: Tx, employeeId: string, dates: readonly string[]): Promise<ActiveShift[]> {
    if (dates.length === 0) return [];
    const rows = await tx.$queryRaw<unknown[]>`
      SELECT id, employee_id, branch_id, shift_date::text AS shift_date, starts_at, ends_at
      FROM schedule_shifts
      WHERE employee_id = ${employeeId}::uuid AND archived_at IS NULL
        AND shift_date = ANY(${dates}::date[])
      ORDER BY shift_date, starts_at, id`;
    return z.array(activeShiftSchema).parse(rows);
  }

  /** The branches of the active shifts dated `from` … `to`, per employee (P2.SHF.06 · owner PT6). */
  async branchesOf(
    db: Tx,
    employeeIds: readonly string[],
    from: string,
    to: string,
  ): Promise<{ employee_id: string; branch_id: string }[]> {
    if (employeeIds.length === 0) return [];
    const rows = await db.$queryRaw<unknown[]>`
      SELECT DISTINCT employee_id, branch_id FROM schedule_shifts
      WHERE employee_id = ANY(${employeeIds}::uuid[]) AND archived_at IS NULL
        AND shift_date BETWEEN ${from}::date AND ${to}::date`;
    return z.array(z.object({ employee_id: z.uuid(), branch_id: z.uuid() })).parse(rows);
  }

  /**
   * The non-archived shifts of `employeeIds` dated `from` … `to` (Myanmar dates, both inclusive), at the
   * branch when one is given, by date and start (add-schedule-patterns design D2 · D7: the one read of
   * shifts — add-stock-levels-usage design D9 reads it for the usage branch). Created here by the first
   * change that needs it; the roster reads of add-schedule-patterns (A6) use it as it is. One query.
   */
  async activeShifts(
    db: Tx,
    query: {
      readonly employee_ids: readonly string[];
      readonly branch_id?: string;
      readonly from: string;
      readonly to: string;
    },
  ): Promise<ActiveShift[]> {
    if (query.employee_ids.length === 0) return [];
    const rows = await db.schedule_shifts.findMany({
      where: {
        employee_id: { in: [...query.employee_ids] },
        ...(query.branch_id === undefined ? {} : { branch_id: query.branch_id }),
        shift_date: {
          gte: new Date(`${query.from}T00:00:00.000Z`),
          lte: new Date(`${query.to}T00:00:00.000Z`),
        },
        archived_at: null,
      },
      orderBy: [{ shift_date: 'asc' }, { starts_at: 'asc' }, { id: 'asc' }],
      take: READ_ROW_CEILING + 1,
      select: {
        id: true,
        employee_id: true,
        branch_id: true,
        shift_date: true,
        starts_at: true,
        ends_at: true,
      },
    });
    return assertWithinCeiling(rows, 'ShiftsRepository.activeShifts').map((row) => ({
      ...row,
      shift_date: businessDateOf(row.shift_date),
    }));
  }

  /**
   * The employees and dates of the non-archived shifts whose `ends_at` lies in `(after, until]` — what the
   * 15-minute detection run looks at (add-attendance-records design D6: the 24-hour look-back). One query,
   * distinct pairs, by date and employee.
   */
  async endedBetween(
    db: Tx,
    window: { readonly after: Date; readonly until: Date },
  ): Promise<{ employee_id: string; shift_date: string }[]> {
    const rows = await db.schedule_shifts.findMany({
      where: { archived_at: null, ends_at: { gt: window.after, lte: window.until } },
      distinct: ['employee_id', 'shift_date'],
      orderBy: [{ shift_date: 'asc' }, { employee_id: 'asc' }],
      take: READ_ROW_CEILING + 1,
      select: { employee_id: true, shift_date: true },
    });
    return assertWithinCeiling(rows, 'ShiftsRepository.endedBetween').map((row) => ({
      employee_id: row.employee_id,
      shift_date: businessDateOf(row.shift_date),
    }));
  }

  /**
   * The non-archived shifts dated `from` … `to` for the roster reads (design D7 — one query): of one
   * employee, of one branch, of a list of branches, or of every branch (`branch_ids` absent), by date,
   * start and the employee's code. `activeShifts` cannot serve it: it needs an employee list and leaves
   * out `source`, `schedule_pattern_id` and `updated_at`.
   */
  async rosterShifts(
    db: Tx,
    query: {
      readonly employee_id?: string;
      readonly branch_ids?: readonly string[];
      readonly from: string;
      readonly to: string;
    },
  ): Promise<RosterShiftRow[]> {
    if (query.branch_ids?.length === 0) return [];
    const rows = await db.schedule_shifts.findMany({
      where: {
        ...(query.employee_id === undefined ? {} : { employee_id: query.employee_id }),
        ...(query.branch_ids === undefined ? {} : { branch_id: { in: [...query.branch_ids] } }),
        shift_date: {
          gte: new Date(`${query.from}T00:00:00.000Z`),
          lte: new Date(`${query.to}T00:00:00.000Z`),
        },
        archived_at: null,
      },
      orderBy: [
        { shift_date: 'asc' },
        { starts_at: 'asc' },
        { employees: { employee_code: 'asc' } },
        { id: 'asc' },
      ],
      take: READ_ROW_CEILING + 1,
      select: {
        id: true,
        employee_id: true,
        branch_id: true,
        shift_date: true,
        starts_at: true,
        ends_at: true,
        source: true,
        schedule_pattern_id: true,
        updated_at: true,
      },
    });
    return assertWithinCeiling(rows, 'ShiftsRepository.rosterShifts').map((row) => ({
      ...row,
      shift_date: businessDateOf(row.shift_date),
    }));
  }

  // The website's read (add-website-management design D1 · D8 · P8.WEB.09).
  /** The shifts of `employeeIds` on the business date `date` at public ACTIVE branches, by start. */
  async publicBranchShifts(
    db: Tx,
    employeeIds: readonly string[],
    date: string,
  ): Promise<ShiftBranchRow[]> {
    const rows = await db.schedule_shifts.findMany({
      where: {
        employee_id: { in: [...employeeIds] },
        shift_date: new Date(`${date}T00:00:00.000Z`),
        archived_at: null,
        branches: { is_public: true, status: BranchStatus.ACTIVE },
      },
      orderBy: [{ starts_at: 'asc' }, { id: 'asc' }],
      take: READ_ROW_CEILING + 1,
      select: {
        employee_id: true,
        starts_at: true,
        ends_at: true,
        branches: { select: { id: true, code: true, name_mm: true, name_en: true } },
      },
    });
    return assertWithinCeiling(rows, 'TodayShifts.branchesOf').map((row) => ({
      employee_id: row.employee_id,
      starts_at: row.starts_at,
      ends_at: row.ends_at,
      branch: row.branches,
    }));
  }
}
