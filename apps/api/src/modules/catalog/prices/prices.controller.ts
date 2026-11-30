import { Controller, Get, Param, Put } from '@nestjs/common';
import {
  type PriceGridDto,
  type PriceGridQuery,
  type PriceGridWrite,
  type PriceHistoryQuery,
  type PriceRowPageDto,
  priceGridQuerySchema,
  priceGridWriteSchema,
  priceHistoryQuerySchema,
} from '@point/shared';

import { Can, CanView } from '../../../common/access/declarations.js';
import { PrismaService } from '../../../common/database/prisma.service.js';
import { ZBody, ZQuery } from '../../../common/http/zod-validation.pipe.js';
import { Audited } from '../../platform/index.js';
import { PriceGridReader } from './price-grid-reader.js';
import { PRICE_SET, PriceGridWriter } from './price-grid-writer.js';

// The price grid endpoints of add-service-prices (design D2 · API-PERM-02): one access declaration each. The
// reads need `price.view⁺` covering the branch of the query — a code that does not reach it is 404, no code
// at all 403 `forbidden` with `context.required` (spec "Price management needs the three price codes").
// The write P2.PRC.02 needs `price.update` at the branch of its body: a code that does not reach it is 403
// `forbidden` with `context.required` (API-PERM-03). Copy and withdraw (P2.PRC.04 / 05) follow.
@Controller('v1')
export class PricesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reader: PriceGridReader,
    private readonly writer: PriceGridWriter,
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

  /** P2.PRC.02 — replaces the whole grid of a branch and location from `effective_from`; `warnings` is [] here. */
  @Put('services/:id/prices')
  @Can('price.update', { branch: 'body.branch_id' })
  @Audited({ actions: [PRICE_SET] })
  async write(
    @Param('id') id: string,
    @ZBody(priceGridWriteSchema) body: PriceGridWrite,
  ): Promise<PriceGridDto & { warnings: never[] }> {
    return { ...(await this.writer.put(id, body)), warnings: [] };
  }
}
