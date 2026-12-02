import { Controller, Get, Param, Post, Res } from '@nestjs/common';
import {
  type CursorPage,
  type DiscountCode,
  type DiscountCodeCreateBody,
  type DiscountCodeListQuery,
  discountCodeCreateSchema,
  discountCodeListQuerySchema,
} from '@point/shared';
import type { Response } from 'express';

import { Can, CanView } from '../../../common/access/declarations.js';
import { ZBody, ZQuery } from '../../../common/http/zod-validation.pipe.js';
import { Audited } from '../../platform/index.js';
import { DISCOUNT_CODE_CREATE, DiscountCodes } from './discount-codes.js';

// The P4.DSC list, detail and create endpoints of add-discount-codes (design D2; edit, archive, restore and the
// checkout list follow in PR A2b): one access declaration each (API-PERM-02 ·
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
}
