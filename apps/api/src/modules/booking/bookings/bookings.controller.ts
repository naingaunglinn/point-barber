import { Controller, Get, Param, Patch, Post, UseInterceptors } from '@nestjs/common';
import {
  type BookingCreate as BookingCreateBody,
  type BookingCreatedDto,
  type BookingDetailsUpdate,
  type BookingDto,
  type MyBookingsQuery,
  bookingCreateSchema,
  bookingDetailsUpdateSchema,
  myBookingsQuerySchema,
} from '@point/shared';

import { Can, CanView, Self } from '../../../common/access/declarations.js';
import { PrismaService } from '../../../common/database/prisma.service.js';
import { RequestContext } from '../../../common/http/request-context.js';
import { ZBody, ZQuery } from '../../../common/http/zod-validation.pipe.js';
import { Audited } from '../../platform/index.js';
import { CUSTOMER_CREATE, CUSTOMER_REACTIVATE, CUSTOMER_RESTORE } from '../customers/customers.js';
import { BOOKING_CREATE, BookingCreate } from './booking-create.js';
import { BOOKING_UPDATE, BookingDetails } from './booking-details.js';
import { BookingView } from './booking-view.js';
import { MyBookings } from './my-bookings.js';
import { BOOKING_SELF_CREATE } from './booking-access.js';
import { BookingReplayInterceptor } from './booking-replay.interceptor.js';

// The booking routes (add-staff-booking design D2 · API-PERM-02: one access declaration each). P3.BKG.04 is the
// staff create: the guard (`booking.create` at the booking's branch, or the booked barber himself — owner #9), the
// body schema, then the pipeline of design D4 in `BookingCreate`. A repeated manage token answers 200 with
// `Idempotent-Replayed: true` (BookingReplayInterceptor). The audit intent lists the customer rows the identity
// function may write (`customer.create` / `restore` / `reactivate`) beside `booking.create`.
@Controller('v1/bookings')
export class BookingsController {
  constructor(
    private readonly creator: BookingCreate,
    private readonly details: BookingDetails,
    private readonly view: BookingView,
    private readonly prisma: PrismaService,
  ) {}

  /** P3.BKG.04 — `booking.create` at the booking's branch, or the booked barber himself (owner #9). */
  @Post()
  @Can('booking.create', { branch: 'body.branch_id', orSelf: BOOKING_SELF_CREATE })
  @Audited({ actions: [BOOKING_CREATE, CUSTOMER_CREATE, CUSTOMER_RESTORE, CUSTOMER_REACTIVATE] })
  @UseInterceptors(BookingReplayInterceptor)
  async create(@ZBody(bookingCreateSchema) body: BookingCreateBody): Promise<BookingCreatedDto> {
    const created = await this.creator.create(body);
    return { ...created.booking, manage_url: created.manage_url, warnings: [...created.warnings] };
  }

  /**
   * P3.BKG.05 — any `booking.*` code at the booking's branch, or the booked barber (P3-RULE-11): a holder of another
   * branch gets the 404 of an unknown id, a caller with no code who is not the booked barber 403 `booking.view`.
   */
  @Get(':id')
  @CanView('booking', { branch: 'params.id→entity.branch_id', orSelf: 'entity.booked_employee_id' })
  read(@Param('id') id: string): Promise<BookingDto> {
    return this.view.toDto(this.prisma, id);
  }

  /** P3.BKG.06 — the name for this booking and the home address text of a BOOKED booking. */
  @Patch(':id')
  @Can('booking.update', {
    branch: 'params.id→entity.branch_id',
    orSelf: 'entity.booked_employee_id',
  })
  @Audited({ actions: [BOOKING_UPDATE] })
  update(
    @Param('id') id: string,
    @ZBody(bookingDetailsUpdateSchema) body: BookingDetailsUpdate,
  ): Promise<BookingDto> {
    return this.details.update(id, body);
  }
}

// P3.BKG.03 — the caller's own bookings, no code (API-PERM-04 · owner #9).
@Controller('v1/me/bookings')
export class MyBookingsController {
  constructor(
    private readonly mine: MyBookings,
    private readonly prisma: PrismaService,
  ) {}

  @Get()
  @Self()
  async list(
    @ZQuery(myBookingsQuerySchema) query: MyBookingsQuery,
  ): Promise<{ items: BookingDto[] }> {
    const employeeId = RequestContext.current()?.employee_id;
    if (employeeId === undefined) return { items: [] };
    return this.mine.list(this.prisma, employeeId, query);
  }
}
