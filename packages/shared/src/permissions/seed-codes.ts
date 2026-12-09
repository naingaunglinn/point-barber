// The Part 4 codes of the seed roles (API Part 4 §9 · D-ROLE-07 · D-ROLE-09 · add-walkin-visit-checkout
// task 1.4) and the Part 2 schedule codes of the Manager (API Part 2 §12 · add-schedule-patterns task
// 1.3) and its Part 8 website codes (API Part 8 §14 · add-website-management task 1.2): the API's base
// seed gives them to the Manager and Barber roles it creates, and the development fixture modules 090
// and 310 add them to roles created before; add-service-catalogue adds the Part 2
// service codes of the Manager and fixture module 100 (task 1.3). This file imports nothing:
// db/seed/fixtures/*.mjs loads it directly with Node's type stripping.

/** Manager — branch scope; `sale.finish_override` = owner B2. */
export const MANAGER_PART4_CODES = [
  'visit.view',
  'visit.update',
  'visit.delete',
  'sale.view',
  'sale.create',
  'sale.delete',
  'sale.finish_override',
  'sale.override_price',
  'sale.late_entry',
  'payment.view',
  'payment.verify',
  'discount.view',
  'discount.approve',
] as const;

/** Barber — late entry (🔒 D-VIS-13 default) and a product sale without a service. */
export const BARBER_PART4_CODES = ['sale.late_entry', 'sale.create'] as const;

/**
 * Manager — the four schedule codes (Part 2 §12: Admin; Manager): `schedule.view` and `schedule.update` of
 * add-schedule-patterns, `schedule.create` and `schedule.delete` of add-schedule-roster; the Barber seed
 * role gets none.
 */
export const MANAGER_SCHEDULE_CODES = [
  'schedule.view',
  'schedule.create',
  'schedule.update',
  'schedule.delete',
] as const;

/**
 * Manager — Part 2 §12 "Seed: Manager (v1.3)" (add-service-catalogue design D3): the catalogue read and
 * the sale + duration of its own branches; the Barber holds no service code. Fixture module 100 adds
 * them to roles created before Part 2.
 */
export const MANAGER_PART2_SERVICE_CODES = ['service.view', 'service.update'] as const;

/**
 * Part 3 §7 (owner #9 · add-customer-management task 1.3): the Manager reads, adds and edits customers,
 * the Barber reads and adds them; `customer.delete` stays with the Admin. Fixture module 170 adds them
 * to roles created before Part 3.
 */
export const MANAGER_PART3_CUSTOMER_CODES = [
  'customer.view',
  'customer.create',
  'customer.update',
] as const;
export const BARBER_PART3_CUSTOMER_CODES = ['customer.view', 'customer.create'] as const;

/**
 * Part 3 §7 (owner #9 · D-ROLE-09 · add-staff-booking task 1.3): the Manager holds all four booking codes for
 * its branches, the Barber `booking.view` only (his own bookings need no code — P3-RULE-11). Fixture module
 * 180 adds them to roles created before this change.
 */
export const MANAGER_BOOKING_CODES = [
  'booking.view',
  'booking.create',
  'booking.update',
  'booking.delete',
] as const;
export const BARBER_BOOKING_CODES = ['booking.view'] as const;

/**
 * Manager — the two website codes of add-website-management (Part 8 §14: Admin; Manager — branch
 * scope reaches its own branches' hours and closures, owner F7); the Barber seed role gets none.
 */
export const MANAGER_WEBSITE_CODES = ['website.view', 'website.update'] as const;

/**
 * Manager — Part 7 §10 seed (add-daily-closing task 1.2 · D-FIN-06 (2)): the Manager saves the count and
 * closes the day; `closing.reopen` stays with the Admin and the Barber holds none.
 */
export const MANAGER_CLOSING_CODES = ['closing.view', 'closing.close'] as const;

/**
 * Manager — the two eligibility codes of add-service-eligibility (Part 2 §12: Admin; Manager — branch
 * scope, the path branch only — owner EL2); the Barber seed role gets none. Fixture module 130 adds them
 * to roles created before.
 */
export const MANAGER_ELIGIBILITY_CODES = ['eligibility.view', 'eligibility.update'] as const;

/**
 * Manager — Part 6 §10 seed (add-product-catalogue design D3): the product and supplier masters,
 * read-only. The other ten codes of the module stay with the Admin; the Barber holds none. Fixture
 * module 190 adds them to roles created before Part 6.
 */
export const MANAGER_PART6_CATALOGUE_CODES = ['product.view', 'supplier.view'] as const;

/**
 * Manager — Part 5 §14 seed (add-attendance-clock task 1.2 · D-ROLE-09): the branch QR is read and
 * issued for the branches of the assignment; revoking without replacement (`attendance_qr.delete`) stays
 * with the Admin, and the Barber holds none. Fixture module 330 adds them to roles created before.
 */
export const MANAGER_ATTENDANCE_QR_CODES = ['attendance_qr.view', 'attendance_qr.create'] as const;

/**
 * Manager — Part 2 §12 seed of the three price codes (add-service-prices recorded reading 2): `price.view`
 * only; `price.update` ("Manager if the owner wants") is ticked by the admin in the role matrix, `price.delete`
 * stays with the Admin, and the Barber holds none (D-ROLE-09). Fixture module 140 adds the code to roles
 * created before Part 2 prices.
 */
