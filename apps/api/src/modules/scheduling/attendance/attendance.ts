import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';
import {
  AttendanceRepository,
  type OpenAttendanceRecord,
} from '../repositories/attendance.repository.js';

// The operational reads of attendance other modules use (P5-RULE-18 · add-attendance-clock design D1):
// `openRecordOf(db, employee_id)` is named exactly as #47 names it. Created here because #47 has not
// merged (add-stock-levels-usage SL1 ★ — the usage branch is the clock-in branch); #47 imports it and
// adds `openRecordsAt`, `status` and `own`. Until #47 writes records there are none, so no one is clocked in.
@Injectable()
export class Attendance {
  constructor(private readonly repository: AttendanceRepository) {}

  /** The employee's open record (`clock_out_at` null, not voided), or null. */
  openRecordOf(db: Tx, employeeId: string): Promise<OpenAttendanceRecord | null> {
    return this.repository.openOf(db, employeeId);
  }
}
