import { Injectable } from '@nestjs/common';
import { BookingStatus, ErrorCode } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { type LockedBooking, BookingsRepository } from '../repositories/bookings.repository.js';

// `Bookings.lockBooked` (add-staff-booking design D6 · P3-RULE-09): `SELECT … FROM bookings WHERE id = $1 FOR UPDATE`,
// then the booking must be 1 BOOKED, else 409 `invalid_transition` with `context.status`. P3.BKG.06 calls it first;
// every later writer — #38 reschedule and cancel, #39 jobs and snooze, #40 START — calls the same function, so the
// order "booking row first" holds everywhere.
@Injectable()
export class Bookings {
  constructor(private readonly repository: BookingsRepository) {}

  async lockBooked(tx: Tx, id: string): Promise<LockedBooking> {
    const row = await this.repository.lockRow(tx, id);
    if (row === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    if (row.status !== BookingStatus.BOOKED) {
      throw new ProblemException(ErrorCode.INVALID_TRANSITION, 409, {
        context: { status: row.status },
      });
    }
    return row;
  }
}
