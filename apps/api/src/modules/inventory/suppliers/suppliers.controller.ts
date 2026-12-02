import { Controller, Get, HttpCode, Param, Patch, Post, Res } from '@nestjs/common';
import {
  type Supplier,
  type SupplierCreate,
  type SupplierList,
  type SupplierListQuery,
  type SupplierUpdate,
  supplierCreateSchema,
  supplierListQuerySchema,
  supplierUpdateSchema,
} from '@point/shared';
import type { Response } from 'express';

import { Can, CanView } from '../../../common/access/declarations.js';
import { PrismaService } from '../../../common/database/prisma.service.js';
import { TransactionRunner } from '../../../common/database/transaction-runner.js';
import { ZBody, ZQuery } from '../../../common/http/zod-validation.pipe.js';
import { Audited } from '../../platform/index.js';
import { SupplierReads } from './supplier-reads.js';
import {
  SUPPLIER_ARCHIVE,
  SUPPLIER_CREATE,
  SUPPLIER_RESTORE,
  SUPPLIER_UPDATE,
  SupplierWrites,
} from './supplier-writes.js';

// P6.SUP.01 and P6.SUP.03 – 07 (API Part 6 §4 · add-product-catalogue design D2): one access declaration
// each (API-PERM-02 · CG-API-02). The two reads are management reads — any `supplier.*` code at any scope
// (API-PERM-03); a caller with none gets 403 `forbidden` with `context.required` = `supplier.view`. The
// writes are company master, so each needs its code at company scope (API-PERM-07 · ADR-012): a
// branch-scope holder gets 403 `company_scope_required`. Order of checks: guard (403) → Zod (400) → the
// row under its lock (404) → Zawgyi (400) → business rules (409). The supplier picker (P6.SUP.02, `add-
// purchases`) is its own controller on `v1/suppliers/picker`; `InventoryModule` lists it before this one,
// and a non-uuid `:id` is 404 here, so the picker is never read as a supplier id.
@Controller('v1/suppliers')
export class SuppliersController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly runner: TransactionRunner,
    private readonly reads: SupplierReads,
    private readonly writes: SupplierWrites,
  ) {}

  /** P6.SUP.01 — `q` on name and phone, `status`, `include_archived`, a keyset page with `total`. */
  @Get()
  @CanView('supplier')
  list(@ZQuery(supplierListQuerySchema) query: SupplierListQuery): Promise<SupplierList> {
    return this.reads.list(this.prisma, query);
  }

  /** P6.SUP.03 — `supplier.create` at company scope; 201 + Location (API-DATA-10). */
  @Post()
  @Can('supplier.create', { level: 'company' })
  @Audited({ actions: [SUPPLIER_CREATE] })
  async create(
    @ZBody(supplierCreateSchema) body: SupplierCreate,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Supplier> {
    const supplier = await this.runner.run((tx) => this.writes.create(tx, body));
    res.location(`/api/v1/suppliers/${supplier.id}`);
    return supplier;
  }

  /** P6.SUP.04 — one supplier, archived ones included. */
  @Get(':id')
  @CanView('supplier')
  get(@Param('id') id: string): Promise<Supplier> {
    return this.reads.get(this.prisma, id);
  }

  /** P6.SUP.05 — `supplier.update` at company scope; partial, `expected_updated_at` required. */
  @Patch(':id')
  @Can('supplier.update', { level: 'company' })
  @Audited({ actions: [SUPPLIER_UPDATE] })
  update(
    @Param('id') id: string,
    @ZBody(supplierUpdateSchema) body: SupplierUpdate,
  ): Promise<Supplier> {
    return this.runner.run((tx) => this.writes.update(tx, id, body));
  }

  /** P6.SUP.06 — `supplier.delete` at company scope; archive, never delete (D-DAT-05); 200, not 201. */
  @Post(':id/archive')
  @HttpCode(200)
  @Can('supplier.delete', { level: 'company' })
  @Audited({ actions: [SUPPLIER_ARCHIVE] })
  archive(@Param('id') id: string): Promise<Supplier> {
    return this.runner.run((tx) => this.writes.archive(tx, id));
  }

  /** P6.SUP.07 — `supplier.delete` at company scope; 200 with the row. */
  @Post(':id/restore')
  @HttpCode(200)
  @Can('supplier.delete', { level: 'company' })
  @Audited({ actions: [SUPPLIER_RESTORE] })
  restore(@Param('id') id: string): Promise<Supplier> {
    return this.runner.run((tx) => this.writes.restore(tx, id));
  }
}
