import { Controller, Get, HttpCode, Param, Patch, Post, Res } from '@nestjs/common';
import {
  type Leave,
  type LeaveAffectedBooking,
  type LeaveApproveBody,
  type LeaveCancelBody,
  type LeaveCreateBody,
  type LeavePage,
  type LeaveRejectBody,
  type LeaveUpdateBody,
  type LeavesQuery,
  type MyLeavesQuery,
  leaveApproveSchema,
  leaveCancelSchema,
  leaveCreateSchema,
  leaveRejectSchema,
  leaveUpdateSchema,
  leavesQuerySchema,
  myLeavesQuerySchema,
} from '@point/shared';
import type { Response } from 'express';

import { AccessContext } from '../../../common/access/access-context.js';
import { Can, CanView, Self, Staff } from '../../../common/access/declarations.js';
import { RequestContext } from '../../../common/http/request-context.js';
import { ZBody, ZQuery } from '../../../common/http/zod-validation.pipe.js';
import { Audited } from '../../platform/index.js';
import { LEAVE_PARTIES, LeaveAccess } from './leave-access.js';
import {
  LEAVE_APPROVE,
  LEAVE_CANCEL,
  LEAVE_REJECT,
  LEAVE_REQUEST,
  LEAVE_UPDATE,
  type LeaveActor,
  Leaves,
} from './leaves.js';

// The nine leave endpoints of add-leave-requests (P2.LV.01 – 09 · design D2): one access declaration each
// (API-PERM-02 · CG-API-02), every handler one service call (CG-API-01). The routes whose service methods a
// later part builds answer 500 until then (A3: create, edit · A4: the decisions, cancel and the reads of one
// leave). No `Idempotency-Key`: a double create meets the overlap (409) and the state actions are idempotent
// by state (LR1).

const ENTITY = 'params.id→entity.branch_ids';

/** The caller of a write: the access guard has set both (a leave route is never public). */
function actorOf(): LeaveActor {
  const ctx = RequestContext.current();
  if (ctx?.user_id === undefined || ctx.employee_id === undefined) {
    throw new Error('leave: the session guard set no caller');
  }
  return { user_id: ctx.user_id, employee_id: ctx.employee_id };
}

@Controller('v1/leaves')
export class LeavesController {
  constructor(
    private readonly leaves: Leaves,
    private readonly access: LeaveAccess,
  ) {}

  /** P2.LV.01 — any `leave.*` code; the leaves of the employees in the caller's scope. */
  @Get()
  @CanView('leave')
  list(@ZQuery(leavesQuerySchema) query: LeavesQuery): Promise<LeavePage> {
    return this.leaves.list(query, AccessContext.scope());
  }

  /** P2.LV.03 — the caller's own leave with no code, another employee's with `leave.create` (D4); 201 + Location. */
  @Post()
  @Can('leave.create', { target: 'employee:body.employee_id?', orSelf: 'body.employee_id?' })
  @Audited({ actions: [LEAVE_REQUEST], target: 'employee' })
  async create(
    @ZBody(leaveCreateSchema) body: LeaveCreateBody,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Leave> {
    const leave = await this.leaves.create(body, actorOf());
    res.location(`/api/v1/leaves/${leave.id}`);
    return leave;
  }

  /** P2.LV.04 — the requester, the employee or any `leave.*` holder whose scope covers the employee. */
  @Get(':id')
  @CanView('leave', { branch: ENTITY, orSelf: LEAVE_PARTIES })
  get(@Param('id') id: string): Promise<Leave> {
    return this.leaves.get(id);
  }

  /** P2.LV.05 — PENDING only; the requester, the employee or `leave.update` for the employee. */
  @Patch(':id')
  @Can('leave.update', { branch: ENTITY, orSelf: LEAVE_PARTIES })
  @Audited({ actions: [LEAVE_UPDATE], target: 'employee' })
  update(@Param('id') id: string, @ZBody(leaveUpdateSchema) body: LeaveUpdateBody): Promise<Leave> {
    return this.leaves.update(id, body, actorOf());
  }

  /** P2.LV.06 — `@Staff()` plus the handler policy `leave.cancel` (D3), called first. */
  @Post(':id/cancel')
  @HttpCode(200)
  @Staff()
  @Audited({ actions: [LEAVE_CANCEL], target: 'employee' })
  async cancel(
    @Param('id') id: string,
    @ZBody(leaveCancelSchema.default({})) body: LeaveCancelBody,
  ): Promise<Leave> {
    await this.access.cancelPolicy(id);
    return this.leaves.cancel(id, body, actorOf());
  }

  /** P2.LV.07 — `leave.approve` for the employee; never the caller's own leave (422, checked by the service). */
  @Post(':id/approve')
  @HttpCode(200)
  @Can('leave.approve', { branch: ENTITY })
  @Audited({ actions: [LEAVE_APPROVE], target: 'employee' })
  approve(
    @Param('id') id: string,
    @ZBody(leaveApproveSchema.default({})) body: LeaveApproveBody,
  ): Promise<Leave> {
    return this.leaves.approve(id, body, actorOf());
  }

  /** P2.LV.08 — as approve, with a required note. */
  @Post(':id/reject')
  @HttpCode(200)
  @Can('leave.approve', { branch: ENTITY })
  @Audited({ actions: [LEAVE_REJECT], target: 'employee' })
  reject(@Param('id') id: string, @ZBody(leaveRejectSchema) body: LeaveRejectBody): Promise<Leave> {
    return this.leaves.reject(id, body, actorOf());
  }

  /** P2.LV.09 — as P2.LV.04. */
  @Get(':id/affected-bookings')
  @CanView('leave', { branch: ENTITY, orSelf: LEAVE_PARTIES })
  affectedBookings(@Param('id') id: string): Promise<{ items: LeaveAffectedBooking[] }> {
    return this.leaves.affectedBookings(id);
  }
}

@Controller('v1/me/leaves')
export class MyLeavesController {
  constructor(private readonly leaves: Leaves) {}

  /** P2.LV.02 — the caller's own leaves, whoever requested them; no code. */
  @Get()
  @Self()
  list(@ZQuery(myLeavesQuerySchema) query: MyLeavesQuery): Promise<LeavePage> {
    return this.leaves.listOwn(actorOf().employee_id, query);
  }
}
