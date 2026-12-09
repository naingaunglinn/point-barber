import type { ApprovalTypeKey, DashboardCardKey, DashboardTileKey } from './keys.js';

// The locked gate of every tile, card and approval type (add-dashboards design D2 · D3 · P8-RULE-16 · AD-DSH-04 ·
// P8.DSH.04). One table, read by the registry (an entry registered with another gate is refused — risk R2) and
// mirrored by the web (`useHomeVariant`, task 3.1). A gate is one locked code, or — for `view⁺` — any code of a
// module at any scope (API-PERM-03); `company: true` = a company-scope assignment of it is required (a `private`
// code, a `company`-level code, and the jobs card's `settings.view⁺`).

export type DashboardGate =
  | { readonly code: string; readonly company: boolean }
  | { readonly module: string; readonly company: boolean };

const code = (name: string, company = false): DashboardGate => ({ code: name, company });
const anyOf = (name: string, company = false): DashboardGate => ({ module: name, company });

export const DASHBOARD_TILE_GATES: Readonly<Record<DashboardTileKey, DashboardGate>> = {
  revenue_today: code('report_sales.view'),
  revenue_month: code('report_sales.view'),
  service_visits_today: code('report_sales.view'),
  avg_per_visit_month: code('report_sales.view'),
  branch_comparison_month: code('report_sales.view'),
  top_barbers_month: code('report_barber_performance.view'),
  bookings_today: code('report_bookings_customers.view'),
  online_bookings_month: code('report_bookings_customers.view'),
  returning_rate_month: code('report_bookings_customers.view'),
  attendance_today: code('report_attendance_leave.view'),
  low_stock_count: code('report_stock.view'),
  expenses_month: code('pnl.view'),
  net_profit_month: code('pnl.view'),
};

export const DASHBOARD_CARD_GATES: Readonly<Record<DashboardCardKey, DashboardGate>> = {
  open_visits: anyOf('visit'),
  discount_requests_pending: code('discount.approve'),
  expenses_pending: code('expense.approve'),
  incomes_pending: code('income.approve'),
  leave_pending: code('leave.approve'),
  attendance_exceptions_open: code('attendance.resolve'),
  kbzpay_unverified_today: code('payment.verify'),
  days_not_closed: anyOf('closing'),
  transfers_in_transit: anyOf('transfer'),
  low_stock: anyOf('stock'),
  negative_stock: anyOf('stock'),
  stock_counts_in_progress: anyOf('stock'),
  must_return_outstanding: anyOf('cashout'),
  payroll_unpaid: code('payroll.view', true),
  purchases_to_post: code('purchase.post'),
  jobs_failing: anyOf('settings', true),
  backups: code('backup.view', true),
};

export const APPROVAL_TYPE_GATES: Readonly<Record<ApprovalTypeKey, DashboardGate>> = {
  discount_requests: code('discount.approve'),
  leave: code('leave.approve'),
  expenses: code('expense.approve'),
  incomes: code('income.approve'),
  attendance_exceptions: code('attendance.resolve'),
  purchase_posts: code('purchase.post'),
};

/** Two gates are the same gate. */
export function sameGate(a: DashboardGate, b: DashboardGate): boolean {
  if (a.company !== b.company) return false;
  if ('code' in a && 'code' in b) return a.code === b.code;
  if ('module' in a && 'module' in b) return a.module === b.module;
  return false;
}
