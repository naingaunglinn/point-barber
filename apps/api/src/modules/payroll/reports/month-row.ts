import type { Mmk } from '@point/shared';

import type { EmployeeCell } from '../repositories/commission-payroll-report.repository.js';

// One row of report ⑦'s `by_employee_month` (add-reports-operations design D3 · D7): a final run's entry or a
// provisional month's preview figures.

/** One employee in one month: a final run's entry, or the provisional preview figures. */
export interface MonthRow {
  readonly month: string;
  readonly run_id: string | null;
  readonly run_status: number | null;
  readonly provisional: boolean;
  readonly employee: EmployeeCell;
  readonly commissionable: Mmk;
  readonly tier_reached: number | null;
  readonly commission: Mmk;
  readonly reversal: Mmk;
  readonly basic: Mmk | null;
  readonly gross: Mmk | null;
  readonly deduction: Mmk | null;
  readonly net: Mmk | null;
  readonly paid_at: Date | null;
}

/** The highest `tier_order` with a base above 0 in the stored breakdowns (OP3 ★); null when none. */
export function tierReached(breakdowns: readonly unknown[]): number | null {
  let highest: number | null = null;
  for (const breakdown of breakdowns) {
    if (!Array.isArray(breakdown)) continue;
    for (const tier of breakdown as { tier_order?: unknown; base_amount?: unknown }[]) {
      const order = Number(tier.tier_order);
      if (BigInt(String(tier.base_amount ?? 0)) > 0n && (highest === null || order > highest)) {
        highest = order;
      }
    }
  }
  return highest;
}
