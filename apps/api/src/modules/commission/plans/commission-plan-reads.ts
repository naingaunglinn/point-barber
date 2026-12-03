import { Injectable } from '@nestjs/common';
import {
  type BusinessDate,
  type CommissionPlan,
  ErrorCode,
  type CommissionPlansQuery,
  type PlanAssignment,
  businessDateOf,
} from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { CurrentCompany } from '../../people/index.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { isUuid } from '../../../common/http/uuid-v7.js';
import { CommissionAssignmentReads } from '../assignments/commission-assignment-reads.js';
import { type PlanUse, toCommissionPlanDto } from '../dto/commission-dto.js';
import {
  CommissionPlansRepository,
  type PlanWithTiers,
} from '../repositories/commission-plans.repository.js';
import { EmployeeCommissionPlansRepository } from '../repositories/employee-commission-plans.repository.js';
import { type ActiveAssignment, toActiveAssignment } from './active-assignment.js';

// P5.COM.01 — the plan list with the in-use flags (add-commission-plans design D1 · D8). The access check
// is the controller's (company scope, `commission.view` or any other code of the module); this reads what
// it is asked.

const NEVER_ASSIGNED: PlanUse = { in_use: false, active_assignment_count: 0 };

@Injectable()
export class CommissionPlanReads {
  constructor(
    private readonly repository: CommissionPlansRepository,
    private readonly company: CurrentCompany,
    private readonly clock: Clock,
    private readonly assignments: CommissionAssignmentReads,
    private readonly assignmentRows: EmployeeCommissionPlansRepository,
  ) {}

  /**
   * Design D3, for row 50: the one non-archived assignment of the employee effective on `date` that covers
   * `branch_id` — the branch row of that branch if any, else the all-branch row — with the plan's tiers. The
   * plan's status is not checked (an INACTIVE plan keeps working); a withdrawn or ended row is never returned.
   */
  async assignmentOn(
    tx: Tx,
    query: { employee_id: string; branch_id: string; date: BusinessDate },
  ): Promise<ActiveAssignment | null> {
    const [row] = await this.assignmentRows.onDate(
      tx,
      query.employee_id,
      query.branch_id,
      new Date(`${query.date}T00:00:00Z`),
    );
    return row === undefined ? null : toActiveAssignment(row);
  }

  /**
   * Design D3, for rows 50 and 53: every non-archived assignment overlapping `from`..`to`, with tiers, ordered by
   * `employee_id`, `effective_from`, `id` and bounded by `READ_ROW_CEILING`.
   */
  async assignmentsInPeriod(
    tx: Tx,
    query: { employee_ids?: readonly string[]; from: BusinessDate; to: BusinessDate },
  ): Promise<ActiveAssignment[]> {
    const rows = await this.assignmentRows.inPeriod(tx, {
      from: new Date(`${query.from}T00:00:00Z`),
      to: new Date(`${query.to}T00:00:00Z`),
      ...(query.employee_ids === undefined ? {} : { employee_ids: query.employee_ids }),
    });
    return rows.map(toActiveAssignment);
  }

  /** Today in Myanmar as a `date` value: the day a row must reach to count as current or future. */
  today(): Date {
    return new Date(`${businessDateOf(this.clock.now())}T00:00:00Z`);
  }

  /** The assignment flags of one plan (a write reads them after it holds the plan row lock). */
  async useOfOne(tx: Tx, planId: string): Promise<PlanUse> {
    return (await this.repository.useOf(tx, [planId], this.today())).get(planId) ?? NEVER_ASSIGNED;
  }

  async list(tx: Tx, query: CommissionPlansQuery): Promise<CommissionPlan[]> {
    const plans = await this.repository.list(tx, await this.company.id(tx), {
      statuses: query.status,
      includeArchived: query.include_archived,
    });
    return this.present(tx, plans);
  }

  /** P5.COM.03 — the plan as in the list plus its current and future assignments; 404 for an unknown id. */
  async detail(tx: Tx, id: string): Promise<CommissionPlan> {
    const plan = isUuid(id) ? await this.repository.find(tx, await this.company.id(tx), id) : null;
    if (plan === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    const [dto] = await this.present(tx, [plan], await this.assignments.ofPlan(tx, id));
    if (dto === undefined) throw new Error('commission plan DTO missing');
    return dto;
  }

  /** The DTOs of `plans`, with `in_use` and `active_assignment_count` read in two grouped queries. */
  async present(
    tx: Tx,
    plans: readonly PlanWithTiers[],
    assignments?: readonly PlanAssignment[],
  ): Promise<CommissionPlan[]> {
    const use = await this.repository.useOf(
      tx,
      plans.map((plan) => plan.id),
      this.today(),
    );
    return plans.map((plan) =>
      toCommissionPlanDto(plan, plan.tiers, use.get(plan.id) ?? NEVER_ASSIGNED, assignments),
    );
  }
}
