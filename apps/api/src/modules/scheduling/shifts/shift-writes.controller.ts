import { Controller, HttpCode, Param, Patch, Post, Res } from '@nestjs/common';
import {
  type DayReset,
  type DayResetRequest,
  type ShiftArchive,
  type ShiftCreate,
  type ShiftUpdate,
  type ShiftWritten,
  dayResetRequestSchema,
  shiftArchiveSchema,
  shiftCreateSchema,
  shiftUpdateSchema,
} from '@point/shared';
import type { Response } from 'express';

import { Can } from '../../../common/access/declarations.js';
import { RequestContext } from '../../../common/http/request-context.js';
import { ZBody } from '../../../common/http/zod-validation.pipe.js';
import { Audited } from '../../platform/index.js';
import { callerGrants } from '../patterns/caller-grants.js';
import { DayResetter, SCHEDULE_DAY_RESET } from './day-reset.js';
import {
  SHIFT_ARCHIVE,
  SHIFT_CREATE,
  SHIFT_UPDATE,
  type ShiftCaller,
  ShiftWriter,
} from './shift-writer.js';

// The single-day shift writes of add-schedule-roster (design D2 — one access declaration each, API-PERM-02;
// scope per owners RS6 = A and RX1 = B, 05/Nov/2026). The guard covers the shift's own branch; the service
// checks the rest of what the write touches (a move's new branch, the converted shifts' branches, a reset's
// union). CSRF header on all four; no `Idempotency-Key` — a repeat is decided by state checks.

const callerOf = (): ShiftCaller => ({
  grants: callerGrants(),
  employee_id: RequestContext.current()?.employee_id,
});

@Controller('v1/schedule')
export class ShiftWritesController {
  constructor(
    private readonly writer: ShiftWriter,
    private readonly resetter: DayResetter,
  ) {}

  /** P2.SHF.03 — `schedule.create` for the branch of the body; 201 + Location (API-DATA-10). */
  @Post('shifts')
  @Can('schedule.create', { branch: 'body.branch_id' })
  @Audited({ actions: [SHIFT_CREATE] })
  async create(
    @ZBody(shiftCreateSchema) body: ShiftCreate,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ShiftWritten> {
    const shift = await this.writer.create(body, callerOf());
    res.location(`/api/v1/schedule/shifts/${shift.id}`);
    return shift;
  }

  /** P2.SHF.04 — `schedule.update` for the shift's branch (the loader is `ShiftAccess`). */
  @Patch('shifts/:id')
  @Can('schedule.update', { branch: 'params.id→entity.branch_id' })
  @Audited({ actions: [SHIFT_UPDATE] })
  update(
    @Param('id') id: string,
    @ZBody(shiftUpdateSchema) body: ShiftUpdate,
  ): Promise<ShiftWritten> {
    return this.writer.update(id, body, callerOf());
  }

  /** P2.SHF.05 — `schedule.delete` for the shift's branch; the body is optional. */
  @Post('shifts/:id/archive')
  @HttpCode(200)
  @Can('schedule.delete', { branch: 'params.id→entity.branch_id' })
  @Audited({ actions: [SHIFT_ARCHIVE] })
  archive(
    @Param('id') id: string,
    @ZBody(shiftArchiveSchema.default({})) body: ShiftArchive,
  ): Promise<ShiftWritten> {
    return this.writer.archive(id, body, callerOf());
  }

  /** P2.SHF.08 — `schedule.update` somewhere in the employee's target set; the union is checked in the service. */
  @Post('days/reset')
  @HttpCode(200)
  @Can('schedule.update', { target: 'employee:body.employee_id' })
  @Audited({ actions: [SCHEDULE_DAY_RESET], target: 'employee' })
  reset(@ZBody(dayResetRequestSchema) body: DayResetRequest): Promise<DayReset> {
    return this.resetter.run(body, callerOf());
  }
}
