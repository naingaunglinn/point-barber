import { Injectable } from '@nestjs/common';
import {
  type CommissionPlan,
  type CommissionPlansQuery,
  type PlanAssignment,
  businessDateOf,
} from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { CurrentCompany } from '../../people/index.js';
import { type PlanUse, toCommissionPlanDto } from '../dto/commission-dto.js';
import {
  CommissionPlansRepository,
  type PlanWithTiers,
} from '../repositories/commission-plans.repository.js';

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
  ) {}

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
