import { Injectable } from '@nestjs/common';
import { BookingStatus, CancelReasonSystemCode } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { Prisma } from '../../../generated/prisma/client.js';
import type { TableSpec } from '../../platform/index.js';

// The statements of report ⑨ Bookings & customers — booking members (add-reports-operations part C · design D5 ·
// P8.RPT.10 · P8-RULE-15 ⑨ · D-BKG-18 · OP4 / OP5 ★ · CG-DB-09): read-only, run inside the report's one REPEATABLE
// READ snapshot, a fixed number of statements whatever the data. Bookings are counted by `business_date` at the
// branches read, in every status. `audit_events` is read for the reschedule count (the ADR-015 read exception).

/** What every statement needs: the branches read, the period and the report's filters. */
export interface BookingsReportFilter {
  readonly branchIds: readonly string[];
  /** Business dates `YYYY-MM-DD`, both ends included. */
  readonly from: string;
  readonly to: string;
  readonly channel: number | undefined;
  readonly bookedEmployeeIds: readonly string[] | undefined;
  readonly locationType: number | undefined;
}

/** A named thing of a cell: `{ id, name_mm, name_en }`, or null when the join found none. */
export interface NamedCell {
  readonly id: string;
  readonly name_mm: string;
  readonly name_en: string | null;
}

export interface BookingTotals {
  readonly bookings: number;
  readonly online: number;
  readonly staff: number;
  readonly completed: number;
  readonly cancelled: number;
  readonly cancelled_customer: number;
  readonly cancelled_staff: number;
  readonly cancelled_system: number;
  readonly no_show: number;
  readonly reschedules: number;
}

export interface DayRow {
  readonly business_date: string;
  readonly bookings_count: number;
  readonly completed_count: number;
  readonly cancelled_count: number;
  readonly no_show_count: number;
}

export interface BarberRow {
  readonly employee: NamedCell;
  readonly bookings_count: number;
  readonly completed_count: number;
  readonly cancelled_count: number;
  readonly no_show_count: number;
}

export interface CancellationRow {
  readonly reason: NamedCell;
  readonly actor: number;
  readonly count: number;
}

/** `bookings.channel` (DB Part 3): 1 ONLINE · 2 STAFF. */
const ONLINE = 1;
const STAFF = 2;
/** `bookings.cancelled_by_actor`: 1 the customer's link · 2 staff · 3 the no-show timer. */
const BY_CUSTOMER = 1;
const BY_STAFF = 2;
const BY_SYSTEM = 3;

/** `{ id, name_mm, name_en }` of a joined alias, or null when the join found nothing. */
const cell = (alias: string): Prisma.Sql => {
  const a = Prisma.raw(alias);
  return Prisma.sql`CASE WHEN ${a}.id IS NULL THEN NULL ELSE jsonb_build_object('id', ${a}.id,
    'name_mm', ${a}.name_mm, 'name_en', ${a}.name_en) END`;
};

/** The bookings of the period at the branches read, for the filters (alias `b`). */
const bookingWhere = (f: BookingsReportFilter): Prisma.Sql => {
  const channel = f.channel === undefined ? Prisma.sql`TRUE` : Prisma.sql`b.channel = ${f.channel}`;
  const employees =
    f.bookedEmployeeIds === undefined || f.bookedEmployeeIds.length === 0
      ? Prisma.sql`TRUE`
      : Prisma.sql`b.booked_employee_id = ANY(${[...f.bookedEmployeeIds]}::uuid[])`;
  const location =
    f.locationType === undefined
      ? Prisma.sql`TRUE`
      : Prisma.sql`b.location_type = ${f.locationType}`;
  return Prisma.sql`b.branch_id = ANY(${[...f.branchIds]}::uuid[])
    AND b.business_date BETWEEN ${f.from}::date AND ${f.to}::date
    AND ${channel} AND ${employees} AND ${location}`;
};

/** A CANCELLED booking whose reason is the NO_SHOW row (owner CM2 — the customer statistics read it the same way). */
const NO_SHOW = Prisma.sql`(b.status = ${BookingStatus.CANCELLED}
  AND r.system_code = ${CancelReasonSystemCode.NO_SHOW})`;

@Injectable()
export class BookingsReportRepository {
  /** Every booking member of the summary in one statement: counts, the split by actor and the reschedules. */
  async totals(db: Tx, f: BookingsReportFilter): Promise<BookingTotals> {
    const rows = await db.$queryRaw<BookingTotals[]>`
      WITH counted AS (
        SELECT b.id, b.channel, b.status, b.cancelled_by_actor, ${NO_SHOW} AS no_show
        FROM bookings b LEFT JOIN booking_cancel_reasons r ON r.id = b.cancel_reason_id
        WHERE ${bookingWhere(f)}
      )
      SELECT count(*)::int AS bookings,
        (count(*) FILTER (WHERE channel = ${ONLINE}))::int AS online,
        (count(*) FILTER (WHERE channel = ${STAFF}))::int AS staff,
        (count(*) FILTER (WHERE status = ${BookingStatus.COMPLETED}))::int AS completed,
        (count(*) FILTER (WHERE status = ${BookingStatus.CANCELLED}))::int AS cancelled,
        (count(*) FILTER (WHERE status = ${BookingStatus.CANCELLED}
          AND cancelled_by_actor = ${BY_CUSTOMER}))::int AS cancelled_customer,
        (count(*) FILTER (WHERE status = ${BookingStatus.CANCELLED}
          AND cancelled_by_actor = ${BY_STAFF}))::int AS cancelled_staff,
        (count(*) FILTER (WHERE status = ${BookingStatus.CANCELLED}
          AND cancelled_by_actor = ${BY_SYSTEM}))::int AS cancelled_system,
        (count(*) FILTER (WHERE no_show))::int AS no_show,
        (SELECT count(*) FROM audit_events a
          WHERE a.action = 'booking.reschedule' AND a.entity_type = 'bookings'
            AND a.entity_id IN (SELECT id FROM counted))::int AS reschedules
      FROM counted`;
    const row = rows[0];
    if (row === undefined) throw new Error('bookings report: the totals statement returned no row');
    return row;
  }

