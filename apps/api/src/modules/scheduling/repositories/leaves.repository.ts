import { Injectable } from '@nestjs/common';
import { type BusinessDate, DayPortion, LeaveStatus, businessDateOf, codeOf } from '@point/shared';
import { z } from 'zod';

import { Prisma } from '../../../generated/prisma/client.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { READ_ROW_CEILING, assertWithinCeiling } from '../../../common/limits.js';

// Reads of `leaves` for the roster and the conflicts list (add-schedule-roster design D1 · D5 · D9 — the
// name `add-leave-requests` D1 gives it; created here because #32 has not merged). The module `leave`
// writes the rows; `scheduling` only reads them.

/** A leave as the schedule reads it: dates as Myanmar calendar dates. */
export interface LeaveRow {
  readonly id: string;
  readonly employee_id: string;
  readonly leave_type_id: string;
  readonly start_date: BusinessDate;
  readonly end_date: BusinessDate;
  readonly day_portion: number;
  readonly status: number;
}

const dayOf = (date: string): Date => new Date(`${date}T00:00:00Z`);

// add-leave-requests (design D1) adds the reads of one leave and the keyset page of the two lists (design D8):
// one leave by id and the keyset page of the two lists (design D8). Each row carries the names of its type,
// so a leave of an archived type still shows them (LR6 · API-DATA-05); the employee's names come from
// `PeopleDirectory`. The writes (create, edit, decide, cancel) are raw SQL, so a refusal of the EXCLUDE `leaves_no_overlap` (SQLSTATE 23P01)
// reaches the one error mapper with the driver's code (`isLeaveOverlap`). Every instant is the caller's clock.

const rowSchema = z.object({
  id: z.uuid(),
  employee_id: z.uuid(),
  leave_type_id: z.uuid(),
  start_date: z.string(),
  end_date: z.string(),
  day_portion: codeOf(DayPortion),
  status: codeOf(LeaveStatus),
  reason: z.string().nullable(),
  requested_by_user_id: z.uuid(),
  decided_by_user_id: z.uuid().nullable(),
  decided_at: z.date().nullable(),
  decision_note: z.string().nullable(),
  cancelled_by_user_id: z.uuid().nullable(),
  cancelled_at: z.date().nullable(),
  created_at: z.date(),
  updated_at: z.date(),
  type_name_mm: z.string(),
  type_name_en: z.string().nullable(),
  type_is_paid: z.boolean(),
});

/** One leave as the repository reads it: dates as `YYYY-MM-DD`, instants as `Date`. */
export type LeaveDetailRow = z.infer<typeof rowSchema>;

/** A new PENDING leave (design D5): the employee, the type, the dates, the portion and who asked. */
export interface LeaveInsert {
  readonly id: string;
  readonly employee_id: string;
  readonly leave_type_id: string;
  readonly start_date: string;
  readonly end_date: string;
  readonly day_portion: number;
  readonly reason: string | null;
  readonly requested_by_user_id: string;
  readonly at: Date;
}

/** The members an edit writes, all of them: the stored row merged with the body (design D5). */
export interface LeaveMembers {
  readonly leave_type_id: string;
  readonly start_date: string;
  readonly end_date: string;
  readonly day_portion: number;
  readonly reason: string | null;
}

/** The filters of a page; `null` = no filter. An empty `employee_ids` list matches nothing. */
export interface LeavePageFilter {
  readonly employee_ids: readonly string[] | null;
  readonly statuses: readonly number[] | null;
  readonly from: string | null;
  readonly to: string | null;
  /** The id of the last row of the previous page (the cursor of API-DATA-08). */
  readonly after: string | null;
  readonly limit: number;
}

const COLUMNS = Prisma.sql`l.id, l.employee_id, l.leave_type_id,
  to_char(l.start_date, 'YYYY-MM-DD') AS start_date, to_char(l.end_date, 'YYYY-MM-DD') AS end_date,
  l.day_portion, l.status, l.reason, l.requested_by_user_id, l.decided_by_user_id, l.decided_at,
  l.decision_note, l.cancelled_by_user_id, l.cancelled_at, l.created_at, l.updated_at,
  t.name_mm AS type_name_mm, t.name_en AS type_name_en, t.is_paid AS type_is_paid`;

