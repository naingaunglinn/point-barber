import { Controller, Get, HttpCode, Post, UseInterceptors } from '@nestjs/common';
import {
  type AttendanceRecord,
  type AttendanceStatus,
  type ClockInBody,
  type ClockOutBody,
  type MyAttendance as MyAttendanceAnswer,
  type MyAttendanceQuery,
  clockInSchema,
  clockOutSchema,
  myAttendanceQuerySchema,
} from '@point/shared';

import { Self } from '../../../common/access/declarations.js';
import { ZBody, ZQuery } from '../../../common/http/zod-validation.pipe.js';
import { Audited } from '../../platform/index.js';
import {
  ATTENDANCE_AUTO_SWITCH,
  ATTENDANCE_CLOCK_IN,
  ATTENDANCE_CLOCK_OUT,
  ClockService,
} from './clock-service.js';
import { MyAttendance } from './my-attendance.js';
import { NaturalReplayInterceptor } from './natural-replay.interceptor.js';

// The own clock (P5.ATT.01 – 04 · P5-RULE-18 "Own data, no code"): `@Self()`, so the session is the employee
// and there is no employee member to send. One access declaration each (CG-API-02); every handler calls one
// service method (CG-API-01).
@Controller('v1/me/attendance')
export class MyAttendanceController {
  constructor(
    private readonly clock: ClockService,
    private readonly mine: MyAttendance,
  ) {}

  /** P5.ATT.01 — the clock screen's mode, open record, today's blocks and branches. */
  @Get('status')
  @Self()
  status(): Promise<AttendanceStatus> {
    return this.mine.status();
  }

  /** P5.ATT.02 — 201 with the record and `warnings[]`; a repeat within 120 s is 200 (natural replay). */
  @Post('clock-in')
  @Self()
  @UseInterceptors(NaturalReplayInterceptor)
  @Audited({ actions: [ATTENDANCE_CLOCK_IN, ATTENDANCE_AUTO_SWITCH] })
  clockIn(@ZBody(clockInSchema) body: ClockInBody): Promise<AttendanceRecord> {
    return this.clock.clockIn(body);
  }

  /** P5.ATT.03 — 200 with the closed record and `warnings[]`; a repeat within 120 s answers the same record. */
  @Post('clock-out')
  @HttpCode(200)
  @Self()
  @UseInterceptors(NaturalReplayInterceptor)
  @Audited({ actions: [ATTENDANCE_CLOCK_OUT] })
  clockOut(@ZBody(clockOutSchema) body: ClockOutBody): Promise<AttendanceRecord> {
    return this.clock.clockOut(body);
  }

  /** P5.ATT.04 — the caller's own records and exceptions of the dates, 31 dates at most. */
  @Get()
  @Self()
  own(@ZQuery(myAttendanceQuerySchema) query: MyAttendanceQuery): Promise<MyAttendanceAnswer> {
    return this.mine.own(query);
  }
}
