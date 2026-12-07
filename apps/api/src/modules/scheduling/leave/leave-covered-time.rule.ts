import { LeaveStatus, plusDays } from '@point/shared';

import { type LeaveInterval, type LeaveSpan, leaveInterval } from './leave-interval.rule.js';

// The time a leave covers (D-LV-04 · D-LV-05 · P2-RULE-09 · P2-RULE-10 · add-leave-requests design D6): one
// `leaveInterval` per date of a PENDING or APPROVED leave, none for a REJECTED or CANCELLED one. Availability,
// the roster, the calendar and the affected bookings all subtract or test this same list.

export interface CoveredLeave extends LeaveSpan {
  /** `leaves.status` — only 1 PENDING and 2 APPROVED cover time. */
  readonly status: number;
}

/** `cutoff` = `leave.half_day_cutoff_time` (`HH:mm`, Myanmar Time) in effect when this is computed. */
export function coveredTime(leave: CoveredLeave, cutoff: string): LeaveInterval[] {
  if (leave.status !== LeaveStatus.PENDING && leave.status !== LeaveStatus.APPROVED) return [];
  const intervals: LeaveInterval[] = [];
  for (let date = leave.start_date; date <= leave.end_date; date = plusDays(date, 1)) {
    const interval = leaveInterval(leave, date, cutoff);
    if (interval !== null) intervals.push(interval);
  }
  return intervals;
}
