import type { Tx } from '../../../common/database/transaction-runner.js';

// The port from `scheduling` to the bookings (add-schedule-patterns design D1 · D8 · ADR-001 rule 1):
// `scheduling` never imports `booking`, because `booking` will import `scheduling` (availability, the
// calendar's roster read). The port is declared here and implemented by `booking`'s `BookedBlocks`, which
// registers itself at start-up through `BookingsOutsideShift.use`. `BookedBlock` is the one row type of
// every method of the port (`forEmployeeDates` here; `busyBlocks` — #33; `forBranchDates`, `itemsOf` —
// add-schedule-roster).

/** One booking of an employee, as the schedule reads it. */
export interface BookedBlock {
  readonly booking_id: string;
  readonly booked_employee_id: string;
  readonly branch_id: string;
  /** `bookings.status` — 1 BOOKED; `busyBlocks` also returns 2 STARTED. */
  readonly status: number;
  /** The Myanmar calendar date of the booking, `YYYY-MM-DD`. */
  readonly business_date: string;
  readonly starts_at: Date;
  readonly ends_at: Date;
  /** The time the booking occupies the barber: the services plus the buffers (D-BKG-19). */
  readonly block_starts_at: Date;
  readonly block_ends_at: Date;
  readonly customer_name: string;
}

/**
 * A booking of a branch (`forBranchDates`): the row of the port plus the `location_type` the conflicts list
 * needs for its HOME clause of `not_eligible` (P2.SHF.07 — a departure of add-schedule-roster, listed in its PR).
 */
export interface BranchBookedBlock extends BookedBlock {
  /** `bookings.location_type` — 1 BRANCH · 2 HOME. */
  readonly location_type: number;
}

/** One item of a booking: the service it holds (`itemsOf`). */
export interface BookedItem {
  readonly booking_id: string;
  readonly service_id: string;
}

export interface BookedBlocksPort {
  /** The BOOKED (status 1) bookings of the employee whose `business_date` is one of `dates`. */
  forEmployeeDates(
    db: Tx,
    query: { readonly employee_id: string; readonly dates: readonly string[] },
  ): Promise<BookedBlock[]>;
  /** The BOOKED (status 1) bookings of the branch whose `business_date` is in `from` … `to`, by start. */
  forBranchDates(
    db: Tx,
    query: { readonly branch_id: string; readonly from: string; readonly to: string },
  ): Promise<BranchBookedBlock[]>;
  /** The items of the bookings, by booking and position. */
  itemsOf(db: Tx, bookingIds: readonly string[]): Promise<BookedItem[]>;
  /**
   * The BOOKED (1) and STARTED (2) bookings of the employees, at any branch, whose block overlaps the
   * half-open range `[from_at, to_at)`, except `exclude_booking_id` (an unknown id removes nothing), by
   * block start (add-availability-lookup — D-BKG-08 · P3-RULE-05). CANCELLED and COMPLETED take no time.
   */
  busyBlocks(
    db: Tx,
    query: {
      readonly employee_ids: readonly string[];
      readonly from_at: Date;
      readonly to_at: Date;
      readonly exclude_booking_id?: string | null;
    },
  ): Promise<BookedBlock[]>;
}
