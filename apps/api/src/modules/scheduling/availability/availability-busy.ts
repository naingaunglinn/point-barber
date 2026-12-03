import { Injectable } from '@nestjs/common';
import { type BusinessDate, mmtInstant, plusDays } from '@point/shared';

import { businessDaysBetween } from '../../../common/business-days.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { BookingsOutsideShift } from '../bookings/bookings-outside-shift.js';
import { leaveInterval } from '../leave/leave-interval.rule.js';
import { LeavesRepository, type LeaveRow } from '../repositories/leaves.repository.js';
import { type ActiveShift, ShiftsRepository } from '../repositories/shifts.repository.js';
import { type Interval, visitBusy } from './availability.rule.js';
import { type InProgressVisit, VisitBusyRegistry } from './visit-busy-port.js';

// The loads behind P2-RULE-10 step 3 (add-availability-lookup design D3 step 7 · D4 queries 8 – 11): the shifts of
// the candidates at the request's branch, and what keeps each of them busy at any branch — booked and started
// blocks, pending and approved leave, in-progress visits. One statement each, whatever the dates or the
// candidates; the visit read runs only when today is in the range.

/** The time of one candidate over the loaded dates. */
export interface CandidateTime {
  /** The candidate's shifts at the branch, by date. */
  readonly shifts: ReadonlyMap<BusinessDate, readonly Interval[]>;
  /** Blocks, leave and visits of the candidate, every branch. */
  readonly busy: readonly Interval[];
}

export interface BusyRequest {
  readonly employee_ids: readonly string[];
  readonly branch_id: string;
  readonly from: BusinessDate;
  /** The window's last date. */
  readonly to: BusinessDate;
  readonly now: Date;
  /** Today's business date: the visit read runs only when it lies in `from … to`. */
  readonly today: BusinessDate;
  /** `booking.slot_interval_minutes` — the estimate of a visit without a service line. */
  readonly interval: number;
  /** `leave.half_day_cutoff_time`. */
  readonly cutoff: string;
  readonly exclude_booking_id?: string | null;
}

const midnight = (date: BusinessDate): number => Date.parse(mmtInstant(date, '00:00'));

/** The intervals a leave takes on the dates `from … to` (D-LV-05). */
export function leaveBusy(
  leaves: readonly LeaveRow[],
  range: { readonly from: BusinessDate; readonly to: BusinessDate },
  cutoff: string,
): Map<string, Interval[]> {
  const byEmployee = new Map<string, Interval[]>();
  for (const leave of leaves) {
    const first = leave.start_date > range.from ? leave.start_date : range.from;
    const last = leave.end_date < range.to ? leave.end_date : range.to;
    for (const date of businessDaysBetween(first, last)) {
      const interval = leaveInterval(leave, date, cutoff);
      if (interval === null) continue;
      byEmployee.set(leave.employee_id, [...(byEmployee.get(leave.employee_id) ?? []), interval]);
    }
  }
  return byEmployee;
}

@Injectable()
export class AvailabilityBusyTime {
  constructor(
    private readonly shifts: ShiftsRepository,
    private readonly leaves: LeavesRepository,
    private readonly bookings: BookingsOutsideShift,
    private readonly visits: VisitBusyRegistry,
  ) {}

  /** The time of each of `employee_ids` over `from … to`; no statement when there is no employee. */
  async load(db: Tx, request: BusyRequest): Promise<Map<string, CandidateTime>> {
    const result = new Map<string, CandidateTime>();
    if (request.employee_ids.length === 0) return result;
    const { employee_ids: ids } = request;
    const todayInRange = request.from <= request.today && request.today <= request.to;
    const [shifts, leaves, blocks, visits] = await Promise.all([
      this.shifts.activeShifts(db, {
        employee_ids: ids,
        branch_id: request.branch_id,
        from: request.from,
        to: request.to,
      }),
      this.leaves.blocksFor(db, { employee_ids: ids, from: request.from, to: request.to }),
      this.bookings.bookings.busyBlocks(db, {
        employee_ids: ids,
        from_at: new Date(midnight(request.from)),
        to_at: new Date(midnight(plusDays(request.to, 1))),
        exclude_booking_id: request.exclude_booking_id ?? null,
      }),
      todayInRange
        ? this.visits.visits.inProgress(db, { employee_ids: ids, now: request.now })
        : Promise.resolve<InProgressVisit[]>([]),
    ]);
    const leaveTime = leaveBusy(leaves, request, request.cutoff);
    for (const id of ids) {
      result.set(id, {
        shifts: shiftsByDate(shifts.filter((shift) => shift.employee_id === id)),
        busy: [
          ...blocks
            .filter((block) => block.booked_employee_id === id)
            .map((block) => ({
              start: block.block_starts_at.getTime(),
              end: block.block_ends_at.getTime(),
            })),
          ...(leaveTime.get(id) ?? []),
          ...visits
            .filter((visit) => visit.employee_id === id)
            .map((visit) =>
              visitBusy(
                { started_at: visit.started_at.getTime(), planned_minutes: visit.planned_minutes },
                request.now.getTime(),
                request.interval,
              ),
            ),
        ],
      });
    }
    return result;
  }
}

function shiftsByDate(shifts: readonly ActiveShift[]): Map<BusinessDate, Interval[]> {
  const byDate = new Map<BusinessDate, Interval[]>();
  for (const shift of shifts) {
    byDate.set(shift.shift_date, [
      ...(byDate.get(shift.shift_date) ?? []),
      { start: shift.starts_at.getTime(), end: shift.ends_at.getTime() },
    ]);
  }
  return byDate;
}
