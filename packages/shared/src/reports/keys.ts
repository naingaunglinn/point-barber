// The ten reports (AD-RPT-04 order) with their number, route slug (RS3 ★) and view code (Part 8 §14). Report ⑥
// is gated by `pnl.view` (add-pnl); ⑦ – ⑩ are add-reports-operations (row 67 — `report_commission_payroll.view`
// is private: company scope only).

export const REPORT_KEYS = [
  'sales',
  'barber_performance',
  'payments',
  'discounts_refunds',
  'closing_cash',
  'expenses_pnl',
  'commission_payroll',
  'attendance_leave',
  'bookings_customers',
  'stock',
] as const;

export type ReportKey = (typeof REPORT_KEYS)[number];

export const REPORT_NUMBER: Readonly<Record<ReportKey, 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10>> = {
  sales: 1,
  barber_performance: 2,
  payments: 3,
  discounts_refunds: 4,
  closing_cash: 5,
  expenses_pnl: 6,
  commission_payroll: 7,
  attendance_leave: 8,
  bookings_customers: 9,
  stock: 10,
};

/** The path segment of the report: `/reports/<slug>` on the web and `/v1/reports/<slug>` on the API (RS3 ★). */
export const REPORT_SLUG: Readonly<Record<ReportKey, string>> = {
  sales: 'sales',
  barber_performance: 'barber-performance',
  payments: 'payments',
  discounts_refunds: 'discounts-refunds',
  closing_cash: 'closing-cash',
  expenses_pnl: 'expenses-pnl',
  commission_payroll: 'commission-payroll',
  attendance_leave: 'attendance-leave',
  bookings_customers: 'bookings-customers',
  stock: 'stock',
};

/** The view code of reports ① – ⑤ and ⑦ – ⑩ (Part 8 §14); ⑥ is gated by `pnl.view`. */
export const REPORT_VIEW_CODE = {
  sales: 'report_sales.view',
  barber_performance: 'report_barber_performance.view',
  payments: 'report_payments.view',
  discounts_refunds: 'report_discounts_refunds.view',
  closing_cash: 'report_closing_cash.view',
  commission_payroll: 'report_commission_payroll.view',
  attendance_leave: 'report_attendance_leave.view',
  bookings_customers: 'report_bookings_customers.view',
  stock: 'report_stock.view',
} as const;

export type ReportViewKey = keyof typeof REPORT_VIEW_CODE;

export function reportKeyOfSlug(slug: string): ReportKey | undefined {
  return REPORT_KEYS.find((key) => REPORT_SLUG[key] === slug);
}
