import { Controller, Get, HttpCode, Param, Patch, Post, Res } from '@nestjs/common';
import {
  type PlanAssignment,
  type PlanAssignmentCreate,
  type PlanAssignmentUpdate,
  type PlanAssignmentsQuery,
  planAssignmentCreateSchema,
  planAssignmentUpdateSchema,
  planAssignmentsQuerySchema,
} from '@point/shared';
import type { Response } from 'express';
import { z } from 'zod';

import { Can, CanView } from '../../../common/access/declarations.js';
import { TransactionRunner } from '../../../common/database/transaction-runner.js';
import { ZBody, ZQuery } from '../../../common/http/zod-validation.pipe.js';
import { Audited } from '../../platform/index.js';
import { CommissionAssignmentReads } from './commission-assignment-reads.js';
import {
  ASSIGN,
  ASSIGNMENT_UPDATE,
  ASSIGNMENT_WITHDRAW,
  CommissionAssignments,
  type WithdrawResult,
} from './commission-assignments.js';

// P5.CPA.01 – 04 (API Part 5 §3 · add-commission-plans design D8): commission data is private, so every route
// is `level: 'private'` — company scope only (P5-RULE-01 · API-PERM-03). One access declaration each. A blank
// reason is 400 `reason_required`, which the service raises, so the body schema lets a blank one through.
const withdrawBody = z.object({ reason: z.string().nullish() });

@Controller('v1/employee-commission-plans')
export class EmployeeCommissionPlansController {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly reads: CommissionAssignmentReads,
    private readonly assignments: CommissionAssignments,
  ) {}

  /** P5.CPA.01 — `commission.view` or any other code of the module (the view-plus rule). */
  @Get()
  @CanView('commission', { level: 'private' })
  async list(
    @ZQuery(planAssignmentsQuerySchema) query: PlanAssignmentsQuery,
  ): Promise<{ items: PlanAssignment[] }> {
    return { items: await this.runner.run((tx) => this.reads.list(tx, query)) };
  }

  /** P5.CPA.02 — `commission.assign`; 201 for a new row, 200 when the same start date is updated in place. */
  @Post()
  @Can('commission.assign', { level: 'private' })
  @Audited({ actions: [ASSIGN, ASSIGNMENT_UPDATE] })
  async set(
    @ZBody(planAssignmentCreateSchema) body: PlanAssignmentCreate,
    @Res({ passthrough: true }) res: Response,
  ): Promise<PlanAssignment> {
    const { assignment, created } = await this.runner.run((tx) => this.assignments.set(tx, body));
    res.status(created ? 201 : 200);
    return assignment;
  }

  /** P5.CPA.03 — `commission.assign`; ends, reopens or corrects one row (200). */
  @Patch(':id')
  @Can('commission.assign', { level: 'private' })
  @Audited({ actions: [ASSIGNMENT_UPDATE] })
  update(
    @Param('id') id: string,
    @ZBody(planAssignmentUpdateSchema) body: PlanAssignmentUpdate,
  ): Promise<PlanAssignment> {
    return this.runner.run((tx) => this.assignments.update(tx, id, body));
  }

  /** P5.CPA.04 — `commission.assign`; 200 `{ withdrawn_id, previous }`. */
  @Post(':id/withdraw')
  @HttpCode(200)
  @Can('commission.assign', { level: 'private' })
  @Audited({ actions: [ASSIGNMENT_WITHDRAW] })
  withdraw(
    @Param('id') id: string,
    @ZBody(withdrawBody) body: z.infer<typeof withdrawBody>,
  ): Promise<WithdrawResult> {
    return this.runner.run((tx) => this.assignments.withdraw(tx, id, body.reason));
  }
}
