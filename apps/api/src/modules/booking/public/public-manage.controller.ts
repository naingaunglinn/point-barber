import { Controller, Get, Header, Param } from '@nestjs/common';
import {
  type PublicAvailabilityDatesDto,
  type PublicAvailabilitySlotsDto,
  type PublicManageDatesQuery,
  type PublicManageSlotsQuery,
  publicManageDatesQuerySchema,
  publicManageSlotsQuerySchema,
} from '@point/shared';

import { Public } from '../../../common/access/public.decorator.js';
import { TransactionRunner } from '../../../common/database/transaction-runner.js';
import { ZQuery } from '../../../common/http/zod-validation.pipe.js';
import { PUBLIC_AVAILABILITY_BUCKET, PublicLimit } from '../../platform/index.js';
import { PublicManage } from './public-manage.js';

// P3.PUB.08 – 12 (add-public-booking-manage design D2 · API-SHAPE-02 · API-LIM-01 · P3-RULE-10): the manage link's
// routes, `@Public()`, every answer `Cache-Control: no-store`. The token is read from the path and never parsed by a pipe
// (a 400 would tell a malformed token from an unknown one — #63 D9): `ManageLink` answers one 404 for both. The lookups
// count in `public:availability` (120 a minute per address) and, unlike P3.PUB.02 / 03, the web server's
// `INTERNAL_SSR_KEY` does not lift the limit (`ssr: 'counted'` — owner PB-D = A); no limit per booking (owner MG-B = A).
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
}
