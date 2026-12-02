import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { AttendanceRepository } from '../repositories/attendance.repository.js';

// The per-employee attendance lock (add-attendance-clock design D3 step 4 · CG-DB-08 · docs/engineering/
// module-map.md): key `attendance:<employee_id>`, a transaction-level exclusive advisory lock. Every writer of
// one employee's attendance records takes it first — a clock-in, a clock-out and #48's manual writes —
// then the row locks. Own clock writes take no day lock and no payroll lock (P5-RULE-10 "Not callers").
@Injectable()
export class AttendanceLock {
  constructor(private readonly records: AttendanceRepository) {}

  acquire(tx: Tx, employeeId: string): Promise<void> {
    return this.records.lockEmployee(tx, employeeId);
  }
}