@Injectable()
export class LeavesRepository {
  /**
   * The leaves of `employee_ids` overlapping `from` … `to` (both inclusive) with a status in `statuses`
   * (PENDING and APPROVED by default; a rejected or cancelled leave is never read), ordered by start date,
   * employee, id. Bounded by the ceiling.
   */
  async blocksFor(
    db: Tx,
    query: {
      readonly employee_ids: readonly string[];
      readonly from: string;
      readonly to: string;
      readonly statuses?: readonly number[];
    },
  ): Promise<LeaveRow[]> {
    if (query.employee_ids.length === 0) return [];
    const rows = await db.leaves.findMany({
      where: {
        employee_id: { in: [...query.employee_ids] },
        status: { in: [...(query.statuses ?? [LeaveStatus.PENDING, LeaveStatus.APPROVED])] },
        start_date: { lte: dayOf(query.to) },
        end_date: { gte: dayOf(query.from) },
      },
      orderBy: [{ start_date: 'asc' }, { employee_id: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        employee_id: true,
        leave_type_id: true,
        start_date: true,
        end_date: true,
        day_portion: true,
        status: true,
      },
      take: READ_ROW_CEILING + 1,
    });
    return assertWithinCeiling(rows, 'LeavesRepository.blocksFor').map((row) => ({
      ...row,
      start_date: businessDateOf(row.start_date),
      end_date: businessDateOf(row.end_date),
    }));
  }

  /** The status of each leave among `ids` (any status) — a LEAVE exception checks that its leave still stands. */
  async statusesOf(db: Tx, ids: readonly string[]): Promise<Map<string, number>> {
    if (ids.length === 0) return new Map();
    const rows = await db.leaves.findMany({
      where: { id: { in: [...ids] } },
      select: { id: true, status: true },
      take: ids.length,
    });
    return new Map(rows.map((row) => [row.id, row.status]));
  }

  /** The employee, status and dates of a leave (a LEAVE resolution checks that it covers the exception's date). */
  async coverOf(
    db: Tx,
    id: string,
  ): Promise<{ employee_id: string; status: number; start_date: string; end_date: string } | null> {
    const row = await db.leaves.findUnique({
      where: { id },
      select: { employee_id: true, status: true, start_date: true, end_date: true },
    });
    return row === null
      ? null
      : {
          ...row,
          start_date: businessDateOf(row.start_date),
          end_date: businessDateOf(row.end_date),
        };
  }

  /**
   * How many leaves of the employees have one of the statuses (add-dashboards design D2 — the leave card, the
   * approval count and *My day*'s own pending requests); 0 for no employee.
   */
  async countByStatus(
    db: Tx,
    employeeIds: readonly string[],
    statuses: readonly number[],
  ): Promise<number> {
    if (employeeIds.length === 0) return 0;
    return db.leaves.count({
      where: { employee_id: { in: [...employeeIds] }, status: { in: [...statuses] } },
    });
  }

  /** One leave with its type's names; null when there is none. */
  async findById(db: Tx, id: string): Promise<LeaveDetailRow | null> {
    const rows = await db.$queryRaw<unknown[]>`
      SELECT ${COLUMNS} FROM leaves l JOIN leave_types t ON t.id = l.leave_type_id
      WHERE l.id = ${id}::uuid`;
    return rows.length === 0 ? null : rowSchema.parse(rows[0]);
  }

  /**
   * A page in the one order of the lists — `start_date` descending, `created_at` descending, `id` — with
   * one row more than `limit` so the caller sees whether another page follows. `from` / `to` keep the leaves
   * that overlap the range, both ends inclusive.
   */
  async page(db: Tx, filter: LeavePageFilter): Promise<LeaveDetailRow[]> {
    const employees = filter.employee_ids === null ? null : [...filter.employee_ids];
    const statuses = filter.statuses === null ? null : [...filter.statuses];
    const rows = await db.$queryRaw<unknown[]>`
      SELECT ${COLUMNS} FROM leaves l JOIN leave_types t ON t.id = l.leave_type_id
      WHERE (${employees}::uuid[] IS NULL OR l.employee_id = ANY(${employees}::uuid[]))
        AND (${statuses}::smallint[] IS NULL OR l.status = ANY(${statuses}::smallint[]))
        AND (${filter.from}::date IS NULL OR l.end_date >= ${filter.from}::date)
        AND (${filter.to}::date IS NULL OR l.start_date <= ${filter.to}::date)
        AND (${filter.after}::uuid IS NULL OR EXISTS (
          SELECT 1 FROM leaves c WHERE c.id = ${filter.after}::uuid AND (
            l.start_date < c.start_date
            OR (l.start_date = c.start_date AND (l.created_at < c.created_at
              OR (l.created_at = c.created_at AND l.id > c.id))))))
      ORDER BY l.start_date DESC, l.created_at DESC, l.id
      LIMIT ${filter.limit + 1}`;
    return rows.map((row) => rowSchema.parse(row));
  }

  /**
   * One leave with its type's names, locked `FOR UPDATE OF l` — the leave row only: the type row of the join is
   * never locked here, so the order payroll → type `FOR SHARE` → leave `FOR UPDATE` of design D5 holds.
   */
  async lockById(tx: Tx, id: string): Promise<LeaveDetailRow | null> {
    const rows = await tx.$queryRaw<unknown[]>`
      SELECT ${COLUMNS} FROM leaves l JOIN leave_types t ON t.id = l.leave_type_id
      WHERE l.id = ${id}::uuid FOR UPDATE OF l`;
    return rows.length === 0 ? null : rowSchema.parse(rows[0]);
  }

  /**
   * `pg_advisory_xact_lock(hashtextextended('leave:' || employee_id, 0))`, held to commit: every write that
   * runs the EXCLUDE `leaves_no_overlap` (an insert, a date edit, an approval) takes it first. The
   * constraint inserts its tuple and then checks for a conflict, so two overlapping writes in flight each
   * wait for the other and PostgreSQL ends one with 40P01 (deadlock detected) — a 500. Serialised, the
   * second reaches the constraint after the first committed and gets the 23P01 that answers 409.
   */
  private async lockEmployee(tx: Tx, employeeId: string): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`leave:${employeeId}`}, 0))`;
  }

  /** The same lock for a write that knows only the leave's id; no row (a missing leave) takes none. */
  private async lockEmployeeOf(tx: Tx, id: string): Promise<void> {
    await tx.$executeRaw`
      SELECT pg_advisory_xact_lock(hashtextextended('leave:' || employee_id::text, 0))
      FROM leaves WHERE id = ${id}::uuid`;
  }

  /**
   * A PENDING leave. The EXCLUDE `leaves_no_overlap` refuses a half-day unit another PENDING or APPROVED leave
   * of the employee holds (SQLSTATE 23P01 → 409 `leave_overlap`, the last word under concurrent requests).
   */
  async insert(tx: Tx, row: LeaveInsert): Promise<void> {
    await this.lockEmployee(tx, row.employee_id);
    await tx.$executeRaw`
      INSERT INTO leaves (id, employee_id, leave_type_id, start_date, end_date, day_portion, status, reason,
                          requested_by_user_id, created_at, updated_at)
      VALUES (${row.id}::uuid, ${row.employee_id}::uuid, ${row.leave_type_id}::uuid, ${row.start_date}::date,
              ${row.end_date}::date, ${row.day_portion}, ${LeaveStatus.PENDING}, ${row.reason},
              ${row.requested_by_user_id}::uuid, ${row.at}, ${row.at})`;
  }

  /** The editable members of a leave, `updated_at` = `at` (a 23P01 here is the same 409 as an insert). */
  async updateMembers(tx: Tx, id: string, members: LeaveMembers, at: Date): Promise<void> {
    await this.lockEmployeeOf(tx, id);
    await tx.$executeRaw`
      UPDATE leaves
      SET leave_type_id = ${members.leave_type_id}::uuid, start_date = ${members.start_date}::date,
          end_date = ${members.end_date}::date, day_portion = ${members.day_portion},
          reason = ${members.reason}, updated_at = ${at}
      WHERE id = ${id}::uuid`;
  }

  /** APPROVED or REJECTED by `decided_by_user_id` at `at` (the instant is also `updated_at`). */
  async decide(
    tx: Tx,
    id: string,
    row: {
      readonly status: number;
      readonly decided_by_user_id: string;
      readonly decision_note: string | null;
      readonly at: Date;
    },
  ): Promise<void> {
    await this.lockEmployeeOf(tx, id);
    await tx.$executeRaw`
      UPDATE leaves
      SET status = ${row.status}, decided_by_user_id = ${row.decided_by_user_id}::uuid, decided_at = ${row.at},
          decision_note = ${row.decision_note}, updated_at = ${row.at}
      WHERE id = ${id}::uuid`;
  }

  /** CANCELLED by `cancelled_by_user_id` at `at` (the instant is also `updated_at`). */
  async cancel(
    tx: Tx,
    id: string,
    row: { readonly cancelled_by_user_id: string; readonly at: Date },
  ): Promise<void> {
    await tx.$executeRaw`
      UPDATE leaves
      SET status = ${LeaveStatus.CANCELLED}, cancelled_by_user_id = ${row.cancelled_by_user_id}::uuid,
          cancelled_at = ${row.at}, updated_at = ${row.at}
      WHERE id = ${id}::uuid`;
  }
}
