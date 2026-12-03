import { Controller, Get, Param, Post } from '@nestjs/common';
import {
  type CursorPage,
  type RefundCreate,
  type RefundDto,
  type RefundListItemDto,
  type RefundListQuery,
  refundCreateSchema,
  refundListQuerySchema,
} from '@point/shared';

import { AccessContext } from '../../../common/access/access-context.js';
import { Can, Staff } from '../../../common/access/declarations.js';
import { toReadScope } from '../../../common/access/read-scope.js';
import { PrismaService } from '../../../common/database/prisma.service.js';
import { ZBody, ZQuery } from '../../../common/http/zod-validation.pipe.js';
import { Audited, IdempotencyKey, Idempotent } from '../../platform/index.js';
import { SaleViewers } from '../view/sale-viewers.js';
import { REFUND_CREATE, Refunds } from './refunds.js';

// The refund routes (add-refunds design D2): the create needs `sale.refund`; the reads P4.RFD.01 and P4.RFD.03 `sale.view` (branch data). The list
// is filtered by the branches the caller reads (a `branch_id` outside them is an empty page); the detail
// is decided by the refund loader (404 outside the scope, API-PERM-03).
@Controller('v1/refunds')
export class RefundsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly refunds: Refunds,
    private readonly viewers: SaleViewers,
  ) {}

  /**
   * P4.RFD.02 — `sale.refund` (not any other `sale.*` code) at the branch of the sale named by
   * `sale_id` (D2); 201 with the refund, 200 on a replay of the key (API-IDEM-01).
   */
  @Post()
  @Can('sale.refund', { branch: 'body.sale_id→entity.branch_id' })
  @Idempotent()
  @Audited({ actions: [REFUND_CREATE] })
  async create(
    @ZBody(refundCreateSchema) body: RefundCreate,
    @IdempotencyKey() key: string,
  ): Promise<RefundDto> {
    const { actor } = await this.viewers.current();
    return (await this.refunds.create(actor.user_id, body, key)).refund;
  }

  /** P4.RFD.01 — the refunds of the branches `sale.view` reaches (not any other `sale.*` code), newest first. */
  @Get()
  @Staff()
  list(
    @ZQuery(refundListQuerySchema) query: RefundListQuery,
  ): Promise<CursorPage<RefundListItemDto>> {
    return this.refunds.list(
      this.prisma,
      toReadScope(AccessContext.requireCodeScope('sale.view')),
      query,
    );
  }

  /** P4.RFD.03 — one refund with its items. */
  @Get(':id')
  @Can('sale.view', { branch: 'params.id→entity.branch_id' })
  get(@Param('id') id: string): Promise<RefundDto> {
    return this.refunds.get(this.prisma, id);
  }
}
