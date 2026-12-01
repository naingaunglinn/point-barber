import { Controller, Get, HttpCode, Param, Patch, Post, Put, Res } from '@nestjs/common';
import {
  type IdsOrder,
  type ProductCategory,
  type ProductCategoryCreate,
  type ProductCategoryList,
  type ProductCategoryListQuery,
  type ProductCategoryUpdate,
  ProductCategoryStatus,
  idsOrderSchema,
  productCategoryCreateSchema,
  productCategoryListQuerySchema,
  productCategoryUpdateSchema,
} from '@point/shared';
import type { Response } from 'express';

import { AccessContext } from '../../../common/access/access-context.js';
import { Can, Staff } from '../../../common/access/declarations.js';
import { PrismaService } from '../../../common/database/prisma.service.js';
import { TransactionRunner } from '../../../common/database/transaction-runner.js';
import { ZBody, ZQuery } from '../../../common/http/zod-validation.pipe.js';
import { Audited } from '../../platform/index.js';
import { ProductCategoryReads } from './product-category-reads.js';
import {
  PRODUCT_CATEGORY_ARCHIVE,
  PRODUCT_CATEGORY_CREATE,
  PRODUCT_CATEGORY_REORDER,
  PRODUCT_CATEGORY_RESTORE,
  PRODUCT_CATEGORY_UPDATE,
  ProductCategoryWrites,
} from './product-category-writes.js';

// P6.CAT.01 – 06 (API Part 6 §2 · add-product-catalogue design D2): one access declaration each
// (API-PERM-02 · CG-API-02). The writes are company master, so each needs its code at company scope
// (API-PERM-07 · ADR-012): a branch-scope holder gets 403 `company_scope_required`, a caller without the
// code 403 `forbidden`. Order of checks: guard (403) → Zod (400) → the row under its lock (404) →
// Zawgyi (400) → business rules (409 / 422).
@Controller('v1/product-categories')
export class ProductCategoriesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly runner: TransactionRunner,
    private readonly reads: ProductCategoryReads,
    private readonly writes: ProductCategoryWrites,
  ) {}

  /**
   * P6.CAT.01 — every signed-in staff member (the pickers); `status=0` and `include_archived=true` are
   * management reads: any `product.*` code at any scope (API-PERM-03), checked here with the guard's own
   * decision before anything is read.
   */
  @Get()
  @Staff()
  async list(
    @ZQuery(productCategoryListQuerySchema) query: ProductCategoryListQuery,
  ): Promise<ProductCategoryList> {
    if (query.include_archived || query.status.includes(ProductCategoryStatus.INACTIVE)) {
      AccessContext.requireViewScope('product');
    }
    return { items: await this.reads.list(this.prisma, query) };
  }

  /** P6.CAT.02 — `product.create` at company scope; 201 + Location (API-DATA-10). */
  @Post()
  @Can('product.create', { level: 'company' })
  @Audited({ actions: [PRODUCT_CATEGORY_CREATE] })
  async create(
    @ZBody(productCategoryCreateSchema) body: ProductCategoryCreate,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ProductCategory> {
    const category = await this.runner.run((tx) => this.writes.create(tx, body));
    res.location(`/api/v1/product-categories/${category.id}`);
    return category;
  }

  /** P6.CAT.06 — `product.update` at company scope; registered before `…/:id` (design D2). */
  @Put('order')
  @Can('product.update', { level: 'company' })
  @Audited({ actions: [PRODUCT_CATEGORY_REORDER] })
  async reorder(@ZBody(idsOrderSchema) body: IdsOrder): Promise<ProductCategoryList> {
    return { items: await this.runner.run((tx) => this.writes.reorder(tx, body)) };
  }

  /** P6.CAT.03 — `product.update` at company scope; partial, `expected_updated_at` required. */
  @Patch(':id')
  @Can('product.update', { level: 'company' })
  @Audited({ actions: [PRODUCT_CATEGORY_UPDATE] })
  update(
    @Param('id') id: string,
    @ZBody(productCategoryUpdateSchema) body: ProductCategoryUpdate,
  ): Promise<ProductCategory> {
    return this.runner.run((tx) => this.writes.update(tx, id, body));
  }

  /** P6.CAT.04 — `product.delete` at company scope; archive, never delete (D-DAT-05); 200, not 201. */
  @Post(':id/archive')
  @HttpCode(200)
  @Can('product.delete', { level: 'company' })
  @Audited({ actions: [PRODUCT_CATEGORY_ARCHIVE] })
  archive(@Param('id') id: string): Promise<ProductCategory> {
    return this.runner.run((tx) => this.writes.archive(tx, id));
  }

  /** P6.CAT.05 — `product.delete` at company scope; 200 with the row. */
  @Post(':id/restore')
  @HttpCode(200)
  @Can('product.delete', { level: 'company' })
  @Audited({ actions: [PRODUCT_CATEGORY_RESTORE] })
  restore(@Param('id') id: string): Promise<ProductCategory> {
    return this.runner.run((tx) => this.writes.restore(tx, id));
  }
}
