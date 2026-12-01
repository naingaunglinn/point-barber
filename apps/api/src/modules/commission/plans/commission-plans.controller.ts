import { Controller, Get, Post } from '@nestjs/common';
import {
  type CommissionPlan,
  type CommissionPlanCreate,
  type CommissionPlansQuery,
  commissionPlanCreateSchema,
  commissionPlansQuerySchema,
} from '@point/shared';

import { Can, CanView } from '../../../common/access/declarations.js';
import { TransactionRunner } from '../../../common/database/transaction-runner.js';
import { ZBody, ZQuery } from '../../../common/http/zod-validation.pipe.js';
import { Audited } from '../../platform/index.js';
import { CommissionPlanReads } from './commission-plan-reads.js';
import { CommissionPlanWrites, PLAN_CREATE } from './commission-plan-writes.js';

// P5.COM.01 and P5.COM.02 (API Part 5 §2 · add-commission-plans design D8): commission data is private,
// so every route is `level: 'private'` — company scope only, 403 `company_scope_required` for a
// branch-scope holder, lists included (P5-RULE-01 · API-PERM-03). One access declaration each
// (API-PERM-02 · CG-API-02).
@Controller('v1/commission-plans')
export class CommissionPlansController {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly reads: CommissionPlanReads,
    private readonly writes: CommissionPlanWrites,
  ) {}

  /** P5.COM.01 — `commission.view` or any other code of the module (the view-plus rule). */
  @Get()
  @CanView('commission', { level: 'private' })
  async list(
    @ZQuery(commissionPlansQuerySchema) query: CommissionPlansQuery,
  ): Promise<{ items: CommissionPlan[] }> {
    return { items: await this.runner.run((tx) => this.reads.list(tx, query)) };
  }

  /** P5.COM.02 — `commission.create`. */
  @Post()
  @Can('commission.create', { level: 'private' })
  @Audited({ actions: [PLAN_CREATE] })
  create(@ZBody(commissionPlanCreateSchema) body: CommissionPlanCreate): Promise<CommissionPlan> {
    return this.runner.run((tx) => this.writes.create(tx, body));
  }
}
