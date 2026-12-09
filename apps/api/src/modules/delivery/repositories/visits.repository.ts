import { Injectable } from '@nestjs/common';
import { type CustomerQuery, ErrorCode, LocationType, VisitStatus } from '@point/shared';
import { z } from 'zod';

import type { ReadScope } from '../../../common/access/read-scope.js';
import { isVisitOnePerBooking } from '../../../common/database/errors.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { READ_ROW_CEILING, assertWithinCeiling } from '../../../common/limits.js';
import { Prisma } from '../../../generated/prisma/client.js';

// The visits table (Part 4 — the delivery module owns it).

export interface VisitRow {
  readonly id: string;
  readonly client_request_id: string;
  readonly branch_id: string;
  readonly booking_id: string | null;
  readonly performed_by_employee_id: string;
  readonly performer_change_reason: string | null;
  readonly proxy_reason: number | null;
  readonly location_type: number;
  readonly home_address: string | null;
  readonly status: number;
  readonly started_at: Date;
  readonly started_by_user_id: string;
  readonly completed_at: Date | null;
  readonly completed_by_user_id: string | null;
  readonly finished_at: Date | null;
  readonly incomplete_reason: string | null;
  readonly incomplete_at: Date | null;
  readonly incomplete_by_user_id: string | null;
  readonly is_late_entry: boolean;
  readonly late_entry_reason: number | null;
  readonly late_entry_note: string | null;
  readonly business_date: Date;
  readonly created_at: Date;
  readonly updated_at: Date;
}

const VISIT = {
  id: true,
  client_request_id: true,
  branch_id: true,
  booking_id: true,
  performed_by_employee_id: true,
  performer_change_reason: true,
  proxy_reason: true,
  location_type: true,
  home_address: true,
  status: true,
  started_at: true,
  started_by_user_id: true,
  completed_at: true,
  completed_by_user_id: true,
  finished_at: true,
  incomplete_reason: true,
  incomplete_at: true,
  incomplete_by_user_id: true,
  is_late_entry: true,
  late_entry_reason: true,
  late_entry_note: true,
  business_date: true,
  created_at: true,
  updated_at: true,
} as const;

const day = (date: string): Date => new Date(`${date}T00:00:00Z`);

/** The filters of P4.VIS.01 (design D2), every one optional and AND-ed; the dates are business dates. */
export interface VisitListFilter {
  readonly scope: ReadScope;
  readonly from: string;
  readonly to: string;
  readonly branch_id?: string | undefined;
  readonly performed_by_employee_id?: string | undefined;
  readonly status?: readonly number[] | undefined;
  readonly is_late_entry?: boolean | undefined;
  readonly proxy?: boolean | undefined;
  readonly location_type?: number | undefined;
  readonly booking_id?: string | undefined;
  readonly awaiting_payment?: boolean | undefined;
  /** The trimmed `q` and how it reads (a receipt number always; a phone or a name by its shape). */
  readonly search?: { readonly text: string; readonly query: CustomerQuery } | undefined;
}

/** The place after which a page continues: `started_at` as PostgreSQL prints it, and the id. */
export interface VisitListPosition {
  readonly started_key: string;
  readonly id: string;
}

const listRowSchema = z.object({
  id: z.string(),
  branch_id: z.string(),
  business_date: z.date(),
  status: z.number().int(),
  performed_by_employee_id: z.string(),
  started_by_user_id: z.string(),
  booking_id: z.string().nullable(),
  customer_name: z.string().nullable(),
  services_label_mm: z.string().nullable(),
  services_label_en: z.string().nullable(),
  started_at: z.date(),
  completed_at: z.date().nullable(),
  finished_at: z.date().nullable(),
  sale_id: z.string(),
  sale_status: z.number().int(),
  total_amount: z.bigint(),
  receipt_number: z.string().nullable(),
  is_late_entry: z.boolean(),
  proxy_reason: z.number().int().nullable(),
  location_type: z.number().int(),
  started_key: z.string(),
});
export type VisitListRow = z.infer<typeof listRowSchema>;

