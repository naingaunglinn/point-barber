import { Injectable } from '@nestjs/common';
import { BookingStatus } from '@point/shared';
import { z } from 'zod';

import type { ReadScope } from '../../../common/access/read-scope.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { READ_ROW_CEILING, assertWithinCeiling } from '../../../common/limits.js';

// The reads of the calendar feed (P3.BKG.02 · add-booking-calendar design D3 Q1 – Q3). Every query names its
// columns: no phone, no customer id, no home address or note and no `*_amount` column is ever selected
// (P3-RULE-11 · F-BK-19).

/** A booking as the feed draws it — the columns of `CalendarBooking` before redaction. */
export interface CalendarRow {
  readonly id: string;
  readonly branch_id: string;
  readonly booked_employee_id: string;
  readonly customer_name: string;
  readonly starts_at: Date;
  readonly ends_at: Date;
  readonly block_starts_at: Date;
  readonly block_ends_at: Date;
  readonly status: number;
  readonly channel: number;
  readonly location_type: number;
}

/** A service name of an item, in `sort_order`. */
export interface ItemService {
  readonly name_mm: string;
  readonly name_en: string | null;
}

const SELECT = {
  id: true,
  branch_id: true,
  booked_employee_id: true,
  customer_name: true,
  starts_at: true,
  ends_at: true,
  block_starts_at: true,
  block_ends_at: true,
  status: true,
  channel: true,
  location_type: true,
} as const;

/** Items of up to READ_ROW_CEILING bookings: at most five a booking before the read fails loudly. */
const ITEMS_CEILING = READ_ROW_CEILING * 5;

const BUSY = [BookingStatus.BOOKED, BookingStatus.STARTED, BookingStatus.COMPLETED];

const labelRowSchema = z.object({
  booking_id: z.uuid(),
  name_mm: z.string(),
  name_en: z.string().nullable(),
});

interface DateRange {
  readonly from: string;
  readonly to: string;
}

/** The business dates of the range as the `date` column takes them (D-PLT-15 — the column, never UTC maths). */
const businessDates = (range: DateRange) => ({
  gte: new Date(`${range.from}T00:00:00.000Z`),
  lte: new Date(`${range.to}T00:00:00.000Z`),
});

@Injectable()
export class CalendarRepository {
  /** Q1 of the branch view: the bookings at the branch, `employee_id` when sent; index `(branch_id, business_date)`. */
  async atBranch(
    db: Tx,
    query: DateRange & {
      readonly branch_id: string;
      readonly employee_id?: string;
      readonly include_cancelled: boolean;
    },
  ): Promise<CalendarRow[]> {
    const rows = await db.bookings.findMany({
      where: {
        branch_id: query.branch_id,
        business_date: businessDates(query),
        status: { in: query.include_cancelled ? [BookingStatus.CANCELLED, ...BUSY] : BUSY },
        ...(query.employee_id === undefined ? {} : { booked_employee_id: query.employee_id }),
      },
      select: SELECT,
      take: READ_ROW_CEILING + 1,
    });
    return assertWithinCeiling(rows, 'CalendarRepository.atBranch');
  }

  /** Q2: the busy time of the shown employees at the other branches — statuses 1 / 2 / 3 only (reading 4). */
  async elsewhere(
    db: Tx,
    query: DateRange & { readonly branch_id: string; readonly employee_ids: readonly string[] },
  ): Promise<CalendarRow[]> {
    if (query.employee_ids.length === 0) return [];
    const rows = await db.bookings.findMany({
      where: {
        booked_employee_id: { in: [...query.employee_ids] },
        branch_id: { not: query.branch_id },
        business_date: businessDates(query),
        status: { in: BUSY },
      },
      select: SELECT,
      take: READ_ROW_CEILING + 1,
    });
    return assertWithinCeiling(rows, 'CalendarRepository.elsewhere');
  }

  /**
   * Q1 of the barber view (`employee_id` alone): the employee's bookings at every branch with status 1 / 2 / 3, and
   * the cancelled ones at the branches of the read scope when asked (reading 4).
   */
  async ofEmployee(
    db: Tx,
    query: DateRange & {
      readonly employee_id: string;
      readonly include_cancelled: boolean;
      readonly scope: ReadScope;
    },
  ): Promise<CalendarRow[]> {
    const cancelledAt = query.scope === 'all' ? {} : { branch_id: { in: [...query.scope] } };
    const rows = await db.bookings.findMany({
      where: {
        booked_employee_id: query.employee_id,
        business_date: businessDates(query),
        OR: [
          { status: { in: BUSY } },
          ...(query.include_cancelled ? [{ status: BookingStatus.CANCELLED, ...cancelledAt }] : []),
        ],
      },
      select: SELECT,
      take: READ_ROW_CEILING + 1,
    });
    return assertWithinCeiling(rows, 'CalendarRepository.ofEmployee');
  }

  /** Q3: the service names of the bookings' items, by booking then `sort_order` (one join, one statement). */
  async serviceNames(db: Tx, bookingIds: readonly string[]): Promise<Map<string, ItemService[]>> {
    const byBooking = new Map<string, ItemService[]>();
    if (bookingIds.length === 0) return byBooking;
    const rows = await db.$queryRaw<unknown[]>`
      SELECT bi.booking_id, s.name_mm, s.name_en
      FROM booking_items bi
      JOIN services s ON s.id = bi.service_id
      WHERE bi.booking_id = ANY(${[...bookingIds]}::uuid[])
      ORDER BY bi.booking_id, bi.sort_order
      LIMIT ${ITEMS_CEILING + 1}`;
    const parsed = z.array(labelRowSchema).parse(rows);
    if (parsed.length > ITEMS_CEILING) {
      throw new Error(`CalendarRepository.serviceNames: more than ${ITEMS_CEILING} rows`);
    }
    for (const row of parsed) {
      const names = byBooking.get(row.booking_id) ?? [];
      names.push({ name_mm: row.name_mm, name_en: row.name_en });
      byBooking.set(row.booking_id, names);
    }
    return byBooking;
  }
}
