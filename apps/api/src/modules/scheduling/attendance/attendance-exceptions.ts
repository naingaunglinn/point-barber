import { Injectable } from '@nestjs/common';

import { Clock } from '../../../common/clock/clock.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { uuidV7 } from '../../../common/http/uuid-v7.js';
import {
  type AttendanceExceptionRow,
  AttendanceExceptionsRepository,
} from '../repositories/attendance-exceptions.repository.js';

// The one insert of `attendance_exceptions` (add-attendance-clock design D7): a clock-in, a clock-out, the
// automatic close, the job and re-detection all write through it, so `add-attendance-records` (#48) adds
// its event and its notification in this one place. Until then the rows are written and not announced.

export interface ExceptionInput {
  readonly employee_id: string;
  readonly branch_id: string;
  /** The Myanmar date, `YYYY-MM-DD`. */
  readonly business_date: string;
  /** `AttendanceExceptionType`. */
  readonly exception_type: number;
  readonly schedule_shift_id: string | null;
  readonly attendance_record_id: string | null;
  readonly minutes: number | null;
}

@Injectable()
export class AttendanceExceptions {
  constructor(
    private readonly repository: AttendanceExceptionsRepository,
    private readonly clock: Clock,
  ) {}

  /** Writes an OPEN exception in the caller's transaction and answers it. */
  create(tx: Tx, input: ExceptionInput): Promise<AttendanceExceptionRow> {
    const now = this.clock.now();
    return this.repository.insert(tx, { ...input, id: uuidV7(now.getTime()), detected_at: now });
  }

  /** True when the record already has a live INCOMPLETE exception. */
  hasLiveIncomplete(db: Tx, recordId: string): Promise<boolean> {
    return this.repository.hasLiveIncomplete(db, recordId);
  }
}
