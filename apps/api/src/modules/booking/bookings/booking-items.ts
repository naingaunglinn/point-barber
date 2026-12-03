import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { READ_ROW_CEILING, assertWithinCeiling } from '../../../common/limits.js';

// The planned length of bookings (add-availability-lookup design D1 · P2-RULE-10 step 3): what a visit that
// started from a booking is planned to take — the snapshots of its items, not today's catalogue.
@Injectable()
export class BookingItems {
  /**
   * Σ (`duration_minutes` + `buffer_minutes`) of the items of each booking. A booking with no item has no
   * entry.
   */
  async plannedMinutes(db: Tx, bookingIds: readonly string[]): Promise<Map<string, number>> {
    if (bookingIds.length === 0) return new Map();
    const rows = await db.booking_items.findMany({
      where: { booking_id: { in: [...bookingIds] } },
      select: { booking_id: true, duration_minutes: true, buffer_minutes: true },
      take: READ_ROW_CEILING + 1,
    });
    const minutes = new Map<string, number>();
    for (const row of assertWithinCeiling(rows, 'BookingItems.plannedMinutes')) {
      minutes.set(
        row.booking_id,
        (minutes.get(row.booking_id) ?? 0) + row.duration_minutes + row.buffer_minutes,
      );
    }
    return minutes;
  }
}
