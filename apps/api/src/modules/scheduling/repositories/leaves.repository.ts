import { Injectable } from '@nestjs/common';
<<<<<<< HEAD
import { DayPortion, LeaveStatus, codeOf } from '@point/shared';
import { z } from 'zod';

import { Prisma } from '../../../generated/prisma/client.js';
import type { Tx } from '../../../common/database/transaction-runner.js';

// The only writer of `leaves` (ADR-001 rule 1 · module map · add-leave-requests design D1). A2 holds the reads:
// one leave by id and the keyset page of the two lists (design D8). Each row carries the names of its type,
// so a leave of an archived type still shows them (LR6 · API-DATA-05); the employee's names come from
// `PeopleDirectory`. The writes (`insert`, `lockById`, `updateMembers`) come with A3 – A4.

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
export type LeaveRow = z.infer<typeof rowSchema>;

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
  /** One leave with its type's names; null when there is none. */
  async findById(db: Tx, id: string): Promise<LeaveRow | null> {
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
  async page(db: Tx, filter: LeavePageFilter): Promise<LeaveRow[]> {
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
=======
import { type BusinessDate, LeaveStatus, businessDateOf } from '@point/shared';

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
>>>>>>> feature/add-leave-requests/a1
  }
}
