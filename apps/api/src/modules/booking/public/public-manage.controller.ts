import { Controller, Get, Header, HttpCode, Param, Post } from '@nestjs/common';
import {
  type PublicAvailabilityDatesDto,
  type PublicAvailabilitySlotsDto,
  type PublicManageDatesQuery,
  type PublicBookingDto,
  type PublicCancelRequest,
  type PublicManageSlotsQuery,
  type PublicReschedulePreviewDto,
  type PublicReschedulePreviewRequest,
  type PublicRescheduleRequest,
  publicCancelRequestSchema,
  publicManageDatesQuerySchema,
  publicManageSlotsQuerySchema,
  publicReschedulePreviewRequestSchema,
  publicRescheduleRequestSchema,
} from '@point/shared';

import { Public } from '../../../common/access/public.decorator.js';
import { TransactionRunner } from '../../../common/database/transaction-runner.js';
import { ZBody, ZQuery } from '../../../common/http/zod-validation.pipe.js';
import {
  Audited,
  PUBLIC_AVAILABILITY_BUCKET,
  PUBLIC_READ_BUCKET,
  PublicLimit,
} from '../../platform/index.js';
import { BOOKING_CANCEL } from '../changes/booking-cancel.js';
import { BOOKING_RESCHEDULE } from '../changes/booking-reschedule.js';
import { PublicManage } from './public-manage.js';

// P3.PUB.08 – 12 (add-public-booking-manage design D2 · API-SHAPE-02 · API-LIM-01 · P3-RULE-10): the manage link's
// routes, `@Public()`, every answer `Cache-Control: no-store`. The token is read from the path and never parsed by a pipe
// (a 400 would tell a malformed token from an unknown one — #63 D9): `ManageLink` answers one 404 for both. The lookups
// count in `public:availability` (120 a minute per address) and, unlike P3.PUB.02 / 03, the web server's
// `INTERNAL_SSR_KEY` does not lift the limit (`ssr: 'counted'` — owner PB-D = A); the preview, the reschedule and the
// cancel count in `public:read` (60 a minute per address, the key not lifting it either); no limit per booking (owner
// MG-B = A). The audit intents list the one row a link change may write, which has no actor (API-AUD-01).
@Controller('v1/public/bookings')
export class PublicManageController {
  constructor(
    private readonly manage: PublicManage,
    private readonly runner: TransactionRunner,
  ) {}

  /** P3.PUB.08 */
  @Get(':token/availability/dates')
  @Public()
  @PublicLimit(PUBLIC_AVAILABILITY_BUCKET, { ssr: 'counted' })
  @Header('Cache-Control', 'no-store')
  dates(
    @Param('token') token: string,
    @ZQuery(publicManageDatesQuerySchema) query: PublicManageDatesQuery,
  ): Promise<PublicAvailabilityDatesDto> {
    return this.runner.snapshot((db) => this.manage.dates(db, token, query));
  }

  /** P3.PUB.09 */
  @Get(':token/availability/slots')
  @Public()
  @PublicLimit(PUBLIC_AVAILABILITY_BUCKET, { ssr: 'counted' })
  @Header('Cache-Control', 'no-store')
  slots(
    @Param('token') token: string,
    @ZQuery(publicManageSlotsQuerySchema) query: PublicManageSlotsQuery,
  ): Promise<PublicAvailabilitySlotsDto> {
    return this.runner.snapshot((db) => this.manage.slots(db, token, query));
  }

  /** P3.PUB.10 */
  @Post(':token/reschedule/preview')
  @HttpCode(200)
  @Public()
  @PublicLimit(PUBLIC_READ_BUCKET, { ssr: 'counted' })
  @Header('Cache-Control', 'no-store')
  preview(
    @Param('token') token: string,
    @ZBody(publicReschedulePreviewRequestSchema) body: PublicReschedulePreviewRequest,
  ): Promise<PublicReschedulePreviewDto> {
    return this.runner.snapshot((db) => this.manage.preview(db, token, body));
  }

  /** P3.PUB.11 */
  @Post(':token/reschedule')
  @HttpCode(200)
  @Public()
  @Audited({ actions: [BOOKING_RESCHEDULE] })
  @PublicLimit(PUBLIC_READ_BUCKET, { ssr: 'counted' })
  @Header('Cache-Control', 'no-store')
  reschedule(
    @Param('token') token: string,
    @ZBody(publicRescheduleRequestSchema) body: PublicRescheduleRequest,
  ): Promise<PublicBookingDto> {
    return this.manage.reschedule(token, body);
  }

  /** P3.PUB.12 */
  @Post(':token/cancel')
  @HttpCode(200)
  @Public()
  @Audited({ actions: [BOOKING_CANCEL] })
  @PublicLimit(PUBLIC_READ_BUCKET, { ssr: 'counted' })
  @Header('Cache-Control', 'no-store')
  cancel(
    @Param('token') token: string,
    @ZBody(publicCancelRequestSchema) body: PublicCancelRequest,
  ): Promise<PublicBookingDto> {
    return this.manage.cancel(token, body);
  }
}
