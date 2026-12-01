import { Injectable } from '@nestjs/common';
import { businessDateOf } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';

// The attendance records (Part 5 — the scheduling module owns `attendance_records`). This change only
// reads them; `add-attendance-clock` (#47) adds the writes.

/** An open record: someone clocked in at a branch and has not clocked out (P5-RULE-18). */
export interface OpenAttendanceRecord {
  readonly id: string;
  readonly employee_id: string;
  readonly branch_id: string;
  /** The Myanmar date of the clock-in, `YYYY-MM-DD`. */
  readonly business_date: string;
  readonly clock_in_at: Date;
}

@Injectable()
export class AttendanceRepository {
  /**
   * The employee's open record — `clock_out_at` null, not voided (the partial unique index
   * `attendance_records_one_open` allows one) — or null.
   */
  async openOf(db: Tx, employeeId: string): Promise<OpenAttendanceRecord | null> {
    const row = await db.attendance_records.findFirst({
      where: { employee_id: employeeId, clock_out_at: null, voided_at: null },
      orderBy: [{ clock_in_at: 'desc' }, { id: 'desc' }],
      select: {
        id: true,
        employee_id: true,
        branch_id: true,
        business_date: true,
        clock_in_at: true,
      },
    });
    return row === null ? null : { ...row, business_date: businessDateOf(row.business_date) };
  }
}