export const MANAGER_PRICE_CODES = ['price.view'] as const;

/**
 * Manager — Part 7 §10 seed (add-expenses-incomes design D3): the expense and manual income ledgers, view,
 * create and update at branch scope; `delete` and `approve` stay with the Admin, the Barber holds none.
 * Spread into the Manager set of `SeedRoles` like `MANAGER_PART7_CASHOUT_CODES` of add-cash-outs-returns.
 */
export const MANAGER_PART7_EXPENSE_INCOME_CODES = [
  'expense.view',
  'expense.create',
  'expense.update',
  'income.view',
  'income.create',
  'income.update',
] as const;

/**
 * Manager — Part 6 §10 seed (add-stock-levels-usage design D3): the four stock codes for the Manager's
 * branches. Fixture module 200 adds them to a Manager role created before this change.
 */
export const MANAGER_PART6_STOCK_CODES = [
  'stock.view',
  'stock.update',
  'stock.usage',
  'stock.adjust',
] as const;

/**
 * Manager — Part 6 §10 seed (add-stock-counts design D3 · owner D9): `stock.count` for the Manager's branches;
 * the Barber holds none. Fixture module 230 adds it to a Manager role created before this change.
 */
export const MANAGER_PART6_COUNT_CODES = ['stock.count'] as const;

/** Barber — Part 6 §10 seed (D-STK-04): "used up a bottle / box" only; the other three stay with the Manager. */
export const BARBER_PART6_STOCK_CODES = ['stock.usage'] as const;

/**
 * Manager — Part 6 §10 seed (add-purchases design D13 · owner D2): the four CRUD purchase codes for the
 * Manager's branches, not `purchase.post` (the Admin posts); the Barber holds none. Fixture module 210 adds
 * them to a Manager role created before this change.
 */
export const MANAGER_PART6_PURCHASE_CODES = [
  'purchase.view',
  'purchase.create',
  'purchase.update',
  'purchase.delete',
] as const;

/**
 * Manager — Part 8 §14 seed (add-reports-sales task 1.2 · add-reports-operations task 1.2 · D-ROLE-09 · owner F1): the
 * `report_*.view` codes for the Manager's branches — ① – ⑤ and ⑧ ⑨ ⑩. Not ⑦ (`report_commission_payroll.view` is
 * private — Admin only) and not ⑥ (`pnl.view`, add-pnl). The Barber seed holds none.
 */
export const MANAGER_REPORT_CODES = [
  'report_sales.view',
  'report_barber_performance.view',
  'report_payments.view',
  'report_discounts_refunds.view',
  'report_closing_cash.view',
  'report_attendance_leave.view',
  'report_bookings_customers.view',
  'report_stock.view',
] as const;

/**
 * Manager — Part 6 §10 seed (add-stock-transfers design D9 · owner D2 / D4): all six transfer codes for the
 * Manager's branches; the Barber holds none (the receiver needs no code — owner D4). Fixture module 220 adds
 * them to a Manager role created before this change.
 */
export const MANAGER_PART6_TRANSFER_CODES = [
  'transfer.view',
  'transfer.create',
  'transfer.update',
  'transfer.delete',
  'transfer.send',
  'transfer.receive',
] as const;

/**
 * Manager — Part 7 §10 seed (add-pnl task 1.2 · D-ROLE-09): `pnl.view` at branch scope, so a manager reads the P&L of
 * the branches they cover; the company P&L needs company scope (company-admin roles get the code from the catalogue
 * sync) and the Barber holds none.
 */
export const MANAGER_PART7_PNL_CODES = ['pnl.view'] as const;

/**
 * Manager — Part 7 §10 seed (add-cash-outs-returns design D3): the five cash-out codes at branch scope
 * (view, create, update, delete, return); the Barber seed holds none. Fixture module 210 adds them to
 * a Manager role created before this change.
 */
export const MANAGER_PART7_CASHOUT_CODES = [
  'cashout.view',
  'cashout.create',
  'cashout.update',
  'cashout.delete',
  'cashout.return',
] as const;

/**
 * Manager — Part 2 §12 seed (add-leave-requests design D1 · D-ROLE-09): all five `leave.*` codes for the
 * Manager's branches, `leave.approve` among them; the Barber holds none (a barber requests and cancels their own
 * leave without a code). Fixture module 160 adds them to a Manager role created before this change.
 */
export const MANAGER_LEAVE_CODES = [
  'leave.view',
  'leave.create',
  'leave.update',
  'leave.delete',
  'leave.approve',
] as const;

/**
 * Manager — Part 5 §14 seed (add-attendance-records design D1 · D-ROLE-09): all four `attendance.*` codes for the
 * Manager's branches; the Barber holds none (the own clock needs no code). Fixture module 340 adds them to a Manager
 * role created before this change.
 */
export const MANAGER_ATTENDANCE_CODES = [
  'attendance.view',
  'attendance.create',
  'attendance.update',
  'attendance.resolve',
] as const;

/**
 * Part 8 §14 (add-audit-log-screen task 1.1 · D-AUD-01 "manager = assigned branches"): the Manager reads the audit
 * log of its branches; the Barber holds none and the company admin gets it by the auto-grant (P1-RULE-12). Fixture
 * module 350 adds it to a Manager role created before this change.
 */
export const MANAGER_AUDIT_CODES = ['audit.view'] as const;
