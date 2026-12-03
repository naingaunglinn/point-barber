import { Controller, NotImplementedException, Post } from '@nestjs/common';
import { type BookingCreate, type BookingCreatedDto, bookingCreateSchema } from '@point/shared';

import { Can } from '../../../common/access/declarations.js';
import { ZBody } from '../../../common/http/zod-validation.pipe.js';
import { BOOKING_SELF_CREATE } from './booking-access.js';

// The booking routes (add-staff-booking design D2 · API-PERM-02: one access declaration each). Part A2 declares
// `POST /v1/bookings` with its guard and its body schema, so the permission rule is reviewed and tested once; the
// pipeline of design D4 (the token lock, the checks, the money, the insert) comes with parts A3 and A4. Until then a
// request that passes the guard and the schema answers 501 and writes nothing. `@Audited` arrives with the insert
// (task 3.14): the write fails the audit check unless it emits or skips.

@Controller('v1/bookings')
export class BookingsController {
  /** P3.BKG.04 — `booking.create` at the booking's branch, or the booked barber himself (owner #9). */
  @Post()
  @Can('booking.create', { branch: 'body.branch_id', orSelf: BOOKING_SELF_CREATE })
  create(@ZBody(bookingCreateSchema) _body: BookingCreate): Promise<BookingCreatedDto> {
    return Promise.reject(
      new NotImplementedException(
        'POST /v1/bookings is built by parts A3 and A4 of add-staff-booking',
      ),
    );
  }
}
