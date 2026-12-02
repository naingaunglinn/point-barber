import { Injectable } from '@nestjs/common';
import { BookingStatus, businessDateOf, type Mmk, moneyToWire } from '@point/shared';

import { PrismaService } from '../../../common/database/prisma.service.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { TransactionScope } from '../../../common/database/transaction-scope.js';
import type { BookedInRange, BookedRange } from '../reads/booking-reads.js';

// Reads of the bookings table (ADR-001 rule 1 — the booking module owns Part 3's bookings). The
// booking endpoints come with the Part 3 change; add-branch-management needs only the count below.

/** The unlocked pre-read of START. */
export interface BookingPeek {
  readonly id: string;
  readonly branch_id: string;
  readonly booked_employee_id: string;
  readonly business_date: string;
  readonly status: number;
  readonly updated_at: Date;
}

/** The locked booking START and the lifecycle read. */
export interface BookingRow extends BookingPeek {
  readonly customer_id: string;
  readonly location_type: number;
  readonly home_address: string | null;
  readonly transport_fee_amount: number | null;
}

/** One booked service, in whole MMK. */
export interface BookingItemRow {
  readonly id: string;
  readonly service_id: string;
  readonly service_variant_id: string | null;
  readonly unit_price_amount: number;
  readonly sort_order: number;
}

const PEEK = {
  id: true,
  branch_id: true,
  booked_employee_id: true,
  business_date: true,
  status: true,
  updated_at: true,
} as const;

const ROW = {
  ...PEEK,
  customer_id: true,
  location_type: true,
  home_address: true,
  transport_fee_amount: true,
} as const;

const ITEM = {
  id: true,
  service_id: true,
  service_variant_id: true,
  unit_price_amount: true,
  sort_order: true,
} as const;

/** Open bookings: 1 BOOKED or 2 STARTED (D-BKG-18 — Cancelled and Completed are final). */
const OPEN = [BookingStatus.BOOKED, BookingStatus.STARTED];

@Injectable()
export class BookingsRepository {
  constructor(private readonly prisma: PrismaService) {}

  private get db() {
    return TransactionScope.current()?.tx ?? this.prisma;
  }

  /** The business dates of the range as the `date` column takes them. */
  private where(range: BookedRange) {
    return {
      branch_id: range.branch_id,
      status: BookingStatus.BOOKED,
      business_date: {
        gte: new Date(`${range.from}T00:00:00.000Z`),
        lte: new Date(`${range.to}T00:00:00.000Z`),
      },
    };
  }

  /** BOOKED bookings with a business date in the range, by `starts_at` then id (D-BKG-18). */
  async bookedInRange(range: BookedRange & { readonly take: number }): Promise<BookedInRange[]> {
    const rows = await this.db.bookings.findMany({
      where: this.where(range),
      orderBy: [{ starts_at: 'asc' }, { id: 'asc' }],
      take: range.take,
      select: {
        id: true,
        starts_at: true,
        booked_employee_id: true,
        customer_name: true,
        customers: { select: { phone_normalized: true } },
      },
    });
    return rows.map((row) => ({
      booking_id: row.id,
      starts_at: row.starts_at,
      employee_id: row.booked_employee_id,
      customer_name: row.customer_name,
      // E.164, as stored (D-CUS-02 · proposal reading 8).
      customer_phone: row.customers.phone_normalized,
    }));
  }

  countBookedInRange(range: BookedRange): Promise<number> {
    return this.db.bookings.count({ where: this.where(range) });
  }

  /** The open bookings of a branch, whatever their date (P1-RULE-09 · proposal reading 2). */
  openAt(tx: Tx, branchId: string): Promise<number> {
    return tx.bookings.count({ where: { branch_id: branchId, status: { in: OPEN } } });
  }

  /** The BOOKED bookings of the employee on `dates` (add-schedule-patterns D8), by start. */
  async bookedOn(tx: Tx, employeeId: string, dates: readonly string[]): Promise<BookedBlockRow[]> {
    return tx.bookings.findMany({
      where: {
        booked_employee_id: employeeId,
        status: BookingStatus.BOOKED,
        business_date: { in: dates.map((date) => new Date(`${date}T00:00:00Z`)) },
      },
      orderBy: [{ starts_at: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        booked_employee_id: true,
        branch_id: true,
        status: true,
        business_date: true,
        starts_at: true,
        ends_at: true,
        block_starts_at: true,
        block_ends_at: true,
        customer_name: true,
      },
    });
  }
  /** One booking by id without a lock (the pre-read of START — add-booking-visit-start design D2 step 3). */
  async peek(db: Tx, id: string): Promise<BookingPeek | null> {
    const row = await db.bookings.findUnique({ where: { id }, select: PEEK });
    return row === null
      ? null
      : {
          id: row.id,
          branch_id: row.branch_id,
          booked_employee_id: row.booked_employee_id,
          business_date: businessDateOf(row.business_date),
          status: row.status,
          updated_at: row.updated_at,
        };
  }

  /** The booking locked `FOR UPDATE` until commit, whatever its status; null when there is none (design D1). */
  async lockRow(tx: Tx, id: string): Promise<BookingRow | null> {
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM bookings WHERE id = ${id}::uuid FOR UPDATE`;
    if (locked.length === 0) return null;
    const row = await tx.bookings.findUniqueOrThrow({ where: { id }, select: ROW });
    return {
      id: row.id,
      branch_id: row.branch_id,
      customer_id: row.customer_id,
      booked_employee_id: row.booked_employee_id,
      location_type: row.location_type,
      home_address: row.home_address,
      transport_fee_amount:
        row.transport_fee_amount === null ? null : moneyToWire(row.transport_fee_amount as Mmk),
      business_date: businessDateOf(row.business_date),
      status: row.status,
      updated_at: row.updated_at,
    };
  }

  /** The only UPDATE of `bookings.status` Part 4 makes (P3-RULE-09); the caller holds the row lock. */
  async setStatus(tx: Tx, id: string, status: number, at: Date): Promise<void> {
    await tx.bookings.update({ where: { id }, data: { status, updated_at: at } });
  }

  /** The items of a booking in `sort_order` (bounded by the booking's own items). */
  itemsOf(db: Tx, bookingId: string): Promise<BookingItemRow[]> {
    return db.booking_items
      .findMany({
        where: { booking_id: bookingId },
        orderBy: { sort_order: 'asc' },
        select: ITEM,
      })
      .then((rows) =>
        rows.map((row) => ({
          ...row,
          unit_price_amount: moneyToWire(row.unit_price_amount as Mmk),
        })),
      );
  }
}

/** The columns of one booking the schedule reads. */
export interface BookedBlockRow {
  readonly id: string;
  readonly booked_employee_id: string;
  readonly branch_id: string;
  readonly status: number;
  readonly business_date: Date;
  readonly starts_at: Date;
  readonly ends_at: Date;
  readonly block_starts_at: Date;
  readonly block_ends_at: Date;
  readonly customer_name: string;
}
