import { Body, Controller, Get, Header, Param, Post, UseInterceptors } from '@nestjs/common';
import type { PublicBookingCreatedDto, PublicBookingDto } from '@point/shared';

import { Public } from '../../../common/access/public.decorator.js';
import { Clock } from '../../../common/clock/clock.js';
import { TransactionRunner } from '../../../common/database/transaction-runner.js';
import { RequestContext } from '../../../common/http/request-context.js';
import { Audited, PUBLIC_READ_BUCKET, PublicLimit } from '../../platform/index.js';
import { BookingReplayInterceptor } from '../bookings/booking-replay.interceptor.js';
import { BOOKING_CREATE } from '../bookings/booking-create.js';
import { CUSTOMER_CREATE, CUSTOMER_REACTIVATE, CUSTOMER_RESTORE } from '../customers/customers.js';
import { ManageLink } from './manage-link.js';
import { PublicBookingCreate } from './public-booking-create.js';
import { PublicBookingView } from './public-booking-view.js';

// P3.PUB.06 (add-public-booking-modal design D2 · D6): the website's create. `@Public()`; the limits are the service's
// own, in the order of P3-RULE-04 (a repeated token first, so the route has no `@PublicLimit` and the SSR key is not
// honoured — owner PB-D = A). The body is parsed by the service, after the token lookup and the address counter, so
// there is no `ZBody`. A replay answers 200 `Idempotent-Replayed` through `BookingReplayInterceptor`; every answer is
// `no-store`. The audit intent lists the rows a website booking may write: `booking.create` and the customer rows of the
// identity function, with no actor.
@Controller('v1/public/bookings')
export class PublicBookingController {
  constructor(
    private readonly creator: PublicBookingCreate,
    private readonly link: ManageLink,
    private readonly view: PublicBookingView,
    private readonly runner: TransactionRunner,
    private readonly clock: Clock,
  ) {}

  @Post()
  @Public()
  @Audited({ actions: [BOOKING_CREATE, CUSTOMER_CREATE, CUSTOMER_RESTORE, CUSTOMER_REACTIVATE] })
  @UseInterceptors(BookingReplayInterceptor)
  @Header('Cache-Control', 'no-store')
  async create(@Body() raw: unknown): Promise<PublicBookingCreatedDto> {
    const created = await this.creator.run(raw, {
      ip: RequestContext.current()?.ip ?? 'unknown',
    });
    return { ...created.booking, manage_url: created.manage_url };
  }

  /**
   * P3.PUB.07 — the booking behind a token, in any status and of any age (owner PB-G = A). The token is not validated by a
   * pipe (a 400 would tell a malformed token from an unknown one): `ManageLink` answers one 404 for both. The route is
   * counted in `public:read` even with the web server's key (owner PB-D = A), because the browser alone calls it.
   */
  @Get(':token')
  @Public()
  @PublicLimit(PUBLIC_READ_BUCKET, { ssr: 'counted' })
  @Header('Cache-Control', 'no-store')
  read(@Param('token') token: string): Promise<PublicBookingDto> {
    return this.runner.snapshot(async (db) =>
      this.view.toDto(db, await this.link.resolve(db, token), this.clock.now()),
    );
  }
}
