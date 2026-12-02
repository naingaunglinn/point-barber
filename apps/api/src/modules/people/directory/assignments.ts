import { Injectable } from '@nestjs/common';
import type { BusinessDate } from '@point/shared';

import { businessDaysBetween } from '../../../common/business-days.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import {
  type AssignmentPeriod,
  AssignmentsRepository,
} from '../repositories/assignments.repository.js';

// "ACTIVE and assigned to that branch on the visit date" (P4.VIS.03 · D-AUTH-07 — 422
// not_assigned_to_branch at START, and the collector of a payment — add-walkin-visit-checkout); the
// assignments of a period for the schedule (add-schedule-patterns design D1 · owner PT4).
@Injectable()
export class Assignments {
  constructor(private readonly repository: AssignmentsRepository) {}

  isActiveAndAssigned(
    db: Tx,
    key: { readonly employee_id: string; readonly branch_id: string; readonly date: string },
  ): Promise<boolean> {
    return this.repository.activeAndAssigned(db, key);
  }

  /** The ids of the ACTIVE employees assigned to the branch on `date` (the collector list — P4.SAL.14). */
  activeAssignedAt(db: Tx, branchId: string, date: string): Promise<string[]> {
    return this.repository.activeAssignedAt(db, { branch_id: branchId, date });
  }

  /**
   * Assigned to the branch on the date — the assignment only, whatever the employee's or the user's
   * status (add-service-eligibility design D1 · reading 8); `isActiveAndAssigned` stays for START.
   */
  isAssigned(
    db: Tx,
    key: { readonly employee_id: string; readonly branch_id: string; readonly date: string },
  ): Promise<boolean> {
    return this.repository.assigned(db, key);
  }

  /** The ids of the employees assigned to the branch on the date, any status (P2.ELG.01). */
  employeesAssignedOn(
    db: Tx,
    key: { readonly branch_id: string; readonly date: string },
  ): Promise<string[]> {
    return this.repository.assignedOn(db, key);
  }

  /**
   * The employee's branch assignments overlapping `from` … `to` (Myanmar calendar dates, both
   * inclusive), ended ones included — whatever the employee's status.
   */
  assignmentsOf(
    db: Tx,
    employeeId: string,
    range: { readonly from: string; readonly to: string },
  ): Promise<AssignmentPeriod[]> {
    return this.repository.overlapping(db, { employee_id: employeeId, ...range });
  }

  /** The ids of the employees with an assignment of `branch_id` overlapping `from` … `to`, by id. */
  employeesAt(
    db: Tx,
    key: { readonly branch_id: string; readonly from: string; readonly to: string },
  ): Promise<string[]> {
    return this.repository.employeesAt(db, key);
  }

  /** Every assignment of `branch_id` overlapping `from` … `to`, with its employee (leave blocks, conflicts). */
  periodsAt(
    db: Tx,
    key: { readonly branch_id: string; readonly from: string; readonly to: string },
  ): Promise<(AssignmentPeriod & { readonly employee_id: string })[]> {
    return this.repository.periodsAt(db, key);
  }

  /**
   * Per date `from … to` (every date has an entry) the ids of the ACTIVE employees with an
   * `employee_branches` row of the branch effective that day, by id — `isActiveAndAssigned` over a range
   * in one query (add-availability-lookup design D1 · P2-RULE-10 step 1). `employee_ids` narrows it.
   */
  async activeAssignedByDate(
    db: Tx,
    key: {
      readonly branch_id: string;
      readonly from: BusinessDate;
      readonly to: BusinessDate;
      readonly employee_ids?: readonly string[];
    },
  ): Promise<Map<BusinessDate, string[]>> {
    const periods = await this.repository.activePeriodsAt(db, key);
    return new Map(
      businessDaysBetween(key.from, key.to).map((date) => [
        date,
        [
          ...new Set(
            periods
              .filter(
                (period) =>
                  period.effective_from <= date &&
                  (period.effective_to === null || date <= period.effective_to),
              )
              .map((period) => period.employee_id),
          ),
        ].sort(),
      ]),
    );
  }
}
