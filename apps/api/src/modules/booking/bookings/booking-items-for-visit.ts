import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { type BookingItemRow, BookingsRepository } from '../repositories/bookings.repository.js';

// The booked services of a booking in `sort_order`, for the lines of its visit (add-booking-visit-start
// design D1): bounded by the booking's own items.
@Injectable()
export class BookingItemsForVisit {
  constructor(private readonly bookings: BookingsRepository) {}

  of(db: Tx, bookingId: string): Promise<BookingItemRow[]> {
    return this.bookings.itemsOfBooking(db, bookingId);
  }
}
