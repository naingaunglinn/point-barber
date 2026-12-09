import { Body, Controller, Header, Post, UseInterceptors } from '@nestjs/common';
import type { PublicBookingCreatedDto } from '@point/shared';

import { Public } from '../../../common/access/public.decorator.js';
import { RequestContext } from '../../../common/http/request-context.js';
import { Audited } from '../../platform/index.js';
import { BookingReplayInterceptor } from '../bookings/booking-replay.interceptor.js';
import { BOOKING_CREATE } from '../bookings/booking-create.js';
import { CUSTOMER_CREATE, CUSTOMER_REACTIVATE, CUSTOMER_RESTORE } from '../customers/customers.js';
import { PublicBookingCreate } from './public-booking-create.js';

// P3.PUB.06 (add-public-booking-modal design D2 · D6): the website's create. `@Public()`; the limits are the service's
// own, in the order of P3-RULE-04 (a repeated token first, so the route has no `@PublicLimit` and the SSR key is not
// honoured — owner PB-D = A). The body is parsed by the service, after the token lookup and the address counter, so
// there is no `ZBody`. A replay answers 200 `Idempotent-Replayed` through `BookingReplayInterceptor`; every answer is
// `no-store`. The audit intent lists the rows a website booking may write: `booking.create` and the customer rows of the
// identity function, with no actor.
@Controller('v1/public/bookings')
export class PublicBookingController {
  constructor(private readonly creator: PublicBookingCreate) {}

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
}
