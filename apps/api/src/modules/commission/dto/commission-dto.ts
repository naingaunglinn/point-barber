import {
  type CommissionPlan,
  type CommissionPlanStatus,
  type CommissionPreviewItem,
  type Mmk,
  type PlanAssignment,
  type TierCommission,
  businessDateOf,
  moneyToWire,
  toMmtIsoMillis,
} from '@point/shared';

// The DTO mappers of the commission answers (add-commission-plans design D8 · API-IDEM-04 · CG-API-03):
// `created_at` and `updated_at` keep the milliseconds, because the client echoes `updated_at` as
// `expected_updated_at` and the stale check compares to the millisecond. Money is a `bigint` in the
// service and a JSON integer on the wire (`moneyToWire` throws outside the safe-integer range).

const wire = (amount: bigint): number => moneyToWire(amount as Mmk);
/** A rate as a JSON number: `numeric(5,2)` has at most 2 decimals, so the text round-trips. */
const rate = (value: { toString(): string }): number => Number(value.toString());
/** A `date` column (UTC midnight, which is 06:30 of the same Myanmar day) as `YYYY-MM-DD`. */
const dateOf = (value: Date): string => businessDateOf(value);

export interface PlanRow {
  readonly id: string;
  readonly name_mm: string;
  readonly name_en: string | null;
  readonly description_mm: string | null;
  readonly status: number;
  readonly archived_at: Date | null;
  readonly created_at: Date;
  readonly updated_at: Date;
}

export interface TierRow {
  readonly tier_order: number;
  readonly from_amount: bigint;
  readonly to_amount: bigint | null;
  readonly rate_percent: { toString(): string };
}

export interface PlanUse {
  /** Referenced by any assignment, withdrawn or ended ones included (tiers frozen). */
  readonly in_use: boolean;
  /** Open or future, non-archived rows. */
  readonly active_assignment_count: number;
}

export function toCommissionPlanDto(
  plan: PlanRow,
  tiers: readonly TierRow[],
  use: PlanUse,
  assignments?: readonly PlanAssignment[],
): CommissionPlan {
  return {
    id: plan.id,
    name_mm: plan.name_mm,
    name_en: plan.name_en,
    description_mm: plan.description_mm,
    status: plan.status as CommissionPlanStatus,
    archived_at: plan.archived_at === null ? null : toMmtIsoMillis(plan.archived_at),
    tiers: tiers.map((tier) => ({
      tier_order: tier.tier_order,
      from_amount: wire(tier.from_amount),
      to_amount: tier.to_amount === null ? null : wire(tier.to_amount),
      rate_percent: rate(tier.rate_percent),
    })),
    in_use: use.in_use,
    active_assignment_count: use.active_assignment_count,
    ...(assignments === undefined ? {} : { assignments: [...assignments] }),
    created_at: toMmtIsoMillis(plan.created_at),
    updated_at: toMmtIsoMillis(plan.updated_at),
  };
}

export interface EmployeeRef {
  readonly id: string;
  readonly display_name: string;
  readonly employee_code: string | null;
}

export interface AssignmentRow {
  readonly id: string;
  readonly branch_id: string | null;
  readonly effective_from: Date;
  readonly effective_to: Date | null;
  readonly note: string | null;
  readonly created_at: Date;
  readonly updated_at: Date;
}

export interface AssignmentRefs {
  readonly employee: EmployeeRef;
  readonly plan: { readonly id: string; readonly name_mm: string; readonly name_en: string | null };
  readonly assigned_by: { readonly user_id: string; readonly display_name: string };
}

export function toPlanAssignmentDto(
  row: AssignmentRow,
  refs: AssignmentRefs,
  used: boolean,
): PlanAssignment {
  return {
    id: row.id,
    employee: refs.employee,
    commission_plan: refs.plan,
    branch_id: row.branch_id,
    effective_from: dateOf(row.effective_from),
    effective_to: row.effective_to === null ? null : dateOf(row.effective_to),
    assigned_by: refs.assigned_by,
    note: row.note,
    used,
    created_at: toMmtIsoMillis(row.created_at),
    updated_at: toMmtIsoMillis(row.updated_at),
  };
}

export interface PreviewRow {
  readonly employee: EmployeeRef;
  readonly assignment_id: string;
  readonly branch_id: string | null;
  /** Business dates `YYYY-MM-DD`: the window the plan counts in this month. */
  readonly window_from: string;
  readonly window_to: string;
  readonly commissionable_amount: bigint;
  readonly result: TierCommission;
}

export function toPreviewItemDto(row: PreviewRow): CommissionPreviewItem {
  return {
    employee: row.employee,
    assignment_id: row.assignment_id,
    branch_id: row.branch_id,
    window_from: row.window_from,
    window_to: row.window_to,
    commissionable_amount: wire(row.commissionable_amount),
    commission_amount: wire(row.result.commission_amount),
    effective_rate_percent: row.result.effective_rate_percent,
    tier_breakdown: row.result.tier_breakdown.map((tier) => ({
      tier_order: tier.tier_order,
      from_amount: wire(tier.from_amount),
      to_amount: tier.to_amount === null ? null : wire(tier.to_amount),
      rate_percent: tier.rate_percent,
      base_amount: wire(tier.base_amount),
      commission_amount: wire(tier.commission_amount),
    })),
    // No reversal before payroll runs exist (spec "Preview shows no reversal…"); add-payroll-runs
    // (row 53) replaces this constant with the commission of refunds of finalized sales.
    reversal_amount: 0,
  };
}
