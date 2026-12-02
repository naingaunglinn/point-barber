import { Controller, Get, HttpCode, Param, Patch, Post, Res } from '@nestjs/common';
import {
  type AvailableCode,
  type AvailableQuery,
  type CursorPage,
  type DiscountCode,
  type DiscountCodeCreateBody,
  type DiscountCodeListQuery,
  type DiscountCodeUpdateBody,
  availableQuerySchema,
  discountCodeCreateSchema,
  discountCodeListQuerySchema,
  discountCodeUpdateSchema,
} from '@point/shared';
import type { Response } from 'express';

import { AccessContext } from '../../../common/access/access-context.js';
import { Can, CanView, Staff } from '../../../common/access/declarations.js';
import { ZBody, ZQuery } from '../../../common/http/zod-validation.pipe.js';
import { Audited } from '../../platform/index.js';
import {
  DISCOUNT_CODE_ARCHIVE,
  DISCOUNT_CODE_CREATE,
  DISCOUNT_CODE_RESTORE,
  DISCOUNT_CODE_UPDATE,
  DiscountCodes,
} from './discount-codes.js';

// The seven P4.DSC endpoints of add-discount-codes (design D2): one access declaration each (API-PERM-02 ·
// CG-API-02); the master is company scope, so a write needs its code at company scope (API-PERM-07 ·
// ADR-012 · owner B7 a); every handler calls one service method (CG-API-01).
@Controller('v1/discount-codes')
export class DiscountCodesController {
  constructor(private readonly codes: DiscountCodes) {}

  /** P4.DSC.01 — any `discount.*` code at any scope reads the whole company list. */
  @Get()
  @CanView('discount')
  list(
    @ZQuery(discountCodeListQuerySchema) query: DiscountCodeListQuery,
  ): Promise<CursorPage<DiscountCode>> {
    return this.codes.list(query);
  }

  /** P4.DSC.02 — the checkout list; any signed-in staff member, read scope applied by the service. */
  @Get('available')
  @Staff()
  available(
    @ZQuery(availableQuerySchema) query: AvailableQuery,
  ): Promise<{ items: AvailableCode[] }> {
    return this.codes.available(query, AccessContext.scope());
  }

  /** P4.DSC.04 */
  @Get(':id')
  @CanView('discount')
  read(@Param('id') id: string): Promise<DiscountCode> {
    return this.codes.read(id);
  }

  /** P4.DSC.03 — `discount.create` at company scope; 201 + Location (API-DATA-10). */
  @Post()
  @Can('discount.create', { level: 'company' })
  @Audited({ actions: [DISCOUNT_CODE_CREATE] })
  async create(
    @ZBody(discountCodeCreateSchema) body: DiscountCodeCreateBody,
    @Res({ passthrough: true }) res: Response,
  ): Promise<DiscountCode> {
    const code = await this.codes.create(body);
    res.location(`/api/v1/discount-codes/${code.id}`);
    return code;
  }

  /** P4.DSC.05 — `discount.update` at company scope; partial, `expected_updated_at` required. */
  @Patch(':id')
  @Can('discount.update', { level: 'company' })
  @Audited({ actions: [DISCOUNT_CODE_UPDATE] })
  update(
    @Param('id') id: string,
    @ZBody(discountCodeUpdateSchema) body: DiscountCodeUpdateBody,
  ): Promise<DiscountCode> {
    return this.codes.update(id, body);
  }

  /** P4.DSC.06 — `discount.delete` at company scope; archive, never delete (D-DAT-05). */
  @Post(':id/archive')
  @HttpCode(200)
  @Can('discount.delete', { level: 'company' })
  @Audited({ actions: [DISCOUNT_CODE_ARCHIVE] })
  archive(@Param('id') id: string): Promise<DiscountCode> {
    return this.codes.archive(id);
  }

  /** P4.DSC.07 */
  @Post(':id/restore')
  @HttpCode(200)
  @Can('discount.delete', { level: 'company' })
  @Audited({ actions: [DISCOUNT_CODE_RESTORE] })
  restore(@Param('id') id: string): Promise<DiscountCode> {
    return this.codes.restore(id);
  }
}
