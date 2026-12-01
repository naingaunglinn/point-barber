import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';

// The advisory lock of one employee's assignments (design D4 · CG-DB-08 · module-map.md → Advisory lock
// keys): a first assignment has no row to lock, and the all-branch / branch conflict is an application
// check, so every assignment write takes `commission:<employee_id>` after the payroll lock and before the
// row locks. Transaction-level and exclusive.

/** The key string of an employee's assignment lock. */
export const assignmentLockKey = (employeeId: string): string => `commission:${employeeId}`;

@Injectable()
export class AssignmentLock {
  async acquire(tx: Tx, employeeId: string): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${assignmentLockKey(employeeId)}, 0))`;
  }
}
