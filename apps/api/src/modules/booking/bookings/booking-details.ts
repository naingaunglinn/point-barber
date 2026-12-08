import { Injectable } from '@nestjs/common';
import {
  type BookingDetailsUpdate,
  type BookingDto,
  ErrorCode,
  LocationType,
  toDate,
} from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import { TransactionRunner } from '../../../common/database/transaction-runner.js';
import { DomainEvents } from '../../../common/events/domain-events.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { RequestContext } from '../../../common/http/request-context.js';
import { PeopleDirectory } from '../../people/index.js';
import { Audit } from '../../platform/index.js';
import { BookingsRepository } from '../repositories/bookings.repository.js';
import { BOOKING_UPDATED, bookingEvent } from './booking-events.js';
import { BookingView } from './booking-view.js';
import { Bookings } from './bookings.js';

// P3.BKG.06 — the details edit (add-staff-booking design D6 · D7 · P3-RULE-09 · API-IDEM-04 · owner #10): under the
// row lock of a BOOKED booking and its last-read `updated_at`, only the name for this booking and the home address
// text change; the phone, the customer, the branch, the barber, the time and the items never do. A change writes one
// `booking.update` audit row and collects one `booking.updated` event; a save of equal values writes and raises nothing.

export const BOOKING_UPDATE = 'booking.update';

@Injectable()
export class BookingDetails {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly clock: Clock,
    private readonly bookings: Bookings,
    private readonly repository: BookingsRepository,
    private readonly view: BookingView,
    private readonly audit: Audit,
    private readonly events: DomainEvents,
    private readonly directory: PeopleDirectory,
  ) {}

  update(id: string, body: BookingDetailsUpdate): Promise<BookingDto> {
    return this.runner.run(async (tx) => {
      const row = await this.bookings.lockBooked(tx, id);
      if (toDate(body.expected_updated_at).getTime() !== row.updated_at.getTime()) {
        throw new ProblemException(ErrorCode.CONFLICT, 409);
      }
      const isHome = row.location_type === LocationType.HOME;
      const touchesAddress =
        body.home_address !== undefined || body.home_address_note !== undefined;
      // Proposal reading 14: an address member on a BRANCH booking — even null — is 422; a blank address on a HOME booking is 400.
      if (touchesAddress && !isHome) throw new ProblemException(ErrorCode.NOT_HOME_BOOKING, 422);
      if (isHome && body.home_address !== undefined && (body.home_address ?? '') === '') {
        throw new ProblemException(ErrorCode.VALIDATION, 400, {
          errors: [{ field: 'home_address', code: 'too_small' }],
        });
      }
      const before: Record<string, string | null> = {};
      const after: Record<string, string | null> = {};
      const change: {
        customer_name?: string;
        home_address?: string | null;
        home_address_note?: string | null;
      } = {};
      if (body.customer_name !== undefined && body.customer_name !== row.customer_name) {
        change.customer_name = body.customer_name;
        before.customer_name = row.customer_name;
        after.customer_name = body.customer_name;
      }
      if (isHome && body.home_address !== undefined && body.home_address !== row.home_address) {
        change.home_address = body.home_address;
        before.home_address = row.home_address;
        after.home_address = body.home_address;
      }
      if (
        isHome &&
        body.home_address_note !== undefined &&
        body.home_address_note !== row.home_address_note
      ) {
        change.home_address_note = body.home_address_note;
        before.home_address_note = row.home_address_note;
        after.home_address_note = body.home_address_note;
      }
      if (Object.keys(after).length === 0) {
        this.audit.skip();
        return this.view.toDto(tx, id);
      }
      const at = this.clock.now();
      await this.repository.updateDetails(tx, id, change, at);
      await this.audit.emit({
        action: BOOKING_UPDATE,
        entity_type: 'bookings',
        entity_id: id,
        branch_id: row.branch_id,
        before,
        after,
      });
      const actorUserId = RequestContext.current()?.user_id;
      if (actorUserId === undefined) throw new Error('BookingDetails: no signed-in caller');
      this.events.collect(
        bookingEvent(
          BOOKING_UPDATED,
          { ...row, status: row.status },
          actorUserId,
          await this.directory.userIdOfEmployee(tx, row.booked_employee_id),
        ),
      );
      return this.view.toDto(tx, id);
    });
  }
}
