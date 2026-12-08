import { Injectable } from '@nestjs/common';
import { ErrorCode } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { RequestContext } from '../../../common/http/request-context.js';
import { PayrollLock } from '../../payroll/index.js';

// The two checks every manager write of attendance makes in the same place (add-attendance-records design D1 / D2 ·
// P5-RULE-15 / 16 · owner C11 · P5-RULE-10): nobody writes or resolves their own attendance, and nothing is written inside a
// finalized payroll period. Compared as employees, not roles, so a second role does not open a way round (design Risks).
@Injectable()
export class AttendanceGuardrails {
  constructor(private readonly payrollLock: PayrollLock) {}

  /** 422 `self_action` when the record's or exception's employee is the caller's own employee. */
  assertNotSelf(employeeId: string): void {
    if (RequestContext.current()?.employee_id === employeeId) {
      throw new ProblemException(ErrorCode.SELF_ACTION, 422);
    }
  }

  /**
   * The shared payroll lock, then 423 `payroll_finalized` when a date lies inside a FINALIZED, PUBLISHED or PAID run.
   * Called with the old and the new date of a correction; the lock order is payroll lock → attendance key → rows.
   */
  freeze(tx: Tx, employeeId: string, dates: readonly string[]): Promise<void> {
    return this.payrollLock.assertNotFinalized(tx, {
      employee_ids: [employeeId],
      dates: [...new Set(dates)],
    });
  }
}
