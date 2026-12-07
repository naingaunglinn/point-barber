import { type BusinessDate, businessDateOf } from '@point/shared';

import type { AssignmentWithPlan } from '../repositories/employee-commission-plans.repository.js';

// `ActiveAssignment` of add-commission-plans design D3: what rows 50 and 53 read — ids and dates of the
// assignment, the plan's name and its tiers (amounts are `bigint` whole MMK, a rate stays the exact decimal text
// of the `numeric(5,2)` column, which `tierCommission` accepts). Never an archived row.

export interface ActiveAssignment {
  readonly assignment_id: string;
  readonly employee_id: string;
  readonly branch_id: string | null;
  readonly effective_from: BusinessDate;
  readonly effective_to: BusinessDate | null;
  readonly plan: { readonly id: string; readonly name_mm: string; readonly name_en: string | null };
  readonly tiers: readonly {
    readonly tier_order: number;
    readonly from_amount: bigint;
    readonly to_amount: bigint | null;
    readonly rate_percent: string;
  }[];
}

export const toActiveAssignment = (row: AssignmentWithPlan): ActiveAssignment => ({
  assignment_id: row.id,
  employee_id: row.employee_id,
  branch_id: row.branch_id,
  effective_from: businessDateOf(row.effective_from),
  effective_to: row.effective_to === null ? null : businessDateOf(row.effective_to),
  plan: { id: row.plan.id, name_mm: row.plan.name_mm, name_en: row.plan.name_en },
  tiers: row.plan.tiers.map((tier) => ({
    tier_order: tier.tier_order,
    from_amount: tier.from_amount,
    to_amount: tier.to_amount,
    rate_percent: tier.rate_percent.toString(),
  })),
});
