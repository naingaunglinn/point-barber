import { Controller, Post, UseInterceptors } from '@nestjs/common';
import { type AttendanceRecord, type ClockInBody, clockInSchema } from '@point/shared';

import { Self } from '../../../common/access/declarations.js';
import { ZBody } from '../../../common/http/zod-validation.pipe.js';
import { Audited } from '../../platform/index.js';
import { ATTENDANCE_AUTO_SWITCH, ATTENDANCE_CLOCK_IN, ClockService } from './clock-service.js';
import { NaturalReplayInterceptor } from './natural-replay.interceptor.js';

// The own clock (P5.ATT.01 – 04 · P5-RULE-18 "Own data, no code"): `@Self()`, so the session is the employee
// and there is no employee member to send. One access declaration each (CG-API-02); every handler calls one
// service method (CG-API-01).
@Controller('v1/me/attendance')
export class MyAttendanceController {
  constructor(private readonly clock: ClockService) {}

  /** P5.ATT.02 — 201 with the record and `warnings[]`; a repeat within 120 s is 200 (natural replay). */
  @Post('clock-in')
  @Self()
  @UseInterceptors(NaturalReplayInterceptor)
  @Audited({ actions: [ATTENDANCE_CLOCK_IN, ATTENDANCE_AUTO_SWITCH] })
  clockIn(@ZBody(clockInSchema) body: ClockInBody): Promise<AttendanceRecord> {
    return this.clock.clockIn(body);
  }
}
