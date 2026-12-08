import { Injectable } from '@nestjs/common';
import {
  BookingChannel,
  BookingStatus,
  type CustomerQuery,
  LocationType,
  codeOf,
} from '@point/shared';
import { z } from 'zod';

import { type ReadScope } from '../../../common/access/read-scope.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { Prisma } from '../../../generated/prisma/client.js';
import type { BookingListPosition } from '../bookings/booking-list-cursor.js';
import { bookingNameOrPhone } from './booking-name-or-phone.js';

// The reads of P3.BKG.01 (add-booking-list design D4 · CG-DB-09): one page query, one count and one items query
// per page. The booking module reads its own tables (`bookings`, `booking_items`, `services`, `customers`) and
// writes none; no lock. Raw SQL with every value bound; the search predicate is the one `add-global-search` shares.

/** What the list keeps; every member but the range and the scope is optional. */
export interface BookingListFilter {
  readonly scope: ReadScope;
  readonly from: string;
  readonly to: string;
  readonly branch_id?: string;
  readonly employee_id?: string;
  readonly customer_id?: string;
  readonly status?: readonly number[];
  readonly channel?: readonly number[];
  readonly location_type?: readonly number[];
  readonly search: CustomerQuery | null;
}

const rowSchema = z.object({
  id: z.uuid(),
  branch_id: z.uuid(),
  business_date: z.string(),
  starts_at: z.date(),
  ends_at: z.date(),
  customer_id: z.uuid(),
  customer_name: z.string(),
  booked_employee_id: z.uuid(),
  channel: codeOf(BookingChannel),
  location_type: codeOf(LocationType),
  status: codeOf(BookingStatus),
  transport_fee_amount: z.bigint().nullable(),
});

export type BookingListRow = z.infer<typeof rowSchema>;

/** One booked service of a page's bookings, in `sort_order`. */
export interface BookingListItemRow {
  readonly booking_id: string;
  readonly unit_price_amount: bigint;
  readonly name_mm: string;
  readonly name_en: string | null;
}

const FROM = Prisma.sql`FROM bookings b JOIN customers c ON c.id = b.customer_id`;

function codes(column: Prisma.Sql, values: readonly number[] | undefined): Prisma.Sql {
  return values === undefined
    ? Prisma.empty
    : Prisma.sql`AND ${column} = ANY(${[...values]}::int[])`;
}

/** The base WHERE of design D4: the scope first, then the range and the filters, then the search. */
function whereOf(filter: BookingListFilter): Prisma.Sql {
  const scope =
    filter.scope === 'all'
      ? Prisma.sql`TRUE`
      : Prisma.sql`b.branch_id = ANY(${[...filter.scope]}::uuid[])`;
  return Prisma.sql`WHERE ${scope}
    AND b.business_date BETWEEN ${filter.from}::date AND ${filter.to}::date
    ${filter.branch_id === undefined ? Prisma.empty : Prisma.sql`AND b.branch_id = ${filter.branch_id}::uuid`}
    ${filter.employee_id === undefined ? Prisma.empty : Prisma.sql`AND b.booked_employee_id = ${filter.employee_id}::uuid`}
    ${filter.customer_id === undefined ? Prisma.empty : Prisma.sql`AND b.customer_id = ${filter.customer_id}::uuid`}
    ${codes(Prisma.sql`b.status`, filter.status)}
    ${codes(Prisma.sql`b.channel`, filter.channel)}
    ${codes(Prisma.sql`b.location_type`, filter.location_type)}
    ${filter.search === null ? Prisma.empty : Prisma.sql`AND ${bookingNameOrPhone(filter.search)}`}`;
}

@Injectable()
export class BookingListRepository {
  /** `take` rows (the caller asks for `limit + 1`) in `starts_at, id` order, after the cursor's position. */
  async page(
    db: Tx,
    filter: BookingListFilter,
    descending: boolean,
    after: BookingListPosition | null,
    take: number,
  ): Promise<BookingListRow[]> {
    const order = descending
      ? Prisma.sql`b.starts_at DESC, b.id DESC`
      : Prisma.sql`b.starts_at, b.id`;
    const keyset =
      after === null
        ? Prisma.empty
        : Prisma.sql`AND (b.starts_at, b.id) ${Prisma.raw(descending ? '<' : '>')}
            (${after.starts_at}::timestamptz, ${after.id}::uuid)`;
    const rows = await db.$queryRaw<unknown[]>`
      SELECT b.id, b.branch_id, b.business_date::text AS business_date, b.starts_at, b.ends_at,
        b.customer_id, b.customer_name, b.booked_employee_id, b.channel, b.location_type, b.status,
        b.transport_fee_amount
      ${FROM} ${whereOf(filter)} ${keyset}
      ORDER BY ${order}
      LIMIT ${take}`;
    return rows.map((row) => rowSchema.parse(row));
  }

  /** `total` — the bookings the filter matches, whatever the page. */
  async count(db: Tx, filter: BookingListFilter): Promise<number> {
    const rows = await db.$queryRaw<
      unknown[]
    >`SELECT count(*)::int AS total ${FROM} ${whereOf(filter)}`;
    return z.object({ total: z.int() }).parse(rows[0]).total;
  }

  /** The booked services of the page's bookings, by booking then `sort_order` (one query for the page). */
  async items(db: Tx, bookingIds: readonly string[]): Promise<BookingListItemRow[]> {
    if (bookingIds.length === 0) return [];
    const rows = await db.booking_items.findMany({
      where: { booking_id: { in: [...bookingIds] } },
      orderBy: [{ booking_id: 'asc' }, { sort_order: 'asc' }],
      select: {
        booking_id: true,
        unit_price_amount: true,
        services: { select: { name_mm: true, name_en: true } },
      },
    });
    return rows.map((row) => ({
      booking_id: row.booking_id,
      unit_price_amount: row.unit_price_amount,
      name_mm: row.services.name_mm,
      name_en: row.services.name_en,
    }));
  }
}
