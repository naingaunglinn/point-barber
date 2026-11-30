import { Controller, Get, Param } from '@nestjs/common';
import {
  type PriceGridDto,
  type PriceGridQuery,
  type PriceHistoryQuery,
  type PriceRowPageDto,
  priceGridQuerySchema,
  priceHistoryQuerySchema,
} from '@point/shared';

import { CanView } from '../../../common/access/declarations.js';
import { PrismaService } from '../../../common/database/prisma.service.js';
import { ZQuery } from '../../../common/http/zod-validation.pipe.js';
import { PriceGridReader } from './price-grid-reader.js';

// The price grid endpoints of add-service-prices (design D2 · API-PERM-02): one access declaration each. The
// reads need `price.view⁺` covering the branch of the query — a code that does not reach it is 404, no code
// at all 403 `forbidden` with `context.required` (spec "Price management needs the three price codes").
// The writes (P2.PRC.02 / 04 / 05) follow in the next part of the change.
@Controller('v1')
export class PricesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reader: PriceGridReader,
  ) {}

  /** P2.PRC.01 */
  @Get('services/:id/prices')
  @CanView('price', { branch: 'query.branch_id' })
  grid(
    @Param('id') id: string,
    @ZQuery(priceGridQuerySchema) query: PriceGridQuery,
  ): Promise<PriceGridDto> {
    return this.reader.read(this.prisma, id, query);
  }

  /** P2.PRC.03 */
  @Get('services/:id/prices/history')
  @CanView('price', { branch: 'query.branch_id' })
  history(
    @Param('id') id: string,
    @ZQuery(priceHistoryQuerySchema) query: PriceHistoryQuery,
  ): Promise<PriceRowPageDto> {
    return this.reader.history(this.prisma, id, query);
  }
}
