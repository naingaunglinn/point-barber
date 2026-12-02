import { Injectable } from '@nestjs/common';
import {
  type ConflictsQuery,
  EmployeeStatus,
  LeaveStatus,
  LocationType,
  type ScheduleConflict,
  toMmtIso,
} from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { Eligibility, ServiceCatalog } from '../../catalog/index.js';
import { Assignments, PeopleDirectory } from '../../people/index.js';
import { BranchClosures } from '../../platform/index.js';
import { BookingsOutsideShift } from '../bookings/bookings-outside-shift.js';
import { LEAVE_HALF_DAY_CUTOFF } from '../leave/leave-interval.rule.js';
import { LeavesRepository } from '../repositories/leaves.repository.js';
import { ShiftsRepository } from '../repositories/shifts.repository.js';
import { conflictReasons } from './conflict-reasons.js';

// P2.SHF.07 (add-schedule-roster design D5 · owners RS3 – RS5): the BOOKED bookings of a branch in a range
// of at most 42 dates that no longer fit the roster — one item per reason that applies, ordered by start and
// then by the reason order. A fixed number of queries whatever the range (CG-DB-09): the bookings and their
// items through the booking port, the booked employees' shifts and APPROVED leaves, the closures, the
// eligibility of every (employee, service, date) pair, the branch's assignments, the employees' status and
// the sellable services. Bookings are only read; the half-day cut-off is the default of the setting
// (`LEAVE_HALF_DAY_CUTOFF`, a departure listed in the PR).

@Injectable()
export class ConflictsReader {
  constructor(
    private readonly bookings: BookingsOutsideShift,
    private readonly shifts: ShiftsRepository,
    private readonly leaves: LeavesRepository,
    private readonly closures: BranchClosures,
    private readonly eligibility: Eligibility,
    private readonly assignments: Assignments,
    private readonly directory: PeopleDirectory,
    private readonly catalog: ServiceCatalog,
  ) {}

  async read(db: Tx, query: ConflictsQuery): Promise<ScheduleConflict[]> {
    const { branch_id: branchId, from, to } = query;
    const blocks = await this.bookings.bookings.forBranchDates(db, {
      branch_id: branchId,
      from,
      to,
    });
    if (blocks.length === 0) return [];
    const items = await this.bookings.bookings.itemsOf(
      db,
      blocks.map((block) => block.booking_id),
    );
    const employeeIds = [...new Set(blocks.map((block) => block.booked_employee_id))];
    const serviceIds = [...new Set(items.map((item) => item.service_id))];
    const range = { from, to };
    const [shifts, leaves, closed, periods, statuses, sellable] = await Promise.all([
      this.shifts.activeShifts(db, { employee_ids: employeeIds, branch_id: branchId, ...range }),
      this.leaves.blocksFor(db, {
        employee_ids: employeeIds,
        statuses: [LeaveStatus.APPROVED],
        ...range,
      }),
      this.closures.onDates({ branch_ids: [branchId], ...range }),
      this.assignments.periodsAt(db, { branch_id: branchId, ...range }),
      this.directory.statusesOf(db, employeeIds),
      this.catalog.sellableAt(db, branchId, serviceIds),
    ]);
    const itemsOf = new Map<string, string[]>();
    for (const item of items) {
      itemsOf.set(item.booking_id, [...(itemsOf.get(item.booking_id) ?? []), item.service_id]);
    }
    const pairs = blocks.flatMap((block) =>
      (itemsOf.get(block.booking_id) ?? []).map((serviceId) => ({
        employee_id: block.booked_employee_id,
        service_id: serviceId,
        date: block.business_date,
        home: block.location_type === LocationType.HOME,
      })),
    );
    const eligible = new Set(
      (await this.eligibility.eligibleSet(db, { branch_id: branchId, pairs })).map(
        (pair) => `${pair.employee_id}|${pair.service_id}|${pair.date}|${String(pair.home)}`,
      ),
    );
    const closedDates = new Set(closed.map((entry) => entry.date));
    const sellableIds = new Set(sellable);

    const out: ScheduleConflict[] = [];
    for (const block of blocks) {
      const services = itemsOf.get(block.booking_id) ?? [];
      const home = block.location_type === LocationType.HOME;
      const date = block.business_date;
      const reasons = conflictReasons(
        {
          block: { start: block.block_starts_at.getTime(), end: block.block_ends_at.getTime() },
          date,
          shifts: shifts.filter(
            (shift) => shift.employee_id === block.booked_employee_id && shift.shift_date === date,
          ),
          leaves: leaves.filter((leave) => leave.employee_id === block.booked_employee_id),
          closed: closedDates.has(date),
          notEligible: services.some(
            (serviceId) =>
              !eligible.has(`${block.booked_employee_id}|${serviceId}|${date}|${String(home)}`),
          ),
          assigned: periods.some(
            (period) =>
              period.employee_id === block.booked_employee_id &&
              period.effective_from <= date &&
              (period.effective_to === null || date <= period.effective_to),
          ),
          active: statuses.get(block.booked_employee_id) === EmployeeStatus.ACTIVE,
          serviceInactive: services.some((serviceId) => !sellableIds.has(serviceId)),
        },
        LEAVE_HALF_DAY_CUTOFF,
      );
      for (const reason of reasons) {
        out.push({
          booking_id: block.booking_id,
          employee_id: block.booked_employee_id,
          branch_id: block.branch_id,
          starts_at: toMmtIso(block.starts_at),
          ends_at: toMmtIso(block.ends_at),
          reason,
        });
      }
    }
    return out;
  }
}
