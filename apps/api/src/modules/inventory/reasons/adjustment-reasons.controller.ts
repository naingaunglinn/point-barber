import { Controller, Get, HttpCode, Param, Patch, Post, Put, Res } from '@nestjs/common';
import {
  type AdjustmentReason,
  type AdjustmentReasonCreate,
  type AdjustmentReasonList,
  type AdjustmentReasonListQuery,
  type AdjustmentReasonRename,
  AdjustmentReasonStatus,
  type AdjustmentReasonStatusChange,
  type IdsOrder,
  adjustmentReasonCreateSchema,
  adjustmentReasonListQuerySchema,
  adjustmentReasonRenameSchema,
  adjustmentReasonStatusSchema,
  idsOrderSchema,
} from '@point/shared';
import type { Response } from 'express';

import { AccessContext } from '../../../common/access/access-context.js';
import { Can, Staff } from '../../../common/access/declarations.js';
import { PrismaService } from '../../../common/database/prisma.service.js';
import { TransactionRunner } from '../../../common/database/transaction-runner.js';
import { ZBody, ZQuery } from '../../../common/http/zod-validation.pipe.js';
import { Audited } from '../../platform/index.js';
import { AdjustmentReasonReads } from './adjustment-reason-reads.js';
import {
  ADJUSTMENT_REASON_CREATE,
  ADJUSTMENT_REASON_DISABLE,
  ADJUSTMENT_REASON_ENABLE,
  ADJUSTMENT_REASON_REORDER,
  ADJUSTMENT_REASON_UPDATE,
  AdjustmentReasonWrites,
} from './adjustment-reason-writes.js';

// P6.RSN.01 – 05 (API Part 6 §5 · add-product-catalogue design D2 · 🔒 D-STK-05): one access declaration each
// (API-PERM-02 · CG-API-02). The list is open to every signed-in staff member (the adjustment dialogs of the
// stock screens read it); the disabled rows are a management read. The writes are company master, so each
// needs its code at company scope (API-PERM-07 · ADR-012): a branch-scope holder gets 403
// `company_scope_required`, a caller without the code 403 `forbidden`. A reason is never deleted or archived,
// so there is no such route. `order` is registered before `:id` (design D2).
@Controller('v1/stock-adjustment-reasons')
export class AdjustmentReasonsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly runner: TransactionRunner,
    private readonly reads: AdjustmentReasonReads,
    private readonly writes: AdjustmentReasonWrites,
  ) {}

  /**
   * P6.RSN.01 — every signed-in staff member (the adjustment dialogs); `status=0` is a management read:
   * any `stock_adjustment_reason.*` code at any scope (API-PERM-03), checked here with the guard's own
   * decision before anything is read.
   */
  @Get()
  @Staff()
  async list(
    @ZQuery(adjustmentReasonListQuerySchema) query: AdjustmentReasonListQuery,
  ): Promise<AdjustmentReasonList> {
    if (query.status.includes(AdjustmentReasonStatus.INACTIVE)) {
      AccessContext.requireViewScope('stock_adjustment_reason');
    }
    return { items: await this.reads.list(this.prisma, query) };
  }

  /** P6.RSN.02 — `stock_adjustment_reason.create` at company scope; 201 + Location (API-DATA-10). */
  @Post()
  @Can('stock_adjustment_reason.create', { level: 'company' })
  @Audited({ actions: [ADJUSTMENT_REASON_CREATE] })
  async create(
    @ZBody(adjustmentReasonCreateSchema) body: AdjustmentReasonCreate,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AdjustmentReason> {
    const reason = await this.runner.run((tx) => this.writes.create(tx, body));
    res.location(`/api/v1/stock-adjustment-reasons/${reason.id}`);
    return reason;
  }

  /** P6.RSN.05 — `stock_adjustment_reason.update` at company scope; registered before `…/:id`. */
  @Put('order')
  @Can('stock_adjustment_reason.update', { level: 'company' })
  @Audited({ actions: [ADJUSTMENT_REASON_REORDER] })
  async reorder(@ZBody(idsOrderSchema) body: IdsOrder): Promise<AdjustmentReasonList> {
    return { items: await this.runner.run((tx) => this.writes.reorder(tx, body)) };
  }

  /** P6.RSN.03 — `stock_adjustment_reason.update` at company scope; a rename, `expected_updated_at` required. */
  @Patch(':id')
  @Can('stock_adjustment_reason.update', { level: 'company' })
  @Audited({ actions: [ADJUSTMENT_REASON_UPDATE] })
  rename(
    @Param('id') id: string,
    @ZBody(adjustmentReasonRenameSchema) body: AdjustmentReasonRename,
  ): Promise<AdjustmentReason> {
    return this.runner.run((tx) => this.writes.rename(tx, id, body));
  }

  /** P6.RSN.04 — `stock_adjustment_reason.delete` at company scope; disable or enable, never delete; 200. */
  @Post(':id/status')
  @HttpCode(200)
  @Can('stock_adjustment_reason.delete', { level: 'company' })
  @Audited({ actions: [ADJUSTMENT_REASON_DISABLE, ADJUSTMENT_REASON_ENABLE] })
  setStatus(
    @Param('id') id: string,
    @ZBody(adjustmentReasonStatusSchema) body: AdjustmentReasonStatusChange,
  ): Promise<AdjustmentReason> {
    return this.runner.run((tx) => this.writes.setStatus(tx, id, body));
  }
}
