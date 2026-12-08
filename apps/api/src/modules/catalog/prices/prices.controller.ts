import { Controller, Get, HttpCode, Param, Post, Put } from '@nestjs/common';
import {
  type PriceGridDto,
  type PriceGridQuery,
  type PriceCopyRequest,
  type PriceGridWrite,
  type PriceHistoryQuery,
  type PriceRowPageDto,
  type PriceWithdrawRequest,
  priceCopyRequestSchema,
  priceGridQuerySchema,
  priceGridWriteSchema,
  priceHistoryQuerySchema,
  priceWithdrawRequestSchema,
  type WarningDto,
} from '@point/shared';

import { Can, CanView } from '../../../common/access/declarations.js';
import { PrismaService } from '../../../common/database/prisma.service.js';
import { ZBody, ZQuery } from '../../../common/http/zod-validation.pipe.js';
import { Audited } from '../../platform/index.js';
import { PriceGridReader } from './price-grid-reader.js';
import { PriceCopy, type PriceCopyResult } from './price-copy.js';
import { PRICE_COPY, PRICE_SET, PRICE_WITHDRAW, PriceGridWriter } from './price-grid-writer.js';
import { PriceWithdraw } from './price-withdraw.js';

// The price grid endpoints of add-service-prices (design D2 · API-PERM-02): one access declaration each. The
// reads need `price.view⁺` covering the branch of the query — a code that does not reach it is 404, no code
// at all 403 `forbidden` with `context.required` (spec "Price management needs the three price codes").
// The write P2.PRC.02 needs `price.update` at the branch of its body: a code that does not reach it is 403
// `forbidden` with `context.required` (API-PERM-03). The copy (P2.PRC.04) needs `price.update` at both of its
// branches, the withdraw (P2.PRC.05) `price.delete` at its branch.
@Controller('v1')
export class PricesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reader: PriceGridReader,
    private readonly writer: PriceGridWriter,
    private readonly copier: PriceCopy,
    private readonly withdrawer: PriceWithdraw,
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

  /** P2.PRC.02 — replaces the whole grid of a branch and location from `effective_from`; `warnings` hold `price_raised_with_bookings` (design D4). */
  @Put('services/:id/prices')
  @Can('price.update', { branch: 'body.branch_id' })
  @Audited({ actions: [PRICE_SET] })
  async write(
    @Param('id') id: string,
    @ZBody(priceGridWriteSchema) body: PriceGridWrite,
  ): Promise<PriceGridDto & { warnings: WarningDto[] }> {
    return this.writer.put(id, body);
  }

  /** P2.PRC.04 — the grid effective today at `from_branch_id` becomes the target's grid from `effective_from`. */
  @Post('services/:id/prices/copy')
  @HttpCode(200)
  @Can('price.update', { branch: 'body.from_branch_id|body.to_branch_id' })
  @Audited({ actions: [PRICE_COPY] })
  copy(
    @Param('id') id: string,
    @ZBody(priceCopyRequestSchema) body: PriceCopyRequest,
  ): Promise<PriceCopyResult> {
    return this.copier.copy(id, body);
  }

  /** P2.PRC.05 — withdraws the scheduled grid that starts on `effective_from`; answers the grid as of today. */
  @Post('services/:id/prices/withdraw')
  @HttpCode(200)
  @Can('price.delete', { branch: 'body.branch_id' })
  @Audited({ actions: [PRICE_WITHDRAW] })
  withdraw(
    @Param('id') id: string,
    @ZBody(priceWithdrawRequestSchema) body: PriceWithdrawRequest,
  ): Promise<PriceGridDto> {
    return this.withdrawer.withdraw(id, body);
  }
}
