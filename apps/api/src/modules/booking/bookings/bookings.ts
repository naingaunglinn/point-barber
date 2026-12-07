import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';
import {
  type BookingPeek,
  type BookingRow,
  BookingsRepository,
} from '../repositories/bookings.repository.js';

// What Part 4 reads of a booking (add-booking-visit-start design D1): the unlocked pre-read and the
// row lock without a status check. `delivery` never reads or writes the table itself (ADR-001 rule 1).
@Injectable()
export class Bookings {
  constructor(private readonly repository: BookingsRepository) {}

  /** The booking without a lock: its branch, barber, date and status; null when there is none. */
  peek(db: Tx, id: string): Promise<BookingPeek | null> {
    return this.repository.peek(db, id);
  }

  /**
   * `SELECT … FOR UPDATE` on the booking, whatever its status, and its row; null when there is none.
   * START needs a 404 for an unknown id and the status in its own 409, which a locked-BOOKED read cannot give.
   */
  lockRow(tx: Tx, id: string): Promise<BookingRow | null> {
    return this.repository.lockRow(tx, id);
  }
}
