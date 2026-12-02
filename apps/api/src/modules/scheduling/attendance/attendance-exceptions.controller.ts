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
import { ZBody, ZQuery } from '../../../common/http/zod-validation.pipe.js';
import { Audited } from '../../platform/index.js';
import { AttendanceReads } from './attendance-reads.js';
import { notBuilt } from './not-built.js';

// The exceptions board (P5.EXC.01 – 02 · add-attendance-records design D1). The read is built here; the resolution
// answers 501 until part A5.

/** The audit action of a resolution (P5-RULE-19 · API-AUD-01); its handler writes it from part A5. */
export const ATTENDANCE_EXCEPTION_RESOLVE = 'attendance.exception_resolve';

@Controller('v1/attendance/exceptions')
export class AttendanceExceptionsController {
  constructor(private readonly reads: AttendanceReads) {}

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
  @Audited({ actions: [ATTENDANCE_EXCEPTION_RESOLVE] })
  resolve(
    @Param('id') _id: string,
    @ZBody(resolveSchema) _body: ResolveBody,
  ): Promise<AttendanceException> {
    return notBuilt('POST /v1/attendance/exceptions/:id/resolve');
  }
}
