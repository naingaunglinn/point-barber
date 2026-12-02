import { type LeaveAffectedBooking, toMmtIso } from '@point/shared';

import type { BookedBlock } from '../bookings/booked-blocks.js';
import type { LeaveInterval } from './leave-interval.rule.js';

// The bookings a leave falls on (P2-RULE-09 · P2.LV.09 · D-BKG-19 · add-leave-requests design D7): the BOOKED
// rows whose block — the services plus the buffers — overlaps a covered interval, the end excluded, so a block
// that only touches the interval is not listed. Pure; the caller reads the rows through `BookedBlocksPort` for
// the leave's dates, one day either side, and passes `coveredTime(leave, cutoff)`.

/** A BOOKED booking (`bookings.status` 1). */
const BOOKED = 1;

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export function affectedBookings(
  rows: readonly BookedBlock[],
  intervals: readonly LeaveInterval[],
): LeaveAffectedBooking[] {
  return rows
    .filter(
      (row) =>
        row.status === BOOKED &&
        intervals.some(
          (interval) =>
            row.block_starts_at.getTime() < interval.end &&
            row.block_ends_at.getTime() > interval.start,
        ),
    )
    .sort(
      (a, b) =>
        a.starts_at.getTime() - b.starts_at.getTime() || compare(a.booking_id, b.booking_id),
    )
    .map((row) => ({
      booking_id: row.booking_id,
      branch_id: row.branch_id,
      starts_at: toMmtIso(row.starts_at),
      ends_at: toMmtIso(row.ends_at),
      customer_name: row.customer_name,
      status: BOOKED,
    }));
}
