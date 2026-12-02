import type { BusinessDate, ConflictReason } from '@point/shared';

import { insideShifts } from '../bookings/bookings-outside-shift.js';
import { type LeaveSpan, leaveInterval } from '../leave/leave-interval.rule.js';

// The seven predicates of P2.SHF.07 for one BOOKED booking (add-schedule-roster design D5 · owners RS3 –
// RS5 · D-BKG-19 · D-LV-05), pure over facts the reader gathered in a fixed number of queries. One reason per
// true predicate, in the order of `CONFLICT_REASONS`.

/** What the reader knows about one booking: its block, its employee on its date, and its items. */
export interface BookingFacts {
  /** The block the booking occupies the barber (services plus buffers), epoch milliseconds. */
  readonly block: { readonly start: number; readonly end: number };
  readonly date: BusinessDate;
  /** The employee's active shifts at the booking's branch on `date`. */
  readonly shifts: readonly { readonly starts_at: Date; readonly ends_at: Date }[];
  /** The employee's APPROVED leaves covering `date` (PENDING never conflicts). */
  readonly leaves: readonly LeaveSpan[];
  /** `date` lies in a non-archived closure of the branch. */
  readonly closed: boolean;
  /** An item's service is not eligible for the employee at the branch on `date` (HOME needs `home_allowed`). */
  readonly notEligible: boolean;
  /** The employee has an assignment of the branch on `date`. */
  readonly assigned: boolean;
  /** `employees.status` = ACTIVE. */
  readonly active: boolean;
  /** An item's service is off, its category is off or archived, or it is not sold at the branch. */
  readonly serviceInactive: boolean;
}

/** `cutoff` = `HH:mm`, the half-day cut-off (`leave.half_day_cutoff_time`). */
export function conflictReasons(facts: BookingFacts, cutoff: string): ConflictReason[] {
  const onLeave = facts.leaves.some((leave) => {
    const interval = leaveInterval(leave, facts.date, cutoff);
    return (
      interval !== null && facts.block.start < interval.end && facts.block.end > interval.start
    );
  });
  const reasons: [ConflictReason, boolean][] = [
    ['no_shift', !insideShifts(facts.block, facts.shifts)],
    ['on_leave', onLeave],
    ['branch_closed', facts.closed],
    ['not_eligible', facts.notEligible],
    ['not_assigned', !facts.assigned],
    ['employee_inactive', !facts.active],
    ['service_inactive', facts.serviceInactive],
  ];
  return reasons.filter(([, applies]) => applies).map(([reason]) => reason);
}
