import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';

// The port `BookingVisitLookup` (add-booking-visit-start design D1 / D6): a booking carries the id of its
// visit, but `delivery` owns visits and imports `booking`. So `booking` declares the port and `delivery`
// implements and registers it at start-up — the pattern of CustomerActivity — and there is no import cycle.

export interface BookingVisitPort {
  /** One query for the whole page (`ANY`): the visit id of each of the bookings that has one. */
  visitIdsOf(db: Tx, bookingIds: readonly string[]): Promise<Map<string, string>>;
}

@Injectable()
export class BookingVisitLookup {
  private port: BookingVisitPort | undefined;

  use(port: BookingVisitPort): void {
    this.port = port;
  }

  visitIdsOf(db: Tx, bookingIds: readonly string[]): Promise<Map<string, string>> {
    if (this.port === undefined)
      throw new Error('No BookingVisitPort registered (DeliveryModule not loaded)');
    return bookingIds.length === 0
      ? Promise.resolve(new Map())
      : this.port.visitIdsOf(db, bookingIds);
  }
}
