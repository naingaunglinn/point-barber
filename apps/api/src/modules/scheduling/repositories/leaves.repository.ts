import { Injectable } from '@nestjs/common';
import { type BusinessDate, LeaveStatus, businessDateOf } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { READ_ROW_CEILING, assertWithinCeiling } from '../../../common/limits.js';

// Reads of `leaves` for the roster and the conflicts list (add-schedule-roster design D1 · D5 · D9 — the
// name `add-leave-requests` D1 gives it; created here because #32 has not merged). The module `leave`
// writes the rows; `scheduling` only reads them.

/** A leave as the schedule reads it: dates as Myanmar calendar dates. */
export interface LeaveRow {
  readonly id: string;
  readonly employee_id: string;
  readonly leave_type_id: string;
  readonly start_date: BusinessDate;
  readonly end_date: BusinessDate;
  readonly day_portion: number;
  readonly status: number;
}

const dayOf = (date: string): Date => new Date(`${date}T00:00:00Z`);

@Injectable()
export class LeavesRepository {
  /**
   * The leaves of `employee_ids` overlapping `from` … `to` (both inclusive) with a status in `statuses`
   * (PENDING and APPROVED by default; a rejected or cancelled leave is never read), ordered by start date,
   * employee, id. Bounded by the ceiling.
   */
  async blocksFor(
    db: Tx,
    query: {
      readonly employee_ids: readonly string[];
      readonly from: string;
      readonly to: string;
      readonly statuses?: readonly number[];
    },
  ): Promise<LeaveRow[]> {
    if (query.employee_ids.length === 0) return [];
    const rows = await db.leaves.findMany({
      where: {
        employee_id: { in: [...query.employee_ids] },
        status: { in: [...(query.statuses ?? [LeaveStatus.PENDING, LeaveStatus.APPROVED])] },
        start_date: { lte: dayOf(query.to) },
        end_date: { gte: dayOf(query.from) },
      },
      orderBy: [{ start_date: 'asc' }, { employee_id: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        employee_id: true,
        leave_type_id: true,
        start_date: true,
        end_date: true,
        day_portion: true,
        status: true,
      },
      take: READ_ROW_CEILING + 1,
    });
    return assertWithinCeiling(rows, 'LeavesRepository.blocksFor').map((row) => ({
      ...row,
      start_date: businessDateOf(row.start_date),
      end_date: businessDateOf(row.end_date),
    }));
  }
}