const FROM_VISITS = Prisma.sql`
  FROM visits v JOIN sales s ON s.visit_id = v.id
    LEFT JOIN customers c ON c.id = s.customer_id
    LEFT JOIN bookings bk ON bk.id = v.booking_id`;

/** The WHERE of the list and the count (D2): the scope is in the same clause as every filter. */
function whereOf(filter: VisitListFilter): Prisma.Sql {
  const parts: Prisma.Sql[] = [
    Prisma.sql`v.business_date BETWEEN ${filter.from}::date AND ${filter.to}::date`,
  ];
  if (filter.scope !== 'all') {
    parts.push(Prisma.sql`v.branch_id = ANY(${[...filter.scope]}::uuid[])`);
  }
  if (filter.branch_id !== undefined) {
    parts.push(Prisma.sql`v.branch_id = ${filter.branch_id}::uuid`);
  }
  if (filter.performed_by_employee_id !== undefined) {
    parts.push(Prisma.sql`v.performed_by_employee_id = ${filter.performed_by_employee_id}::uuid`);
  }
  if (filter.status !== undefined) {
    parts.push(Prisma.sql`v.status = ANY(${[...filter.status]}::smallint[])`);
  }
  if (filter.is_late_entry !== undefined) {
    parts.push(Prisma.sql`v.is_late_entry = ${filter.is_late_entry}`);
  }
  if (filter.proxy !== undefined) {
    parts.push(Prisma.sql`(v.proxy_reason IS NOT NULL) = ${filter.proxy}`);
  }
  if (filter.location_type !== undefined) {
    parts.push(Prisma.sql`v.location_type = ${filter.location_type}`);
  }
  if (filter.booking_id !== undefined) {
    parts.push(Prisma.sql`v.booking_id = ${filter.booking_id}::uuid`);
  }
  if (filter.awaiting_payment !== undefined) {
    parts.push(Prisma.sql`(v.status = 2 AND s.status = 1) = ${filter.awaiting_payment}`);
  }
  if (filter.search !== undefined) parts.push(searchOf(filter.search.text, filter.search.query));
  return Prisma.sql`WHERE ${Prisma.join(parts, ' AND ')}`;
}

/** The receipt number, or the phone digits of the sale's customer, or a name (VL1); LIKE signs are literal. */
function searchOf(text: string, query: CustomerQuery): Prisma.Sql {
  const byReceipt = Prisma.sql`upper(s.receipt_number) = upper(${text})`;
  if (query.kind === 'phone') {
    const phones = query.digits.map(
      (digits) => Prisma.sql`c.phone_normalized LIKE ${`%${digits}%`}`,
    );
    return Prisma.sql`(${byReceipt} OR ${Prisma.join(phones, ' OR ')})`;
  }
  const pattern = `%${query.pattern}%`;
  return Prisma.sql`(${byReceipt} OR c.name ILIKE ${pattern} OR bk.customer_name ILIKE ${pattern})`;
}

/** A visit that keeps its performer busy, with the id of its sale (null for a booking-origin visit's missing sale). */
export interface InProgressRow {
  readonly performed_by_employee_id: string;
  readonly branch_id: string;
  readonly booking_id: string | null;
  readonly location_type: number;
  readonly started_at: Date;
  readonly business_date: Date;
  readonly sale_id: string | null;
}

