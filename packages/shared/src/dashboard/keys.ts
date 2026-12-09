// The dashboard keys in their fixed orders (add-dashboards task 1.1 · P8-RULE-16 · D1 · D2 · DS6 ★ · DS8 ★):
// tiles in the P8-RULE-16 table order, cards in the AD-DSH-04 order (then jobs and backups), approval types in the
// order of API Part 8 P8.DSH.04. The services return their items in these orders, whatever the registration order.

export const DASHBOARD_TILE_KEYS = [
  'revenue_today',
  'revenue_month',
  'service_visits_today',
  'avg_per_visit_month',
  'branch_comparison_month',
  'top_barbers_month',
  'bookings_today',
  'online_bookings_month',
  'returning_rate_month',
  'attendance_today',
  'low_stock_count',
  'expenses_month',
  'net_profit_month',
] as const;

export const DASHBOARD_CARD_KEYS = [
  'open_visits',
  'discount_requests_pending',
  'expenses_pending',
  'incomes_pending',
  'leave_pending',
  'attendance_exceptions_open',
  'kbzpay_unverified_today',
  'days_not_closed',
  'transfers_in_transit',
  'low_stock',
  'negative_stock',
  'stock_counts_in_progress',
  'must_return_outstanding',
  'payroll_unpaid',
  'purchases_to_post',
  'jobs_failing',
  'backups',
] as const;

export const APPROVAL_TYPE_KEYS = [
  'discount_requests',
  'leave',
  'expenses',
  'incomes',
  'attendance_exceptions',
  'purchase_posts',
] as const;

export type DashboardTileKey = (typeof DASHBOARD_TILE_KEYS)[number];
export type DashboardCardKey = (typeof DASHBOARD_CARD_KEYS)[number];
export type ApprovalTypeKey = (typeof APPROVAL_TYPE_KEYS)[number];

/** A position in a fixed order; a key outside the order sorts last (never thrown on: the order is a display rule). */
export function orderIndex(order: readonly string[], key: string): number {
  const index = order.indexOf(key);
  return index === -1 ? order.length : index;
}
