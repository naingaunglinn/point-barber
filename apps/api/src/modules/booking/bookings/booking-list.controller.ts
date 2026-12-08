import { Controller, Get } from '@nestjs/common';
import { type BookingListPage, type BookingListQuery, bookingListQuerySchema } from '@point/shared';

import { AccessContext } from '../../../common/access/access-context.js';
import { CanView } from '../../../common/access/declarations.js';
import { toReadScope } from '../../../common/access/read-scope.js';
import { PrismaService } from '../../../common/database/prisma.service.js';
import { ZQuery } from '../../../common/http/zod-validation.pipe.js';
import { BookingList } from './booking-list.js';

// P3.BKG.01 — `GET /v1/bookings`, the management read of the bookings list (add-booking-list design D2 ·
// API-PERM-02: one access declaration). Any `booking.*` code, through any active assignment, opens it; the
// bookings are filtered to the branches those codes cover (`branchesOfModule('booking')`, ADR-012). The route
// is its own controller on the same path as `BookingsController`, so the two parts of the booking module do not
// share a file (the staff create is its `POST`).
@Controller('v1/bookings')
export class BookingListController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly list: BookingList,
  ) {}

  @Get()
  @CanView('booking')
  page(@ZQuery(bookingListQuerySchema) query: BookingListQuery): Promise<BookingListPage> {
    return this.list.page(this.prisma, toReadScope(AccessContext.scope()), query);
  }
}
