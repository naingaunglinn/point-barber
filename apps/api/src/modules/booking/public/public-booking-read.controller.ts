import { Controller, Get, Header, HttpCode, Post } from '@nestjs/common';
import {
  type PublicAvailabilityDatesDto,
  type PublicAvailabilityDatesQuery,
  type PublicAvailabilityNextDto,
  type PublicAvailabilityNextQuery,
  type PublicAvailabilitySlotsDto,
  type PublicAvailabilitySlotsQuery,
  type PublicBookingOptionsDto,
  type PublicOptionsQuery,
  type PublicQuoteDto,
  type PublicQuoteRequest,
  publicAvailabilityDatesQuerySchema,
  publicAvailabilityNextQuerySchema,
  publicAvailabilitySlotsQuerySchema,
  publicOptionsQuerySchema,
  publicQuoteRequestSchema,
} from '@point/shared';

import { Public } from '../../../common/access/public.decorator.js';
import { TransactionRunner } from '../../../common/database/transaction-runner.js';
import { ZBody, ZQuery } from '../../../common/http/zod-validation.pipe.js';
import { PUBLIC_AVAILABILITY_BUCKET, PUBLIC_READ_BUCKET, PublicLimit } from '../../platform/index.js';
import { PublicBookingOptions } from './public-options.js';
import { PublicBranches } from './public-branches.js';
import { PublicLookups } from './public-lookups.js';
import { PublicOptionsCache } from './public-options-cache.js';

// P3.PUB.01 – 05 (add-public-booking-modal design D2 · API-SHAPE-02 · API-PUB-01): the website booking's reads. Every
// route is `@Public()`, limited per address (`public:read` 60 a minute for the options and the quote,
// `public:availability` 120 for the lookups — the web server's `X-Internal-Key` is exempt), and answers
// `Cache-Control: no-store`: the 60-second cache is the API's own (`PublicOptionsCache`), which a closure write or
// the revalidate handler can drop. The branch is found by its code, any letter case, hidden branches included.
@Controller('v1/public/booking')
export class PublicBookingReadController {
  constructor(
    private readonly branches: PublicBranches,
    private readonly options: PublicBookingOptions,
    private readonly cache: PublicOptionsCache,
    private readonly lookups: PublicLookups,
    private readonly transactions: TransactionRunner,
  ) {}

  /** P3.PUB.01 */
  @Get('options')
  @Public()
  @PublicLimit(PUBLIC_READ_BUCKET, { ssr: 'exempt' })
  @Header('Cache-Control', 'no-store')
  async readOptions(
    @ZQuery(publicOptionsQuerySchema) query: PublicOptionsQuery,
  ): Promise<PublicBookingOptionsDto> {
    const branch = await this.branches.resolve(query.branch);
    return this.cache.get(branch.id, query.location_type, () =>
      this.transactions.snapshot((db) =>
        this.options.build(db, { branch, location_type: query.location_type }),
      ),
    );
  }

  /** P3.PUB.02 */
  @Get('availability/dates')
  @Public()
  @PublicLimit(PUBLIC_AVAILABILITY_BUCKET, { ssr: 'exempt' })
  @Header('Cache-Control', 'no-store')
  async dates(
    @ZQuery(publicAvailabilityDatesQuerySchema) query: PublicAvailabilityDatesQuery,
  ): Promise<PublicAvailabilityDatesDto> {
    const branch = await this.branches.resolve(query.branch);
    return this.lookups.dates(branch, query);
  }

  /** P3.PUB.03 */
  @Get('availability/slots')
  @Public()
  @PublicLimit(PUBLIC_AVAILABILITY_BUCKET, { ssr: 'exempt' })
  @Header('Cache-Control', 'no-store')
  async slots(
    @ZQuery(publicAvailabilitySlotsQuerySchema) query: PublicAvailabilitySlotsQuery,
  ): Promise<PublicAvailabilitySlotsDto> {
    const branch = await this.branches.resolve(query.branch);
    return this.lookups.slots(branch, query);
  }

  /** P3.PUB.04 */
  @Get('availability/next')
  @Public()
  @PublicLimit(PUBLIC_AVAILABILITY_BUCKET, { ssr: 'exempt' })
  @Header('Cache-Control', 'no-store')
  async next(
    @ZQuery(publicAvailabilityNextQuerySchema) query: PublicAvailabilityNextQuery,
  ): Promise<PublicAvailabilityNextDto> {
    const branch = await this.branches.resolve(query.branch);
    return this.lookups.next(branch, query);
  }

  /** P3.PUB.05 */
  @Post('quote')
  @HttpCode(200)
  @Public()
  @PublicLimit(PUBLIC_READ_BUCKET, { ssr: 'exempt' })
  @Header('Cache-Control', 'no-store')
  async quote(
    @ZBody(publicQuoteRequestSchema) body: PublicQuoteRequest,
  ): Promise<PublicQuoteDto> {
    const branch = await this.branches.resolve(body.branch);
    return this.lookups.quote(branch, body);
  }
}
