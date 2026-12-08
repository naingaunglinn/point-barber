import { Controller, Get } from '@nestjs/common';
import {
  type CalendarBookingsDto,
  type CalendarBookingsQuery,
  calendarBookingsQuerySchema,
} from '@point/shared';

import { AccessContext } from '../../../common/access/access-context.js';
import { Staff } from '../../../common/access/declarations.js';
import { toReadScope } from '../../../common/access/read-scope.js';
import { PrismaService } from '../../../common/database/prisma.service.js';
import { ZQuery } from '../../../common/http/zod-validation.pipe.js';
import { CalendarFeed } from './calendar-feed.js';

// P3.BKG.02 (design D2 — one access declaration, API-PERM-02): an operational read, `@Staff()` — any signed-in
// staff member, within the read scope, no permission code (P3-RULE-11 · API-PERM-03). The query is checked
// before anything is read: a bad range or no target answers 400 `validation` with the field in `errors[]`.
@Controller('v1/calendar')
export class CalendarFeedController {
  constructor(
    private readonly feed: CalendarFeed,
    private readonly prisma: PrismaService,
  ) {}

  @Get('bookings')
  @Staff()
  async bookings(
    @ZQuery(calendarBookingsQuerySchema) query: CalendarBookingsQuery,
  ): Promise<CalendarBookingsDto> {
    const items = await this.feed.read(this.prisma, query, {
      readScope: toReadScope(AccessContext.scope()),
    });
    return { items };
  }
}
