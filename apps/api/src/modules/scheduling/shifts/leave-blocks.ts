import { type BusinessDate, type LeaveBlock, LeaveStatus, plusDays, toMmtIso } from '@point/shared';

import type { LeaveRow } from '../repositories/leaves.repository.js';
import { leaveInterval } from '../leave/leave-interval.rule.js';

// The leave blocks of P2.SHF.01 / 02 (add-schedule-roster design D9 · D-LV-04 · D-LV-05): one block per date
// of the range that a PENDING or APPROVED leave covers, from `leaveInterval` (FULL the whole date, MORNING
// until the cut-off, AFTERNOON from it), ordered by start, then employee. `assignedOn` keeps a block only
// when the employee has an assignment of the listed branch on that date (the branch read); without it every
// covered date is kept (the read of one employee).

export function leaveBlocks(
  leaves: readonly LeaveRow[],
  range: { readonly from: BusinessDate; readonly to: BusinessDate },
  cutoff: string,
  assignedOn?: (employeeId: string, date: BusinessDate) => boolean,
): LeaveBlock[] {
  const blocks: { start: number; block: LeaveBlock }[] = [];
  for (const leave of leaves) {
    for (let date = range.from; date <= range.to; date = plusDays(date, 1)) {
      const interval = leaveInterval(leave, date, cutoff);
      if (interval === null) continue;
      if (assignedOn !== undefined && !assignedOn(leave.employee_id, date)) continue;
      blocks.push({
        start: interval.start,
        block: {
          leave_id: leave.id,
          employee_id: leave.employee_id,
          start_at: toMmtIso(new Date(interval.start)),
          end_at: toMmtIso(new Date(interval.end)),
          status: leave.status === LeaveStatus.APPROVED ? 2 : 1,
          leave_type_id: leave.leave_type_id,
        },
      });
    }
  }
  return blocks
    .sort((a, b) => a.start - b.start || a.block.employee_id.localeCompare(b.block.employee_id))
    .map((entry) => entry.block);
}
