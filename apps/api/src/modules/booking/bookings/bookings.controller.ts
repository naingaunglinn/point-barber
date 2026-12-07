import { Controller, Post, UseInterceptors } from '@nestjs/common';
import {
  type BookingCreate as BookingCreateBody,
  type BookingCreatedDto,
  bookingCreateSchema,
} from '@point/shared';

import { Can } from '../../../common/access/declarations.js';
import { ZBody } from '../../../common/http/zod-validation.pipe.js';
import { Audited } from '../../platform/index.js';
import { CUSTOMER_CREATE, CUSTOMER_REACTIVATE, CUSTOMER_RESTORE } from '../customers/customers.js';
import { BOOKING_CREATE, BookingCreate } from './booking-create.js';
import { BOOKING_SELF_CREATE } from './booking-access.js';
import { BookingReplayInterceptor } from './booking-replay.interceptor.js';

// The booking routes (add-staff-booking design D2 · API-PERM-02: one access declaration each). P3.BKG.04 is the
// staff create: the guard (`booking.create` at the booking's branch, or the booked barber himself — owner #9), the
// body schema, then the pipeline of design D4 in `BookingCreate`. A repeated manage token answers 200 with
// `Idempotent-Replayed: true` (BookingReplayInterceptor). The audit intent lists the customer rows the identity
// function may write (`customer.create` / `restore` / `reactivate`) beside `booking.create`.
@Controller('v1/bookings')
export class BookingsController {
  constructor(private readonly creator: BookingCreate) {}

  /** P3.BKG.04 — `booking.create` at the booking's branch, or the booked barber himself (owner #9). */
  @Post()
  @Can('booking.create', { branch: 'body.branch_id', orSelf: BOOKING_SELF_CREATE })
  @Audited({ actions: [BOOKING_CREATE, CUSTOMER_CREATE, CUSTOMER_RESTORE, CUSTOMER_REACTIVATE] })
  @UseInterceptors(BookingReplayInterceptor)
  async create(@ZBody(bookingCreateSchema) body: BookingCreateBody): Promise<BookingCreatedDto> {
    const created = await this.creator.create(body);
    return { ...created.booking, manage_url: created.manage_url, warnings: [...created.warnings] };
  }
}
