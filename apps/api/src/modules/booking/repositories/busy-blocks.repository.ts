import { Injectable } from '@nestjs/common';
import { z } from 'zod';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { READ_ROW_CEILING, assertWithinCeiling } from '../../../common/limits.js';
import type { BookedBlockRow } from './bookings.repository.js';

// The booking blocks that keep a barber busy (add-availability-lookup design D4 query 10 · D-BKG-08): the
// BOOKED and STARTED bookings of the employees at any branch whose block overlaps a half-open range. The
// predicate repeats the one of the exclusion `bookings_no_overlap` (`status IN (1, 2)` and the same
// `tstzrange(block_starts_at, block_ends_at, '[)')`), so that its gist index serves the read.

const rowSchema = z.object({
  id: z.uuid(),
  booked_employee_id: z.uuid(),
  branch_id: z.uuid(),
  status: z.number(),
  business_date: z.date(),
  starts_at: z.date(),
  ends_at: z.date(),
  block_starts_at: z.date(),
  block_ends_at: z.date(),
  customer_name: z.string(),
});

@Injectable()
export class BusyBlocksRepository {
  /** By block start, then id; `excludeId` null or unknown removes nothing. */
  async busy(
    tx: Tx,
    query: {
      readonly employee_ids: readonly string[];
      readonly from_at: Date;
      readonly to_at: Date;
      readonly exclude_booking_id: string | null;
    },
  ): Promise<BookedBlockRow[]> {
    if (query.employee_ids.length === 0) return [];
    const rows = await tx.$queryRaw<unknown[]>`
      SELECT id, booked_employee_id, branch_id, status, business_date, starts_at, ends_at,
             block_starts_at, block_ends_at, customer_name
      FROM bookings
      WHERE booked_employee_id = ANY(${[...query.employee_ids]}::uuid[])
        AND status IN (1, 2)
        AND tstzrange(block_starts_at, block_ends_at, '[)')
            && tstzrange(${query.from_at}::timestamptz, ${query.to_at}::timestamptz, '[)')
        AND (${query.exclude_booking_id}::uuid IS NULL OR id <> ${query.exclude_booking_id}::uuid)
      ORDER BY block_starts_at, id
      LIMIT ${READ_ROW_CEILING + 1}`;
    return assertWithinCeiling(z.array(rowSchema).parse(rows), 'BusyBlocksRepository.busy');
  }
}
