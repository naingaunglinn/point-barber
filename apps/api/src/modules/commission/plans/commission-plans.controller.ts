import { Controller, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import {
  type CommissionPlan,
  type CommissionPlanCreate,
  type CommissionPlanNewVersion,
  type CommissionPlanUpdate,
  type CommissionPlansQuery,
  commissionPlanCreateSchema,
  commissionPlanNewVersionSchema,
  commissionPlanUpdateSchema,
  commissionPlansQuerySchema,
} from '@point/shared';

import { Can, CanView } from '../../../common/access/declarations.js';
import { TransactionRunner } from '../../../common/database/transaction-runner.js';
import { ZBody, ZQuery } from '../../../common/http/zod-validation.pipe.js';
import { Audited } from '../../platform/index.js';
import { CommissionPlanLifecycle } from './commission-plan-lifecycle.js';
import { PLAN_ARCHIVE, PLAN_NEW_VERSION, PLAN_RESTORE } from './commission-plan-lifecycle.js';
import { CommissionPlanReads } from './commission-plan-reads.js';
import { PLAN_UPDATE, CommissionPlanUpdates } from './commission-plan-updates.js';
import { CommissionPlanWrites, PLAN_CREATE } from './commission-plan-writes.js';

// P5.COM.01 – 07 (API Part 5 §2 · add-commission-plans design D8): commission data is private, so every
// route is `level: 'private'` — company scope only, 403 `company_scope_required` for a branch-scope holder,
// lists included (P5-RULE-01 · API-PERM-03). One access declaration each (API-PERM-02 · CG-API-02).
@Controller('v1/commission-plans')
export class CommissionPlansController {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly reads: CommissionPlanReads,
    private readonly writes: CommissionPlanWrites,
    private readonly updates: CommissionPlanUpdates,
    private readonly lifecycle: CommissionPlanLifecycle,
  ) {}

  /** P5.COM.01 — `commission.view` or any other code of the module (the view-plus rule). */
  @Get()
  @CanView('commission', { level: 'private' })
  async list(
    @ZQuery(commissionPlansQuerySchema) query: CommissionPlansQuery,
  ): Promise<{ items: CommissionPlan[] }> {
    return { items: await this.runner.run((tx) => this.reads.list(tx, query)) };
  }

  /** P5.COM.03 — the same access as the list. */
  @Get(':id')
  @CanView('commission', { level: 'private' })
  detail(@Param('id') id: string): Promise<CommissionPlan> {
    return this.runner.run((tx) => this.reads.detail(tx, id));
  }

  /** P5.COM.02 — `commission.create`. */
  @Post()
  @Can('commission.create', { level: 'private' })
  @Audited({ actions: [PLAN_CREATE] })
  create(@ZBody(commissionPlanCreateSchema) body: CommissionPlanCreate): Promise<CommissionPlan> {
    return this.runner.run((tx) => this.writes.create(tx, body));
  }

  /** P5.COM.04 — `commission.update`; `expected_updated_at` is required (API-IDEM-04). */
  @Patch(':id')
  @Can('commission.update', { level: 'private' })
  @Audited({ actions: [PLAN_UPDATE] })
  update(
    @Param('id') id: string,
    @ZBody(commissionPlanUpdateSchema) body: CommissionPlanUpdate,
  ): Promise<CommissionPlan> {
    return this.runner.run((tx) => this.updates.update(tx, id, body));
  }

  /** P5.COM.05 — `commission.create`: a copy is a new plan; 201. */
  @Post(':id/new-version')
  @Can('commission.create', { level: 'private' })
  @Audited({ actions: [PLAN_NEW_VERSION] })
  newVersion(
    @Param('id') id: string,
    @ZBody(commissionPlanNewVersionSchema) body: CommissionPlanNewVersion,
  ): Promise<CommissionPlan> {
    return this.runner.run((tx) => this.lifecycle.newVersion(tx, id, body));
  }

  /** P5.COM.06 — `commission.delete`; 200, not 201. */
  @Post(':id/archive')
  @HttpCode(200)
  @Can('commission.delete', { level: 'private' })
  @Audited({ actions: [PLAN_ARCHIVE] })
  archive(@Param('id') id: string): Promise<CommissionPlan> {
    return this.runner.run((tx) => this.lifecycle.archive(tx, id));
  }

  /** P5.COM.07 — `commission.delete`; 200, not 201. */
  @Post(':id/restore')
  @HttpCode(200)
  @Can('commission.delete', { level: 'private' })
  @Audited({ actions: [PLAN_RESTORE] })
  restore(@Param('id') id: string): Promise<CommissionPlan> {
    return this.runner.run((tx) => this.lifecycle.restore(tx, id));
  }
}
