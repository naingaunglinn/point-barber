import { Controller, Get, Param } from '@nestjs/common';
import {
  type CursorPage,
  type RefundDto,
  type RefundListItemDto,
  type RefundListQuery,
  refundListQuerySchema,
} from '@point/shared';

import { AccessContext } from '../../../common/access/access-context.js';
import { Can, Staff } from '../../../common/access/declarations.js';
import { toReadScope } from '../../../common/access/read-scope.js';
import { PrismaService } from '../../../common/database/prisma.service.js';
import { ZQuery } from '../../../common/http/zod-validation.pipe.js';
import { Refunds } from './refunds.js';

// The refund reads P4.RFD.01 and P4.RFD.03 (add-refunds design D2): `sale.view` (branch data). The list
// is filtered by the branches the caller reads (a `branch_id` outside them is an empty page); the detail
// is decided by the refund loader (404 outside the scope, API-PERM-03).
@Controller('v1/refunds')
export class RefundsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly refunds: Refunds,
  ) {}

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
