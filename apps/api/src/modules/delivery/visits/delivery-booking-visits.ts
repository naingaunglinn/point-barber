import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';
import type { BookingVisitPort } from '../../booking/index.js';
import { VisitsRepository } from '../repositories/visits.repository.js';

// The BookingVisitPort of booking, implemented by delivery (add-booking-visit-start design D1 / D6):
// the id of the visit each booking started, in one query for a page. Who may read the visit is decided by
// the caller of the port (task 3.3 of part A3), never here.
@Injectable()
export class DeliveryBookingVisits implements BookingVisitPort {
  constructor(private readonly visits: VisitsRepository) {}

  visitIdsOf(db: Tx, bookingIds: readonly string[]): Promise<Map<string, string>> {
    return this.visits.idsByBookingIds(db, bookingIds);
  }
}
