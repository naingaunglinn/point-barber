import { Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import {
  type AttendanceQr,
  type AttendanceQrRevokeBody,
  attendanceQrRevokeSchema,
} from '@point/shared';

import { Can, CanView } from '../../../common/access/declarations.js';
import { ZBody } from '../../../common/http/zod-validation.pipe.js';
import { Audited } from '../../platform/index.js';
import {
  ATTENDANCE_QR_ISSUE,
  ATTENDANCE_QR_REVOKE,
  BranchAttendanceQr,
} from './branch-attendance-qr.js';

// The three branch QR endpoints of add-attendance-clock (P5.QR.01 – 03 · P5-RULE-17 · API-PERM-03):
// branch data, so each needs its code through a grant that covers the branch in `params.id` — another
// branch's manager gets 404, a caller without the code 403 with `context.required`. One access
// declaration each (CG-API-02); every handler calls one service method (CG-API-01).
@Controller('v1/branches/:id/attendance-qr')
export class BranchAttendanceQrController {
  constructor(private readonly qr: BranchAttendanceQr) {}

  /** P5.QR.01 — any `attendance_qr.*` code covering the branch (`view⁺`). */
  @Get()
  @CanView('attendance_qr', { branch: 'params.id' })
  read(@Param('id') id: string): Promise<AttendanceQr> {
    return this.qr.read(id);
  }

  /** P5.QR.02 — `attendance_qr.create`; 201. */
  @Post()
  @Can('attendance_qr.create', { branch: 'params.id' })
  @Audited({ actions: [ATTENDANCE_QR_ISSUE] })
  issue(@Param('id') id: string): Promise<AttendanceQr> {
    return this.qr.issue(id);
  }

  /** P5.QR.03 — `attendance_qr.delete`; 200; the body is optional. */
  @Post('revoke')
  @HttpCode(200)
  @Can('attendance_qr.delete', { branch: 'params.id' })
  @Audited({ actions: [ATTENDANCE_QR_REVOKE] })
  revoke(
    @Param('id') id: string,
    @ZBody(attendanceQrRevokeSchema.default({})) body: AttendanceQrRevokeBody,
  ): Promise<AttendanceQr> {
    return this.qr.revoke(id, body);
  }
}
