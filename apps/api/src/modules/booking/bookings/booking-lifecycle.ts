import { Injectable, Logger } from '@nestjs/common';
import { BookingStatus, ErrorCode } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { BookingsRepository } from '../repositories/bookings.repository.js';

// The one writer of `bookings.status` for Part 4 (P3-RULE-09 · add-booking-visit-start design D1 / D5):
// START makes a booking 2 STARTED, FINISH and INCOMPLETE make it 3 COMPLETED. Both lock the row first and
// re-check the status they expect, so a racing cancel or reschedule has exactly one winner.
@Injectable()
export class BookingLifecycle {
  private readonly log = new Logger(BookingLifecycle.name);

  constructor(private readonly bookings: BookingsRepository) {}

  /** BOOKED → STARTED; 404 for an unknown booking, 409 `invalid_transition` (with `context.status`) otherwise. */
  async markStarted(tx: Tx, bookingId: string, at: Date): Promise<void> {
    const row = await this.bookings.lockRow(tx, bookingId);
    if (row === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    if (row.status !== BookingStatus.BOOKED)
      throw new ProblemException(ErrorCode.INVALID_TRANSITION, 409, {
        context: { status: row.status },
      });
    await this.bookings.setStatus(tx, bookingId, BookingStatus.STARTED, at);
  }

  /**
   * STARTED → COMPLETED. A booking already COMPLETED (a repeat) stays; any other status is a data fault
   * that is logged and does not fail the sale action, whose money is already decided (design D5).
   */
  async markCompleted(tx: Tx, bookingId: string, at: Date): Promise<void> {
    const row = await this.bookings.lockRow(tx, bookingId);
    if (row === null || row.status === BookingStatus.COMPLETED) return;
    if (row.status !== BookingStatus.STARTED) {
      this.log.error(`booking ${bookingId} is ${row.status}, expected ${BookingStatus.STARTED}`);
      return;
    }
    await this.bookings.setStatus(tx, bookingId, BookingStatus.COMPLETED, at);
  }
}
