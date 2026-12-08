import { Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import {
  type AttendanceException,
  type AttendanceExceptionPage,
  type AttendanceExceptionsQuery,
  type ResolveBody,
  attendanceExceptionsQuerySchema,
  resolveSchema,
} from '@point/shared';

import { AccessContext } from '../../../common/access/access-context.js';
import { Can, CanView } from '../../../common/access/declarations.js';
import { toReadScope } from '../../../common/access/read-scope.js';
import { ZQuery } from '../../../common/http/zod-validation.pipe.js';
import { Audited } from '../../platform/index.js';
import { AttendanceReads } from './attendance-reads.js';
import { ATTENDANCE_EXCEPTION_RESOLVE, ExceptionResolver } from './exception-resolver.js';
import { LEAVE_REQUEST } from '../leave/leaves.js';
import { ZReasonBody } from './reason-required-body.js';

// The exceptions board (P5.EXC.01 – 02 · add-attendance-records design D1). `create_leave` writes the leave's own audit
// row (`leave.request`) next to `attendance.exception_resolve`, so both actions are declared.

@Controller('v1/attendance/exceptions')
export class AttendanceExceptionsController {
  constructor(
    private readonly reads: AttendanceReads,
    private readonly resolver: ExceptionResolver,
  ) {}

  /** P5.EXC.01 — the board: OPEN by default, with the payroll effect of each row. */
  @Get()
  @CanView('attendance')
  list(
    @ZQuery(attendanceExceptionsQuerySchema) query: AttendanceExceptionsQuery,
  ): Promise<AttendanceExceptionPage> {
    return this.reads.exceptionList(query, toReadScope(AccessContext.scope()));
  }

  /** P5.EXC.02 — excuse, confirm, void, link to a leave, or undo (part A5). */
  @Post(':id/resolve')
  @HttpCode(200)
  @Can('attendance.resolve', { branch: 'params.id→entity.branch_id' })
  @Audited({ actions: [ATTENDANCE_EXCEPTION_RESOLVE, LEAVE_REQUEST] })
  resolve(
    @Param('id') id: string,
    @ZReasonBody(resolveSchema) body: ResolveBody,
  ): Promise<AttendanceException> {
    return this.resolver.resolve(id, body);
  }
}
