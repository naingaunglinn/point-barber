import { businessDateOf } from '@point/shared';
import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';
import type {
  BookedBlock,
  BookedBlocksPort,
  BookedItem,
  BranchBookedBlock,
} from '../../scheduling/index.js';
import { type BookedBlockRow, BookingsRepository } from '../repositories/bookings.repository.js';
import { BusyBlocksRepository } from '../repositories/busy-blocks.repository.js';

const blockOf = (row: BookedBlockRow): BookedBlock => ({
  booking_id: row.id,
  booked_employee_id: row.booked_employee_id,
  branch_id: row.branch_id,
  status: row.status,
  business_date: businessDateOf(row.business_date),
  starts_at: row.starts_at,
  ends_at: row.ends_at,
  block_starts_at: row.block_starts_at,
  block_ends_at: row.block_ends_at,
  customer_name: row.customer_name,
});

// The booking side of the port `scheduling` declares (add-schedule-patterns design D1 · D8 · ADR-001 rule 1):
// the BOOKED (status 1) rows of one employee on given Myanmar dates, as `BookedBlock`; of a branch on a range
// and their items (add-schedule-roster design D1). `BookingModule`
// registers it at start-up; `scheduling` never imports `booking`.
@Injectable()
export class BookedBlocks implements BookedBlocksPort {
  constructor(
    private readonly bookings: BookingsRepository,
    private readonly busy: BusyBlocksRepository,
  ) {}

  async forEmployeeDates(
    db: Tx,
    query: { readonly employee_id: string; readonly dates: readonly string[] },
  ): Promise<BookedBlock[]> {
    if (query.dates.length === 0) return [];
    const rows = await this.bookings.bookedOn(db, query.employee_id, query.dates);
    return rows.map(blockOf);
  }

  async forBranchDates(
    db: Tx,
    query: { readonly branch_id: string; readonly from: string; readonly to: string },
  ): Promise<BranchBookedBlock[]> {
    const rows = await this.bookings.bookedAtBranch(db, query);
    return rows.map((row) => ({ ...blockOf(row), location_type: row.location_type }));
  }

  itemsOf(db: Tx, bookingIds: readonly string[]): Promise<BookedItem[]> {
    return this.bookings.itemsOf(db, bookingIds);
  }

  async busyBlocks(
    db: Tx,
    query: {
      readonly employee_ids: readonly string[];
      readonly from_at: Date;
      readonly to_at: Date;
      readonly exclude_booking_id?: string | null;
    },
  ): Promise<BookedBlock[]> {
    const rows = await this.busy.busy(db, {
      ...query,
      exclude_booking_id: query.exclude_booking_id ?? null,
    });
    return rows.map(blockOf);
  }
}
