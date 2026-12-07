import { Injectable } from '@nestjs/common';
import { BookingStatus } from '@point/shared';

import { PrismaService } from '../../../common/database/prisma.service.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { READ_ROW_CEILING, assertWithinCeiling } from '../../../common/limits.js';
import { TransactionScope } from '../../../common/database/transaction-scope.js';
import type { BookedInRange, BookedRange } from '../reads/booking-reads.js';

// Reads of the bookings table (ADR-001 rule 1 — the booking module owns Part 3's bookings). The
// booking endpoints come with the Part 3 change; add-branch-management needs only the count below.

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

  /**
   * The employee's BOOKED bookings at the branch with a business date after `after` (a Myanmar calendar
   * date), by start then id, at most `take` (P1.EMP.08 · design D7).
   */
  bookedAfterAtBranch(
    tx: Tx,
    key: { employee_id: string; branch_id: string; after: string; take: number },
  ): Promise<{ id: string; starts_at: Date; customer_name: string }[]> {
    return tx.bookings.findMany({
      where: {
        booked_employee_id: key.employee_id,
        branch_id: key.branch_id,
        status: BookingStatus.BOOKED,
        business_date: { gt: new Date(`${key.after}T00:00:00Z`) },
      },
      orderBy: [{ starts_at: 'asc' }, { id: 'asc' }],
      take: key.take,
      select: { id: true, starts_at: true, customer_name: true },
    });
  }

  /**
   * The employee's BOOKED bookings starting strictly after `after`, by start then id, at most `take`
   * (P1.EMP.05 · design D7): the `LIMIT` is the named ceiling of the caller.
   */
  bookedStartingAfter(
    tx: Tx,
    key: { employee_id: string; after: Date; take: number },
  ): Promise<{ id: string; starts_at: Date; customer_name: string }[]> {
    return tx.bookings.findMany({
      where: {
        booked_employee_id: key.employee_id,
        status: BookingStatus.BOOKED,
        starts_at: { gt: key.after },
      },
      orderBy: [{ starts_at: 'asc' }, { id: 'asc' }],
      take: key.take,
      select: { id: true, starts_at: true, customer_name: true },
    });
  }

  /** The open bookings of a branch, whatever their date (P1-RULE-09 · proposal reading 2). */
  openAt(tx: Tx, branchId: string): Promise<number> {
    return tx.bookings.count({ where: { branch_id: branchId, status: { in: OPEN } } });
  }

  /**
   * The branch and the booked barber of a booking — what the access guard needs (add-staff-booking design D2),
   * read outside any transaction; `null` for an unknown id.
   */
  accessTarget(id: string): Promise<{ branch_id: string; booked_employee_id: string } | null> {
    return this.db.bookings.findUnique({
      where: { id },
      select: { branch_id: true, booked_employee_id: true },
    });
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

  /** The BOOKED bookings of the branch with `business_date` in `from` … `to`, by start (P2.SHF.07). */
  async bookedAtBranch(
    tx: Tx,
    key: { branch_id: string; from: string; to: string },
  ): Promise<BranchBookedRow[]> {
    const rows = await tx.bookings.findMany({
      where: {
        branch_id: key.branch_id,
        status: BookingStatus.BOOKED,
        business_date: {
          gte: new Date(`${key.from}T00:00:00Z`),
          lte: new Date(`${key.to}T00:00:00Z`),
        },
      },
      orderBy: [{ starts_at: 'asc' }, { id: 'asc' }],
      select: { ...BOOKED_BLOCK_COLUMNS, location_type: true },
      take: READ_ROW_CEILING + 1,
    });
    return assertWithinCeiling(rows, 'BookingsRepository.bookedAtBranch');
  }

  /** The items of the bookings (booking, position). */
  async itemsOf(
    tx: Tx,
    bookingIds: readonly string[],
  ): Promise<{ booking_id: string; service_id: string }[]> {
    if (bookingIds.length === 0) return [];
    const rows = await tx.booking_items.findMany({
      where: { booking_id: { in: [...bookingIds] } },
      orderBy: [{ booking_id: 'asc' }, { sort_order: 'asc' }],
      select: { booking_id: true, service_id: true },
      take: READ_ROW_CEILING + 1,
    });
    return assertWithinCeiling(rows, 'BookingsRepository.itemsOf');
  }
}

const BOOKED_BLOCK_COLUMNS = {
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
} as const;

/** A booking of a branch: the columns of `BookedBlockRow` plus where it is served. */
export interface BranchBookedRow extends BookedBlockRow {
  readonly location_type: number;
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
