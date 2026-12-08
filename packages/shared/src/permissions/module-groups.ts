// The menu group of every permission module (AD-NAV-02 · AD-PERM-06 · AD-PERM-07 · owner RM8 ★ A ·
// add-role-permission-matrix design D9). The role editor groups the matrix rows by these groups. The map
// holds **every module of API Parts 1 – 8** (53 modules), so a later change of those parts edits nothing
// here; a module outside them is shown under PERMISSION_FALLBACK_GROUP, and a unit test over
// `permissions.json` fails for a module that has no entry.

export const PERMISSION_GROUPS = [
  'calendar',
  'sales',
  'customers',
  'team',
  'money',
  'stock',
  'reports',
  'website',
  'settings',
] as const;

export type PermissionGroup = (typeof PERMISSION_GROUPS)[number];

/**
 * No source names a group for `data` (`data.export` is the Export menu of lists and reports, AD-LIST-07):
 * it takes the group of the other Part 8 platform codes (`import`, `backup`, `audit`), and so does any
 * module outside Parts 1 – 8.
 */
export const PERMISSION_FALLBACK_GROUP: PermissionGroup = 'settings';

export const PERMISSION_MODULE_GROUPS: Readonly<Record<string, PermissionGroup>> = {
  booking: 'calendar',
  visit: 'sales',
  sale: 'sales',
  payment: 'sales',
  discount: 'sales',
  customer: 'customers',
  employee: 'team',
  role: 'team',
  schedule: 'team',
  leave: 'team',
  attendance: 'team',
  attendance_qr: 'team',
  closing: 'money',
  cashout: 'money',
  expense: 'money',
  income: 'money',
  pnl: 'money',
  payroll: 'money',
  commission: 'money',
  receivable: 'money',
  product: 'stock',
  supplier: 'stock',
  stock: 'stock',
  purchase: 'stock',
  transfer: 'stock',
  report_sales: 'reports',
  report_barber_performance: 'reports',
  report_payments: 'reports',
  report_discounts_refunds: 'reports',
  report_closing_cash: 'reports',
  report_commission_payroll: 'reports',
  report_attendance_leave: 'reports',
  report_bookings_customers: 'reports',
  report_stock: 'reports',
  website: 'website',
  company: 'settings',
  branch: 'settings',
  settings: 'settings',
  service: 'settings',
  price: 'settings',
  eligibility: 'settings',
  payment_method: 'settings',
  booking_cancel_reason: 'settings',
  leave_type: 'settings',
  cashout_reason: 'settings',
  finance_category: 'settings',
  payroll_category: 'settings',
  stock_adjustment_reason: 'settings',
  notification: 'settings',
  import: 'settings',
  backup: 'settings',
  audit: 'settings',
  data: 'settings',
};

/** An own entry only: a module called `constructor` is not the object's method. */
function mapped(
  map: Readonly<Record<string, PermissionGroup>>,
  module: string,
): PermissionGroup | undefined {
  return Object.hasOwn(map, module) ? map[module] : undefined;
}

/** The group of a module; a module the map does not know falls back to PERMISSION_FALLBACK_GROUP. */
export function groupOf(module: string): PermissionGroup {
  return mapped(PERMISSION_MODULE_GROUPS, module) ?? PERMISSION_FALLBACK_GROUP;
}

/** Throws with the name of the first module of `modules` that has no entry in `map` (RM8). */
export function assertEveryModuleMapped(
  modules: readonly string[],
  map: Readonly<Record<string, PermissionGroup>> = PERMISSION_MODULE_GROUPS,
): void {
  const missing = modules.find((module) => mapped(map, module) === undefined);
  if (missing !== undefined) {
    throw new Error(`permission module "${missing}" has no group in PERMISSION_MODULE_GROUPS`);
  }
}
