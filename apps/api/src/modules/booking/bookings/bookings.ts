import { Injectable } from '@nestjs/common';
import { BookingStatus, ErrorCode } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import {
  type BookingPeek,
  type BookingRow,
  type LockedBooking,
  BookingsRepository,
} from '../repositories/bookings.repository.js';

// What Part 4 reads of a booking (add-booking-visit-start design D1): the unlocked pre-read and the
// row lock without a status check. `delivery` never reads or writes the table itself (ADR-001 rule 1).
//
// `Bookings.lockBooked` (add-staff-booking design D6 · P3-RULE-09): `SELECT … FROM bookings WHERE id = $1 FOR UPDATE`,
// then the booking must be 1 BOOKED, else 409 `invalid_transition` with `context.status`. P3.BKG.06 calls it first;
// every later writer — #38 reschedule and cancel, #39 jobs and snooze, #40 START — calls the same function, so the
// order "booking row first" holds everywhere.
@Injectable()
export class Bookings {
  constructor(private readonly repository: BookingsRepository) {}

  async lockBooked(tx: Tx, id: string): Promise<LockedBooking> {
    const row = await this.repository.lockDetailsRow(tx, id);
    if (row === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    if (row.status !== BookingStatus.BOOKED) {
      throw new ProblemException(ErrorCode.INVALID_TRANSITION, 409, {
        context: { status: row.status },
      });
    }
    return row;
  }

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
