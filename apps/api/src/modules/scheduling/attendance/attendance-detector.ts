import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';

// The re-detection seam (add-schedule-roster design D1 · cross-change alignment 05/Nov/2026 · API Part 2
// P2-RULE-07 / 09): a shift write or a leave write that touches today or a past date asks attendance to
// detect ABSENT / LATE / EARLY_LEAVE again for the employee on those dates, inside the same transaction.
// `add-attendance-records` (#48) gives it its body; until then it does nothing. The shift writes
// (P2.SHF.03 / 04 / 05 / 08) and `add-leave-requests` (#32) call it.

export interface RedetectInput {
  readonly employee_id: string;
  /** Myanmar business dates, each today or earlier. */
  readonly dates: readonly string[];
  readonly actor_user_id: string | null;
}

@Injectable()
export class AttendanceDetector {
  redetect(_tx: Tx, _input: RedetectInput): Promise<void> {
    return Promise.resolve();
  }
}
