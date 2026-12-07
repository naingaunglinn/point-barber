import {
  type BusinessDate,
  type Mmk,
  type TierBreakdownRow,
  subtractMoney,
  sumMoney,
  tierCommission,
} from '@point/shared';

import type { ActiveAssignment } from '../../commission/index.js';
import type { SaleServiceLine } from '../inputs/payroll-input-ports.js';
import type { EarnLineBase } from './largest-remainder.js';

// The commission part of the engine (P5-RULE-02 · D-COM-01 · D-COM-02 · D-COM-03 · owner C5 · add-payroll-runs
// task 3.6): one result per non-archived assignment overlapping the period, based on the net of the SERVICE
// lines of FINISHED sales whose effective performer is the employee, whose sale date lies in the assignment's
// days within the period and which belong to the assignment's branch. Pure, bigint only; the lines come from
// `SalesInputs.serviceLines` (already effective performer, FINISHED, not removed) and the assignments from
// `CommissionPlanReads.assignmentsInPeriod`.

export interface CommissionResultDraft {
  readonly assignment_id: string;
  readonly employee_id: string;
  /** The assignment's days inside the period. */
  readonly window: { readonly start: BusinessDate; readonly end: BusinessDate };
  readonly commissionable_amount: bigint;
  readonly commission_amount: bigint;
  /** `commission ÷ base × 100` to 4 decimals; 0 for a zero base. */
  readonly effective_rate_percent: number;
  readonly tier_breakdown: readonly TierBreakdownRow[];
  /** The lines with a net base above 0, in line order — the EARN lines of task 3.13. */
  readonly earn_lines: readonly (EarnLineBase & { readonly branch_id: string })[];
}

const later = (a: BusinessDate, b: BusinessDate): BusinessDate => (a > b ? a : b);
const earlier = (a: BusinessDate, b: BusinessDate): BusinessDate => (a < b ? a : b);

/**
 * The results of `assignments` over `period`, in the order of `assignments`. A line counts for one assignment
 * only (the first that fits), because an EARN line is unique per sale item. A line whose net base (line total
 * minus the refunds recorded up to the cutoff) is 0 or less gives no EARN line. Thresholds are the plan's own:
 * a window that starts inside the period never prorates them.
 */
export function commissionResults(
  assignments: readonly ActiveAssignment[],
  lines: readonly SaleServiceLine[],
  period: { readonly start: BusinessDate; readonly end: BusinessDate },
): CommissionResultDraft[] {
  const taken = new Set<string>();
  return assignments.map((assignment) => {
    const window = {
      start: later(assignment.effective_from, period.start),
      end:
        assignment.effective_to === null
          ? period.end
          : earlier(assignment.effective_to, period.end),
    };
    const earn: (EarnLineBase & { branch_id: string })[] = [];
    for (const line of lines) {
      if (taken.has(line.sale_item_id)) continue;
      if (line.employee_id !== assignment.employee_id) continue;
      if (assignment.branch_id !== null && line.branch_id !== assignment.branch_id) continue;
      if (line.business_date < window.start || line.business_date > window.end) continue;
      const net = subtractMoney(line.line_total_amount as Mmk, line.refunded_amount as Mmk);
      taken.add(line.sale_item_id);
      if (net <= 0n) continue;
      earn.push({
        sale_item_id: line.sale_item_id,
        business_date: line.business_date,
        branch_id: line.branch_id,
        base_amount: net,
      });
    }
    const base = sumMoney(earn.map((line) => line.base_amount as Mmk));
    const tiers = tierCommission(assignment.tiers, base);
    return {
      assignment_id: assignment.assignment_id,
      employee_id: assignment.employee_id,
      window,
      commissionable_amount: base,
      commission_amount: tiers.commission_amount,
      effective_rate_percent: tiers.effective_rate_percent,
      tier_breakdown: tiers.tier_breakdown,
      earn_lines: earn,
    };
  });
}
