import { Controller, Get, HttpCode, Param, Patch, Post, Res } from '@nestjs/common';
import {
  type Product,
  type ProductCreate,
  type ProductList,
  type ProductListQuery,
  type ProductUpdate,
  productCreateSchema,
  productListQuerySchema,
  productUpdateSchema,
} from '@point/shared';
import type { Response } from 'express';

import { AccessContext } from '../../../common/access/access-context.js';
import { Can, CanView } from '../../../common/access/declarations.js';
import { PrismaService } from '../../../common/database/prisma.service.js';
import { TransactionRunner } from '../../../common/database/transaction-runner.js';
import { ZBody, ZQuery } from '../../../common/http/zod-validation.pipe.js';
import { Audited } from '../../platform/index.js';
import { ProductReads } from './product-reads.js';
import {
  PRODUCT_ARCHIVE,
  PRODUCT_CREATE,
  PRODUCT_RESTORE,
  PRODUCT_UPDATE,
  ProductWrites,
} from './product-writes.js';

// P6.PRD.01 and P6.PRD.03 – 07 (API Part 6 §3 · add-product-catalogue design D2): one access declaration
// each (API-PERM-02 · CG-API-02). The two reads are management reads — any `product.*` code at any scope
// (API-PERM-03); a caller with none gets 403 `forbidden` with `context.required` = `product.view`. The
// writes are company master, so each needs its code at company scope (API-PERM-07 · ADR-012): a
// branch-scope holder gets 403 `company_scope_required`. Order of checks: guard (403) → Zod (400) → the
// row under its lock (404) → Zawgyi (400) → business rules (409 / 422). The product picker
// (P6.PRD.02) comes with #56 and is registered before `:id`.
@Controller('v1/products')
export class ProductsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly runner: TransactionRunner,
    private readonly reads: ProductReads,
    private readonly writes: ProductWrites,
  ) {}

  /** P6.PRD.01 — filters, sort and a keyset page; `stock` for a `branch_id` the caller's grant reaches. */
  @Get()
  @CanView('product')
  list(@ZQuery(productListQuerySchema) query: ProductListQuery): Promise<ProductList> {
    return this.reads.list(this.prisma, query, AccessContext.scope());
  }

  /** P6.PRD.03 — `product.create` at company scope; 201 + Location (API-DATA-10). */
  @Post()
  @Can('product.create', { level: 'company' })
  @Audited({ actions: [PRODUCT_CREATE] })
  async create(
    @ZBody(productCreateSchema) body: ProductCreate,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Product> {
    const product = await this.runner.run((tx) => this.writes.create(tx, body));
    res.location(`/api/v1/products/${product.id}`);
    return product;
  }

  /** P6.PRD.04 — one product with its stock per branch of the caller's grant; archived rows too. */
  @Get(':id')
  @CanView('product')
  get(@Param('id') id: string): Promise<Product> {
    return this.reads.get(
      this.prisma,
      id,
      AccessContext.scope(),
      AccessContext.viewScope('purchase'),
    );
  }

  /** P6.PRD.05 — `product.update` at company scope; partial, `expected_updated_at` required. */
  @Patch(':id')
  @Can('product.update', { level: 'company' })
  @Audited({ actions: [PRODUCT_UPDATE] })
  update(
    @Param('id') id: string,
    @ZBody(productUpdateSchema) body: ProductUpdate,
  ): Promise<Product> {
    return this.runner.run((tx) => this.writes.update(tx, id, body));
  }

  /** P6.PRD.06 — `product.delete` at company scope; archive, never delete (D-DAT-05); 200, not 201. */
  @Post(':id/archive')
  @HttpCode(200)
  @Can('product.delete', { level: 'company' })
  @Audited({ actions: [PRODUCT_ARCHIVE] })
  archive(@Param('id') id: string): Promise<Product> {
    return this.runner.run((tx) => this.writes.archive(tx, id));
  }

  /** P6.PRD.07 — `product.delete` at company scope; 200 with the row. */
  @Post(':id/restore')
  @HttpCode(200)
  @Can('product.delete', { level: 'company' })
  @Audited({ actions: [PRODUCT_RESTORE] })
  restore(@Param('id') id: string): Promise<Product> {
    return this.runner.run((tx) => this.writes.restore(tx, id));
  }
}