@Injectable()
export class VisitsRepository {
  /**
   * The visits of the employees at any branch with status STARTED, `completed_at` null, no late entry and
   * `started_at` not after `now` (add-availability-lookup design D4 queries 11 – 14), by start and id.
   */
  async inProgress(
    db: Tx,
    query: { employee_ids: readonly string[]; now: Date },
  ): Promise<InProgressRow[]> {
    if (query.employee_ids.length === 0) return [];
    const rows = await db.visits.findMany({
      where: {
        performed_by_employee_id: { in: [...query.employee_ids] },
        status: VisitStatus.STARTED,
        completed_at: null,
        is_late_entry: false,
        started_at: { lte: query.now },
      },
      orderBy: [{ started_at: 'asc' }, { id: 'asc' }],
      select: {
        performed_by_employee_id: true,
        branch_id: true,
        booking_id: true,
        location_type: true,
        started_at: true,
        business_date: true,
        sales: { select: { id: true } },
      },
      take: READ_ROW_CEILING + 1,
    });
    return assertWithinCeiling(rows, 'VisitsRepository.inProgress').map(({ sales, ...row }) => ({
      ...row,
      sale_id: sales?.id ?? null,
    }));
  }

  /**
   * A visit at the branch (status 1 STARTED), recorded by the caller (the performer, or a colleague with
   * `proxy_reason`). A walk-in passes `booking_id` null, `performer_change_reason` null, location 1 BRANCH and
   * no address; a booking visit takes the booking's id, location and address (add-booking-visit-start design
   * D2 step 7). A late entry (D-VIS-13) carries its reason and note, `started_at` from paper and `recorded_at`
   * = now, which is the row's created_at (the Visit DTO's `recorded_at`). A second visit for one booking hits
   * `visits_one_per_booking` and answers 409 `invalid_transition` (design D4).
   */
  async insertVisit(
    tx: Tx,
    row: {
      id: string;
      client_request_id: string;
      branch_id: string;
      booking_id: string | null;
      performed_by_employee_id: string;
      performer_change_reason: string | null;
      started_by_user_id: string;
      proxy_reason: number | null;
      location_type: number;
      home_address: string | null;
      started_at: Date;
      recorded_at: Date;
      business_date: string;
      late_entry: { reason: number; note: string | null } | null;
    },
  ): Promise<VisitRow> {
    try {
      return await tx.visits.create({
        data: {
          id: row.id,
          client_request_id: row.client_request_id,
          branch_id: row.branch_id,
          booking_id: row.booking_id,
          performed_by_employee_id: row.performed_by_employee_id,
          performer_change_reason: row.performer_change_reason,
          proxy_reason: row.proxy_reason,
          location_type: row.location_type,
          home_address: row.home_address,
          status: VisitStatus.STARTED,
          started_at: row.started_at,
          started_by_user_id: row.started_by_user_id,
          business_date: day(row.business_date),
          is_late_entry: row.late_entry !== null,
          late_entry_reason: row.late_entry?.reason ?? null,
          late_entry_note: row.late_entry?.note ?? null,
          created_at: row.recorded_at,
          updated_at: row.recorded_at,
        },
        select: VISIT,
      });
    } catch (error) {
      if (isVisitOnePerBooking(error))
        throw new ProblemException(ErrorCode.INVALID_TRANSITION, 409);
      throw error;
    }
  }

  /** The one visit of a booking (`visits_one_per_booking`), or null. */
  findByBookingId(db: Tx, bookingId: string): Promise<VisitRow | null> {
    return db.visits.findUnique({ where: { booking_id: bookingId }, select: VISIT });
  }

  /** The visit ids of the bookings (one query, `ANY`), for `Booking.visit_id` (add-booking-visit-start design D6). */
  async idsByBookingIds(db: Tx, bookingIds: readonly string[]): Promise<Map<string, string>> {
    const rows = await db.visits.findMany({
      where: { booking_id: { in: [...bookingIds] } },
      select: { id: true, booking_id: true },
      take: bookingIds.length,
    });
    const ids = new Map<string, string>();
    for (const row of rows) if (row.booking_id !== null) ids.set(row.booking_id, row.id);
    return ids;
  }

  find(db: Tx, id: string): Promise<VisitRow | null> {
    return db.visits.findUnique({ where: { id }, select: VISIT });
  }