  /** One row per business date that has a booking, oldest first. */
  byDay(db: Tx, f: BookingsReportFilter): Promise<DayRow[]> {
    return db.$queryRaw<DayRow[]>`
      SELECT to_char(b.business_date, 'YYYY-MM-DD') AS business_date, count(*)::int AS bookings_count,
        (count(*) FILTER (WHERE b.status = ${BookingStatus.COMPLETED}))::int AS completed_count,
        (count(*) FILTER (WHERE b.status = ${BookingStatus.CANCELLED}))::int AS cancelled_count,
        (count(*) FILTER (WHERE ${NO_SHOW}))::int AS no_show_count
      FROM bookings b LEFT JOIN booking_cancel_reasons r ON r.id = b.cancel_reason_id
      WHERE ${bookingWhere(f)}
      GROUP BY b.business_date ORDER BY b.business_date`;
  }

  /** One row per booked employee, the busiest first. */
  byBarber(db: Tx, f: BookingsReportFilter): Promise<BarberRow[]> {
    return db.$queryRaw<BarberRow[]>`
      SELECT ${cell('e')} AS employee, count(*)::int AS bookings_count,
        (count(*) FILTER (WHERE b.status = ${BookingStatus.COMPLETED}))::int AS completed_count,
        (count(*) FILTER (WHERE b.status = ${BookingStatus.CANCELLED}))::int AS cancelled_count,
        (count(*) FILTER (WHERE ${NO_SHOW}))::int AS no_show_count
      FROM bookings b
      JOIN employees e ON e.id = b.booked_employee_id
      LEFT JOIN booking_cancel_reasons r ON r.id = b.cancel_reason_id
      WHERE ${bookingWhere(f)}
      GROUP BY e.id, e.name_mm, e.name_en
      ORDER BY bookings_count DESC, e.name_mm COLLATE "my-x-icu", e.id`;
  }

  /** CANCELLED bookings by reason and actor. */
  cancellationsByReason(db: Tx, f: BookingsReportFilter): Promise<CancellationRow[]> {
    return db.$queryRaw<CancellationRow[]>`
      SELECT ${cell('r')} AS reason, b.cancelled_by_actor::int AS actor, count(*)::int AS count
      FROM bookings b JOIN booking_cancel_reasons r ON r.id = b.cancel_reason_id
      WHERE ${bookingWhere(f)} AND b.status = ${BookingStatus.CANCELLED}
      GROUP BY r.id, r.name_mm, r.name_en, b.cancelled_by_actor
      ORDER BY count DESC, r.name_mm COLLATE "my-x-icu", b.cancelled_by_actor`;
  }

  /**
   * `detail=bookings`: one row per counted booking, no customer member and no phone (P8-RULE-15 ⑨ · owner OP-S2 =
   * A). `total` = Σ item prices + the transport fee (P3-RULE-05); `reschedules` = its `booking.reschedule` rows.
   */
  detailSpec(f: BookingsReportFilter, columns: TableSpec['columns']): TableSpec {
    return {
      key: 'bookings',
      columns,
      source: Prisma.sql`
        SELECT b.id, to_char(b.business_date, 'YYYY-MM-DD') AS business_date, b.starts_at,
          ${cell('br')} AS branch, ${cell('e')} AS booked_employee, b.channel::int AS channel,
          b.location_type::int AS location_type, b.status::int AS status,
          (coalesce(items.price, 0) + coalesce(b.transport_fee_amount, 0))::bigint AS total,
          ${cell('r')} AS cancel_reason, b.cancelled_by_actor::int AS cancelled_by_actor,
          resched.n::int AS reschedules
        FROM bookings b
        JOIN branches br ON br.id = b.branch_id
        JOIN employees e ON e.id = b.booked_employee_id
        LEFT JOIN booking_cancel_reasons r ON r.id = b.cancel_reason_id
        LEFT JOIN LATERAL (SELECT sum(i.unit_price_amount) AS price FROM booking_items i
          WHERE i.booking_id = b.id) items ON TRUE
        LEFT JOIN LATERAL (SELECT count(*) AS n FROM audit_events a
          WHERE a.action = 'booking.reschedule' AND a.entity_type = 'bookings'
            AND a.entity_id = b.id) resched ON TRUE
        WHERE ${bookingWhere(f)}`,
      sorts: { starts_at: { column: 'starts_at', type: 'timestamptz' } },
      allowed: ['-starts_at', 'starts_at'],
    };
  }
}
