import { Injectable } from '@nestjs/common';
import { type PlanAssignment, type PlanAssignmentsQuery, businessDateOf } from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { DisplayNames } from '../../people/index.js';
import { toPlanAssignmentDto } from '../dto/commission-dto.js';
import { CommissionRegistry } from '../ports/commission-registry.js';
import { CommissionPlansRepository } from '../repositories/commission-plans.repository.js';
import {
  type AssignmentRecord,
  EmployeeCommissionPlansRepository,
} from '../repositories/employee-commission-plans.repository.js';

// P5.CPA.01 and the assignments of the plan detail (add-commission-plans design D1 · D8): the rows come from
// the repository (never an archived one), the employee name and code from `people`, `used` from the
// `AssignmentUsage` port. Names, plans and `used` are read in one grouped query each, never per row.

const dayOf = (day: string): Date => new Date(`${day}T00:00:00Z`);

@Injectable()
export class CommissionAssignmentReads {
  constructor(
    private readonly repository: EmployeeCommissionPlansRepository,
    private readonly plans: CommissionPlansRepository,
    private readonly names: DisplayNames,
    private readonly registry: CommissionRegistry,
    private readonly clock: Clock,
  ) {}

  /** Today in Myanmar as a `date` value: the day a row must reach to count as current or future. */
  today(): Date {
    return dayOf(businessDateOf(this.clock.now()));
  }

  async list(tx: Tx, query: PlanAssignmentsQuery): Promise<PlanAssignment[]> {
    const rows = await this.repository.list(tx, {
      ...(query.employee_id === undefined ? {} : { employee_id: query.employee_id }),
      ...(query.commission_plan_id === undefined
        ? {}
        : { commission_plan_id: query.commission_plan_id }),
      ...(query.branch_id === undefined ? {} : { branch_id: query.branch_id }),
      ...(query.active_on === undefined ? {} : { active_on: dayOf(query.active_on) }),
      include_ended: query.include_ended,
      today: this.today(),
    });
    return this.present(tx, rows);
  }

  /** The current and future rows of one plan (P5.COM.03). */
  async ofPlan(tx: Tx, planId: string): Promise<PlanAssignment[]> {
    return this.present(tx, await this.repository.currentOfPlan(tx, planId, this.today()));
  }

  /** The DTOs of `rows`, in the order given. */
  async present(tx: Tx, rows: readonly AssignmentRecord[]): Promise<PlanAssignment[]> {
    if (rows.length === 0) return [];
    const locale = await this.names.callerLocale();
    const [employees, users, plans, used] = await Promise.all([
      this.names.refsOfEmployees(
        rows.map((row) => row.employee_id),
        locale,
      ),
      this.names.ofUsers(
        rows.map((row) => row.assigned_by_user_id),
        locale,
      ),
      this.plans.namesOf(
        tx,
        rows.map((row) => row.commission_plan_id),
      ),
      this.registry.usage.usedIds(
        tx,
        rows.map((row) => row.id),
      ),
    ]);
    return rows.map((row) => {
      const employee = employees.get(row.employee_id);
      const plan = plans.get(row.commission_plan_id);
      if (employee === undefined || plan === undefined) {
        throw new Error(`assignment ${row.id} names an employee or a plan that does not exist`);
      }
      return toPlanAssignmentDto(
        row,
        {
          employee,
          plan,
          assigned_by: {
            user_id: row.assigned_by_user_id,
            display_name: users.get(row.assigned_by_user_id) ?? '',
          },
        },
        used.has(row.id),
      );
    });
  }
}
