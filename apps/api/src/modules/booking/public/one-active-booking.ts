import { Injectable } from '@nestjs/common';
import { ErrorCode } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { CustomerBookingsRepository } from '../repositories/customer-bookings.repository.js';

// P3-RULE-04 #7 · D-BKG-09 · P3-RULE-10 (add-public-booking-modal design D6): a phone with a BOOKED or STARTED booking at
// any branch books nothing more on the website. It runs as the create's `beforeInsert`, on the customer row #36's
// identity function has locked (P3-RULE-01), so two simultaneous bookings for one new phone are served one after the
// other and the second is refused. The answer carries no `context` and no `errors`: the visitor is not told what the
// other booking is, only to call the branch (FE-BK-11).
@Injectable()
export class OneActiveBooking {
  constructor(private readonly bookings: CustomerBookingsRepository) {}

  async assertNone(tx: Tx, locked: { readonly customer_id: string }): Promise<void> {
    if ((await this.bookings.activeCount(tx, locked.customer_id)) > 0) {
      throw new ProblemException(ErrorCode.ACTIVE_BOOKING_EXISTS, 422);
    }
  }
}
