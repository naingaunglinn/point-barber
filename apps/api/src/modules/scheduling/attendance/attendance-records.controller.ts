import { Controller, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import {
  type AttendanceEvidence,
  type AttendanceEvidenceQuery,
  type AttendanceRecord,
  type AttendanceRecordPage,
  type AttendanceRecordsQuery,
  type AttendanceSummary,
  type AttendanceSummaryQuery,
  type AttendanceToday,
  type AttendanceTodayQuery,
  type CorrectionBody,
  type ManualAttendanceBody,
  type ManualClockOutBody,
  type VoidBody,
  attendanceEvidenceQuerySchema,
  attendanceRecordsQuerySchema,
  attendanceSummaryQuerySchema,
  attendanceTodayQuerySchema,
  correctionSchema,
  manualAttendanceSchema,
  manualClockOutSchema,
  voidSchema,
} from '@point/shared';

import { AccessContext } from '../../../common/access/access-context.js';
import { Can, CanView } from '../../../common/access/declarations.js';
import { toReadScope } from '../../../common/access/read-scope.js';
import { ZBody, ZQuery } from '../../../common/http/zod-validation.pipe.js';
import { Audited } from '../../platform/index.js';
import { AttendanceReads } from './attendance-reads.js';
import { notBuilt } from './not-built.js';

// The managers' side of attendance (P5.ATR.01 – 09 · add-attendance-records design D1): one access declaration
// each (CG-API-02), every handler one service call (CG-API-01). The reads of P5.ATR.01 / 02 / 07 are built here;
// the four writes (part A3) and the two reads of part A5 (P5.ATR.08 / 09) answer 501 until their part lands.
// A list is `CanView('attendance')` — any `attendance.*` code, filtered to the scope (API-PERM-03).

/** The audit actions of the four writes (P5-RULE-19 · API-AUD-01); their handlers write them from part A3. */
export const ATTENDANCE_MANUAL_CREATE = 'attendance.manual_create';
export const ATTENDANCE_MANUAL_CLOCK_OUT = 'attendance.manual_clock_out';
export const ATTENDANCE_CORRECT = 'attendance.correct';
export const ATTENDANCE_VOID = 'attendance.void';

@Controller('v1/attendance')
export class AttendanceRecordsController {
  constructor(private readonly reads: AttendanceReads) {}

  /** P5.ATR.01 — records of the caller's branches, distances only. */
  @Get('records')
  @CanView('attendance')
  list(
    @ZQuery(attendanceRecordsQuerySchema) query: AttendanceRecordsQuery,
  ): Promise<AttendanceRecordPage> {
    return this.reads.list(query, toReadScope(AccessContext.scope()));
  }

  /** P5.ATR.03 — a manager enters a day by hand (part A3). */
  @Post('records')
  @Can('attendance.create', { branch: 'body.branch_id' })
  @Audited({ actions: [ATTENDANCE_MANUAL_CREATE] })
  create(@ZBody(manualAttendanceSchema) _body: ManualAttendanceBody): Promise<AttendanceRecord> {
    return notBuilt('POST /v1/attendance/records');
  }

  /** P5.ATR.07 — that day's visits, shifts and records of one employee. */
  @Get('evidence')
  @CanView('attendance')
  evidence(
    @ZQuery(attendanceEvidenceQuerySchema) query: AttendanceEvidenceQuery,
  ): Promise<AttendanceEvidence> {
    return this.reads.evidence(query, toReadScope(AccessContext.scope()));
  }

  /** P5.ATR.08 — the month's counts per employee (part A5). */
  @Get('summary')
  @CanView('attendance')
  summary(
    @ZQuery(attendanceSummaryQuerySchema) _query: AttendanceSummaryQuery,
  ): Promise<AttendanceSummary> {
    return notBuilt('GET /v1/attendance/summary');
  }

  /** P5.ATR.09 — "who is in" today at one branch (part A5). */
  @Get('today')
  @CanView('attendance', { branch: 'query.branch_id' })
  today(
    @ZQuery(attendanceTodayQuerySchema) _query: AttendanceTodayQuery,
  ): Promise<AttendanceToday> {
    return notBuilt('GET /v1/attendance/today');
  }

  /** P5.ATR.02 — the full record; coordinates for the employee and `attendance.update` holders only. */
  @Get('records/:id')
  @CanView('attendance', { branch: 'params.id→entity.branch_id' })
  get(@Param('id') id: string): Promise<AttendanceRecord> {
    return this.reads.get(id);
  }

  /** P5.ATR.05 — a correction of the times (part A3). */
  @Patch('records/:id')
  @Can('attendance.update', { branch: 'params.id→entity.branch_id' })
  @Audited({ actions: [ATTENDANCE_CORRECT] })
  correct(
    @Param('id') _id: string,
    @ZBody(correctionSchema) _body: CorrectionBody,
  ): Promise<AttendanceRecord> {
    return notBuilt('PATCH /v1/attendance/records/:id');
  }

  /** P5.ATR.04 — a forgotten clock-out closed by hand (part A3). */
  @Post('records/:id/clock-out')
  @HttpCode(200)
  @Can('attendance.create', { branch: 'params.id→entity.branch_id' })
  @Audited({ actions: [ATTENDANCE_MANUAL_CLOCK_OUT] })
  clockOut(
    @Param('id') _id: string,
    @ZBody(manualClockOutSchema) _body: ManualClockOutBody,
  ): Promise<AttendanceRecord> {
    return notBuilt('POST /v1/attendance/records/:id/clock-out');
  }

  /** P5.ATR.06 — a wrong record is voided, never deleted (part A3). */
  @Post('records/:id/void')
  @HttpCode(200)
  @Can('attendance.update', { branch: 'params.id→entity.branch_id' })
  @Audited({ actions: [ATTENDANCE_VOID] })
  voidRecord(
    @Param('id') _id: string,
    @ZBody(voidSchema) _body: VoidBody,
  ): Promise<AttendanceRecord> {
    return notBuilt('POST /v1/attendance/records/:id/void');
  }
}