  findMany(db: Tx, ids: readonly string[]): Promise<VisitRow[]> {
    return db.visits.findMany({ where: { id: { in: [...ids] } }, select: VISIT, take: ids.length });
  }

  findByClientRequestId(db: Tx, key: string): Promise<VisitRow | null> {
    return db.visits.findUnique({ where: { client_request_id: key }, select: VISIT });
  }

  async lockForUpdate(tx: Tx, id: string): Promise<VisitRow | null> {
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM visits WHERE id = ${id}::uuid FOR UPDATE`;
    return locked.length === 0 ? null : this.find(tx, id);
  }

  /** The performer's COMPLETED visit (its sale is OPEN until FINISH or INCOMPLETE), not a late entry. */
  awaitingPayment(db: Tx, employeeId: string): Promise<{ id: string } | null> {
    return db.visits.findFirst({
      where: {
        performed_by_employee_id: employeeId,
        status: VisitStatus.COMPLETED,
        is_late_entry: false,
      },
      orderBy: { completed_at: 'asc' },
      select: { id: true },
    });
  }

  /** `at` = the completion; `recordedAt` = now (earlier for a late entry's entered time). */
  async markCompleted(
    tx: Tx,
    id: string,
    at: Date,
    byUserId: string,
    recordedAt: Date = at,
  ): Promise<void> {
    await tx.visits.update({
      where: { id },
      data: {
        status: VisitStatus.COMPLETED,
        completed_at: at,
        completed_by_user_id: byUserId,
        updated_at: recordedAt,
      },
    });
  }

  async markIncomplete(
    tx: Tx,
    id: string,
    at: Date,
    byUserId: string,
    reason: string,
  ): Promise<void> {
    await tx.visits.update({
      where: { id },
      data: {
        status: VisitStatus.INCOMPLETE,
        incomplete_at: at,
        incomplete_by_user_id: byUserId,
        incomplete_reason: reason,
        updated_at: at,
      },
    });
  }

  async markFinished(tx: Tx, id: string, at: Date, recordedAt: Date): Promise<void> {
    await tx.visits.update({
      where: { id },
      data: { status: VisitStatus.FINISHED, finished_at: at, updated_at: recordedAt },
    });
  }

  /**
   * How many visits the employee performed that were FINISHED on a business date (add-dashboards design D2 — *My
   * day*'s "finished today"); the performer only, so a colleague's visit recorded by the employee is not counted.
   */
  finishedCount(db: Tx, employeeId: string, date: string): Promise<number> {
    return db.visits.count({
      where: {
        performed_by_employee_id: employeeId,
        status: VisitStatus.FINISHED,
        business_date: day(date),
      },
    });
  }

  /**
   * P4.VIS.02 — the visits the caller performed or recorded. Without filters: the open ones (1, 2,
   * any date) and today's FINISHED / INCOMPLETE ones; oldest first.
   */
  mine(
    db: Tx,
    who: { employee_id: string; user_id: string },
    filter: { statuses?: readonly number[]; date?: string; today: string },
  ): Promise<VisitRow[]> {
    const mineOnly = {
      OR: [{ performed_by_employee_id: who.employee_id }, { started_by_user_id: who.user_id }],
    };
    const where =
      filter.statuses === undefined && filter.date === undefined
        ? {
            AND: [
              mineOnly,
              {
                OR: [
                  { status: { in: [VisitStatus.STARTED, VisitStatus.COMPLETED] } },
                  {
                    status: { in: [VisitStatus.FINISHED, VisitStatus.INCOMPLETE] },
                    business_date: day(filter.today),
                  },
                ],
              },
            ],
          }
        : {
            AND: [
              mineOnly,
              ...(filter.statuses === undefined ? [] : [{ status: { in: [...filter.statuses] } }]),
              ...(filter.date === undefined ? [] : [{ business_date: day(filter.date) }]),
            ],
          };
    return db.visits.findMany({
      where,
      orderBy: [{ started_at: 'asc' }, { id: 'asc' }],
      select: VISIT,
    });
  }

  /**
   * P4.VIS.01 — one page of the list in `started_at, id` order (`take` rows: the caller asks for
   * `limit + 1`). The page is cut first and only then joined to the labels of its services, so the
   * lateral aggregates run for at most `take` rows (design D2 · CG-PERF-02). Raw SQL, parameters bound.
   */
  async listPage(
    db: Tx,
    filter: VisitListFilter,
    descending: boolean,
    after: VisitListPosition | undefined,
    take: number,
  ): Promise<VisitListRow[]> {
    const order = descending
      ? Prisma.sql`v.started_at DESC, v.id DESC`
      : Prisma.sql`v.started_at, v.id`;
    const outer = descending
      ? Prisma.sql`p.started_at DESC, p.id DESC`
      : Prisma.sql`p.started_at, p.id`;
    const keyset =
      after === undefined
        ? Prisma.empty
        : Prisma.sql`AND (v.started_at, v.id) ${Prisma.raw(descending ? '<' : '>')}
            (${after.started_key}::timestamptz, ${after.id}::uuid)`;
    const rows = await db.$queryRaw<unknown[]>`
      WITH p AS (
        SELECT v.id, v.branch_id, v.business_date, v.status, v.performed_by_employee_id,
          v.started_by_user_id, v.booking_id, coalesce(c.name, bk.customer_name) AS customer_name,
          v.started_at, v.completed_at, v.finished_at, s.id AS sale_id, s.status AS sale_status,
          s.total_amount::bigint AS total_amount, s.receipt_number, v.is_late_entry, v.proxy_reason,
          v.location_type, v.started_at::text AS started_key
        ${FROM_VISITS}
        ${whereOf(filter)} ${keyset}
        ORDER BY ${order}
        LIMIT ${take})
      SELECT p.*, l.services_label_mm, l.services_label_en
      FROM p LEFT JOIN LATERAL (
        SELECT string_agg(sv.name_mm, ', ' ORDER BY si.sort_order, si.id) AS services_label_mm,
          string_agg(coalesce(nullif(sv.name_en, ''), sv.name_mm), ', ' ORDER BY si.sort_order, si.id)
            AS services_label_en
        FROM sale_items si JOIN services sv ON sv.id = si.service_id
        WHERE si.sale_id = p.sale_id AND si.line_type = 1 AND si.removed_at IS NULL) l ON true
      ORDER BY ${outer}`;
    return rows.map((row) => listRowSchema.parse(row));
  }

  /** P4.VIS.01 `total` — the visits the filters match, whatever the page. */
  async count(db: Tx, filter: VisitListFilter): Promise<number> {
    const rows = await db.$queryRaw<unknown[]>`
      SELECT count(*)::int AS total ${FROM_VISITS} ${whereOf(filter)}`;
    return z.object({ total: z.number().int() }).parse(rows[0]).total;
  }

  /**
   * The visits of one business date at the branches of the scope that the employee performed or whose START the
   * employee's user recorded (P5.ATR.07 · D-ATT-06), by start time, then id; `take` rows.
   */
  async evidenceOf(
    db: Tx,
    key: {
      readonly employee_id: string;
      readonly user_id: string | null;
      readonly date: string;
      readonly scope: ReadScope;
      readonly take: number;
    },
  ): Promise<VisitRow[]> {
    return db.visits.findMany({
      where: {
        business_date: day(key.date),
        ...(key.scope === 'all' ? {} : { branch_id: { in: [...key.scope] } }),
        OR: [
          { performed_by_employee_id: key.employee_id },
          ...(key.user_id === null ? [] : [{ started_by_user_id: key.user_id }]),
        ],
      },
      orderBy: [{ started_at: 'asc' }, { id: 'asc' }],
      take: key.take,
      select: VISIT,
    });
  }
}
