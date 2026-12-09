// Only this test reads files (db/source), so only it sees Node; the package itself does no I/O
// (CG-ARCH-07).
/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  AdjustmentReasonStatus,
  AllocationBasis,
  AttachmentKind,
  AttendanceExceptionStatus,
  AttendanceExceptionType,
  AttendanceMethod,
  AuditSource,
  BackupRunKind,
  BookingCancelActor,
  BookingChannel,
  BranchStatus,
  CancelReasonStatus,
  CancelReasonSystemCode,
  CommissionResultLineKind,
  CashOutAccountingType,
  CashOutReasonStatus,
  CashOutState,
  ClockOutSource,
  CompanyStatus,
  CustomerStatus,
  DayPortion,
  DiscountCodeStatus,
  DiscountInvalidReason,
  DiscountScope,
  DiscountType,
  EmployeeStatus,
  ExpenseCategorySystemCode,
  FinanceCategoryStatus,
  ExpenseCorrectionPath,
  ExpensePaidVia,
  ExpenseSource,
  LateEntryReason,
  LeaveStatus,
  LeaveTypeStatus,
  LocationType,
  LoginMethod,
  ManualReason,
  MovementType,
  PaymentMethodKind,
  PayrollAttendanceItemType,
  PayrollLineKind,
  PayrollLineSource,
  PayrollPeriodType,
  PayrollSystemCode,
  PayrollWarningCode,
  PaymentMethodStatus,
  PriceSource,
  ProductCategoryStatus,
  ProductStatus,
  PurchaseStatus,
  ProxyReason,
  ReceiptCounterKind,
  CommissionPlanStatus,
  ReceivableKind,
  RefundKind,
  RevokeReason,
  RoleStatus,
  STATUS_BY_TABLE,
  SaleAdjustmentType,
  SaleItemLineType,
  SaleStatus,
  ScopeType,
  ServicePricingMode,
  ServiceCategoryStatus,
  ServiceStatus,
  StockCountStatus,
  StockState,
  ReceiverType,
  StockTransferStatus,
  SupplierStatus,
  UiLanguage,
  UserStatus,
  VisitStatus,
} from './status.js';

// D-DB-03 · API-DATA-04 · AD-IMPL-04: every status code of the 19 tables of AD-CMP-05 has a named
// constant. The values are the DBML notes of point-sdd/docs/db (parts 1–8); this test pins each one.
describe('status constants', () => {
  it('pins every numeric value of the DBML notes', () => {
    expect(STATUS_BY_TABLE).toEqual({
      bookings: { CANCELLED: 0, BOOKED: 1, STARTED: 2, COMPLETED: 3 },
      visits: { INCOMPLETE: 0, STARTED: 1, COMPLETED: 2, FINISHED: 3 },
      sales: { CANCELLED: 0, OPEN: 1, FINISHED: 2 },
      discount_requests: { CANCELLED: 0, PENDING: 1, APPROVED: 2, REJECTED: 3 },
      leaves: { CANCELLED: 0, PENDING: 1, APPROVED: 2, REJECTED: 3 },
      payroll_runs: { CANCELLED: 0, DRAFT: 1, CALCULATED: 2, FINALIZED: 3, PUBLISHED: 4, PAID: 5 },
      attendance_exceptions: { VOID: 0, OPEN: 1, EXCUSED: 2, CONFIRMED: 3, LEAVE: 4 },
      purchases: { CANCELLED: 0, DRAFT: 1, POSTED: 2 },
      stock_transfers: { CANCELLED: 0, DRAFT: 1, SENT: 2, RECEIVED: 3 },
      stock_counts: { CANCELLED: 0, IN_PROGRESS: 1, POSTED: 2 },
      daily_closings: { OPEN: 1, CLOSED: 2 },
      expenses: { PENDING: 1, APPROVED: 2, REJECTED: 3 },
      manual_incomes: { PENDING: 1, APPROVED: 2, REJECTED: 3 },
      employee_receivables: { CANCELLED: 0, ACTIVE: 1, SETTLED: 2 },
      users: { DISABLED: 0, ACTIVE: 1, INVITED: 2 },
      employees: { INACTIVE: 0, ACTIVE: 1, RESIGNED: 2, TERMINATED: 3 },
      import_jobs: { CANCELLED: 0, UPLOADED: 1, VALIDATED: 2, CONFIRMED: 3, FAILED: 4 },
      import_job_rows: { PENDING: 1, VALID: 2, ERROR: 3, IMPORTED: 4, SKIPPED: 5 },
      backup_runs: { RUNNING: 1, SUCCESS: 2, FAILED: 3 },
      branches: { INACTIVE: 0, ACTIVE: 1 },
      leave_types: { INACTIVE: 0, ACTIVE: 1 },
      services: { INACTIVE: 0, ACTIVE: 1 },
      booking_cancel_reasons: { INACTIVE: 0, ACTIVE: 1 },
      customers: { INACTIVE: 0, ACTIVE: 1 },
      products: { INACTIVE: 0, ACTIVE: 1 },
      suppliers: { INACTIVE: 0, ACTIVE: 1 },
      commission_plans: { INACTIVE: 0, ACTIVE: 1 },
      stock_adjustment_reasons: { INACTIVE: 0, ACTIVE: 1 },
      roles: { INACTIVE: 0, ACTIVE: 1 },
    });
  });

  // add-branch-management — branches.status is the table of the branch list's status chips and of the
  // INACTIVE badge (design D9 · AD-CMP-05 master data: ACTIVE shows no badge).
  it('pins branches.status (part1) and holds it as the table `branches`', () => {
    expect(BranchStatus).toEqual({ INACTIVE: 0, ACTIVE: 1 });
    expect(STATUS_BY_TABLE.branches).toBe(BranchStatus);
  });

  // add-leave-types — leave_types.status, the leave-type list's chips and INACTIVE badge (design D9).
  it('holds leave_types.status as the table `leave_types`', () => {
    expect(STATUS_BY_TABLE.leave_types).toBe(LeaveTypeStatus);
  });

  // add-service-catalogue — services.status, the service list's chips and INACTIVE badge (design D11).
  it('holds services.status as the table `services`', () => {
    expect(STATUS_BY_TABLE.services).toBe(ServiceStatus);
  });

  // add-customer-management — customers.status likewise (design D11).
  it('holds customers.status (part3) as the table `customers`', () => {
    expect(STATUS_BY_TABLE.customers).toBe(CustomerStatus);
  });

  // add-product-catalogue — products.status and suppliers.status likewise (design D11).
  it('holds products.status and suppliers.status (part6) as the tables `products` and `suppliers`', () => {
    expect(STATUS_BY_TABLE.products).toBe(ProductStatus);
    expect(STATUS_BY_TABLE.suppliers).toBe(SupplierStatus);
  });

  it('holds the 71 (table, code) pairs of AD-CMP-05 and the 2 each of branches, leave_types, services, booking_cancel_reasons, customers, products, suppliers, stock_adjustment_reasons, commission_plans and roles, codes unique per table', () => {
    const tables = Object.values(STATUS_BY_TABLE);
    expect(tables).toHaveLength(29);
    expect(tables.reduce((sum, codes) => sum + Object.keys(codes).length, 0)).toBe(91);
    for (const codes of tables) {
      const values = Object.values(codes);
      expect(new Set(values).size).toBe(values.length);
    }
  });
});

// The sets of add-foundation-auth-access equal the CHECK lists of their columns in the locked
// constraint files (D-DB-03 · AD-IMPL-04) — task 1.2.
const source = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../db/source');
const files = [
  'part1-foundation-v3-constraints.sql',
  'part1b-login-v1-constraints.sql',
  'part8-system-website-v1-constraints.sql',
  'part4-visits-sales-payments-v1-constraints.sql',
  'part2-services-scheduling-v1-constraints.sql',
  'part3-customers-booking-v3-constraints.sql',
  'part5-commission-payroll-attendance-v1-constraints.sql',
  'part6-inventory-v1-constraints.sql',
  'part7-finance-closing-v1-constraints.sql',
].map((name) => readFileSync(join(source, name), 'utf8'));

/** The values of `CHECK (<column> IN (…))` (or `<column> IS NULL OR <column> IN (…)`). */
function checkList(table: string, column: string): number[] {
  const pattern = new RegExp(
    `ALTER TABLE ${table}\\s+ADD CONSTRAINT \\w+\\s+CHECK \\((?:${column} IS NULL OR )?${column} IN \\(([0-9, ]+)\\)\\)`,
  );
  for (const sql of files) {
    const match = pattern.exec(sql);
    if (match?.[1] !== undefined) return match[1].split(',').map((value) => Number(value.trim()));
  }
  throw new Error(`no CHECK list for ${table}.${column}`);
}

const sorted = (set: Record<string, number>) => Object.values(set).sort((a, b) => a - b);

describe('status constants = the CHECK lists of db/source', () => {
  it.each([
    ['UserStatus', UserStatus, 'users', 'status'],
    ['EmployeeStatus', EmployeeStatus, 'employees', 'status'],
    ['RoleStatus', RoleStatus, 'roles', 'status'],
    ['BranchStatus', BranchStatus, 'branches', 'status'],
    ['ScopeType', ScopeType, 'employee_roles', 'scope_type'],
    ['LoginMethod', LoginMethod, 'user_sessions', 'login_method'],
    ['RevokeReason', RevokeReason, 'user_sessions', 'revoke_reason'],
    ['AuditSource', AuditSource, 'audit_events', 'source'],
    ['UiLanguage', UiLanguage, 'users', 'ui_language'],
    // add-walkin-visit-checkout task 2.1
    ['VisitStatus', VisitStatus, 'visits', 'status'],
    ['LocationType', LocationType, 'visits', 'location_type'],
    // add-staff-booking task 1.4 — the channel and the cancel actor of a booking (DB Part 3)
    ['BookingChannel', BookingChannel, 'bookings', 'channel'],
    ['BookingCancelActor', BookingCancelActor, 'bookings', 'cancelled_by_actor'],
    ['SaleStatus', SaleStatus, 'sales', 'status'],
    ['SaleItemLineType', SaleItemLineType, 'sale_items', 'line_type'],
    ['PaymentMethodKind', PaymentMethodKind, 'payment_methods', 'kind'],
    ['PaymentMethodStatus', PaymentMethodStatus, 'payment_methods', 'status'],
    ['RefundKind', RefundKind, 'refunds', 'kind'],
    ['ReceiptCounterKind', ReceiptCounterKind, 'receipt_counters', 'kind'],
    // add-receivables task 1.4
    ['ReceivableKind', ReceivableKind, 'employee_receivables', 'kind'],
    // add-attendance-clock task 1.3 — the attendance enums of DB Part 5 (the status of an exception is above)
    ['AttendanceMethod', AttendanceMethod, 'attendance_records', 'method'],
    ['ClockOutSource', ClockOutSource, 'attendance_records', 'clock_out_source'],
    ['ManualReason', ManualReason, 'attendance_records', 'manual_reason'],
    ['AttendanceExceptionType', AttendanceExceptionType, 'attendance_exceptions', 'exception_type'],
    ['AttendanceExceptionStatus', AttendanceExceptionStatus, 'attendance_exceptions', 'status'],
    // add-commission-plans task 1.3
    ['CommissionPlanStatus', CommissionPlanStatus, 'commission_plans', 'status'],
    // add-walkin-visit-checkout tasks 2.2 – 2.4 (the enums of the response DTOs)
    ['ProxyReason', ProxyReason, 'visits', 'proxy_reason'],
    ['LateEntryReason', LateEntryReason, 'visits', 'late_entry_reason'],
    ['DiscountType', DiscountType, 'discount_requests', 'discount_type'],
    ['SaleAdjustmentType', SaleAdjustmentType, 'sale_adjustments', 'adjustment_type'],
    ['ServicePricingMode', ServicePricingMode, 'services', 'pricing_mode'],
    ['ServiceStatus', ServiceStatus, 'services', 'status'],
    // add-pilot-data-seed (the categories the pilot seed writes)
    ['ServiceCategoryStatus', ServiceCategoryStatus, 'service_categories', 'status'],
    ['CustomerStatus', CustomerStatus, 'customers', 'status'],
    // task 3.6 — the receipt files
    ['AttachmentKind', AttachmentKind, 'attachments', 'kind'],
    // add-company-profile task 1.5 — Company.status
    ['CompanyStatus', CompanyStatus, 'companies', 'status'],
    // add-leave-requests task 1.3 — the `status` and the `day_portion` of a leave (leaves_status_chk, leaves_portion_chk)
    ['LeaveStatus', LeaveStatus, 'leaves', 'status'],
    ['DayPortion', DayPortion, 'leaves', 'day_portion'],
    // add-leave-types task 1.4 — the `status` of the leave-type schemas
    ['LeaveTypeStatus', LeaveTypeStatus, 'leave_types', 'status'],
    // add-booking-cancel-reasons task 1.3 — the cancel-reason master list
    ['CancelReasonStatus', CancelReasonStatus, 'booking_cancel_reasons', 'status'],
    ['CancelReasonSystemCode', CancelReasonSystemCode, 'booking_cancel_reasons', 'system_code'],
    // add-product-catalogue task 1.4 — the four master statuses and the three document statuses its
    // archive guard reads (design D3 · D6); DB Part 6 constraints.
    ['ProductCategoryStatus', ProductCategoryStatus, 'product_categories', 'status'],
    ['ProductStatus', ProductStatus, 'products', 'status'],
    ['SupplierStatus', SupplierStatus, 'suppliers', 'status'],
    ['AdjustmentReasonStatus', AdjustmentReasonStatus, 'stock_adjustment_reasons', 'status'],
    ['PurchaseStatus', PurchaseStatus, 'purchases', 'status'],
    ['StockTransferStatus', StockTransferStatus, 'stock_transfers', 'status'],
    ['StockCountStatus', StockCountStatus, 'stock_counts', 'status'],
    // add-payroll-runs task 1.3 — the Part 5 run, line, item and result-line codes
    ['PayrollPeriodType', PayrollPeriodType, 'payroll_runs', 'period_type'],
    ['PayrollLineKind', PayrollLineKind, 'payroll_lines', 'kind'],
    ['PayrollLineSource', PayrollLineSource, 'payroll_lines', 'source'],
    [
      'PayrollAttendanceItemType',
      PayrollAttendanceItemType,
      'payroll_attendance_items',
      'item_type',
    ],
    ['CommissionResultLineKind', CommissionResultLineKind, 'commission_result_lines', 'kind'],
    // add-cash-outs-returns task 1.3
    ['CashOutAccountingType', CashOutAccountingType, 'cash_outs', 'accounting_type'],
    // add-finance-master-lists task 1.3 — the three master lists of Part 7
    ['CashOutAccountingType', CashOutAccountingType, 'cash_out_reasons', 'accounting_type'],
    ['CashOutReasonStatus', CashOutReasonStatus, 'cash_out_reasons', 'status'],
    ['FinanceCategoryStatus (expense)', FinanceCategoryStatus, 'expense_categories', 'status'],
    ['FinanceCategoryStatus (income)', FinanceCategoryStatus, 'income_categories', 'status'],
    // add-discount-codes task 1.3 — the discount-code master
    ['DiscountScope', DiscountScope, 'discount_codes', 'scope_type'],
    ['DiscountCodeStatus', DiscountCodeStatus, 'discount_codes', 'status'],
  ] as const)('%s = %s.%s', (_, set, table, column) => {
    expect(sorted(set)).toStrictEqual(checkList(table, column));
  });
});

// The two sets whose CHECK is not a plain `IN` list (task 1.3): the system codes sit inside the
// `system_code IS NULL OR (system_code IN (1, 2, 3) AND archived_at IS NULL)` of expense_categories, the
// receivable kinds inside `cash_out_reasons_type_fields_chk`.
describe('add-finance-master-lists · the Part 7 sets of a compound CHECK', () => {
  const part7 = files[files.length - 1] ?? '';
  const numbers = (list: string | undefined) =>
    (list ?? '').split(',').map((value) => Number(value.trim()));

  it('ExpenseCategorySystemCode = system_code 1 – 3 of expense_categories_system_chk', () => {
    const match =
      /expense_categories_system_chk\s+CHECK \(system_code IS NULL OR \(system_code IN \(([0-9, ]+)\)/.exec(
        part7,
      );
    expect(sorted(ExpenseCategorySystemCode)).toStrictEqual(numbers(match?.[1]));
    expect(ExpenseCategorySystemCode).toStrictEqual({
      SALARY: 1,
      PRODUCT_PURCHASE: 2,
      HOME_SERVICE_TRANSPORT: 3,
    });
  });

  it('ReceivableKind = receivable_kind IN (1, 2) of cash_out_reasons_type_fields_chk', () => {
    const match = /receivable_kind IS NOT NULL AND receivable_kind IN \(([0-9, ]+)\)/.exec(part7);
    expect(sorted(ReceivableKind)).toStrictEqual(numbers(match?.[1]));
  });
});

// add-stock-transfers task 1.3 — `ReceiverType` equals the two cases of `stock_transfers_receiver_chk` (D-DB-03).
// add-backup-restore task 1.4 — `BackupRunKind` equals `backup_runs_kind_chk` (kind IN (1, 2, 3, 4)).
describe('BackupRunKind = backup_runs.kind', () => {
  it('names exactly the values of backup_runs_kind_chk', () => {
    const check = /backup_runs_kind_chk\s+CHECK \(kind IN \(([^)]*)\)\)/;
    const text = files.map((sql) => check.exec(sql)?.[1]).find((found) => found !== undefined);
    if (text === undefined) throw new Error('no backup_runs_kind_chk');
    const used = text.split(',').map((value) => Number(value.trim()));
    expect(sorted(BackupRunKind)).toStrictEqual(used.sort());
    expect(BackupRunKind).toStrictEqual({ DAILY: 1, WEEKLY: 2, RESTORE_TEST: 3, RESTORE: 4 });
  });
});

describe('ReceiverType = stock_transfers.receiver_type', () => {
  it('names exactly the receiver_type values of the receiver CHECK', () => {
    const check = /stock_transfers_receiver_chk CHECK \(\s*([^;]*?)\s*\);/;
    const text = files.map((sql) => check.exec(sql)?.[1]).find((found) => found !== undefined);
    if (text === undefined) throw new Error('no stock_transfers_receiver_chk');
    const used = [...text.matchAll(/receiver_type = (\d+)/g)].map((match) => Number(match[1]));
    expect(sorted(ReceiverType)).toStrictEqual(used.sort());
    expect(ReceiverType).toStrictEqual({ EMPLOYEE: 1, BRANCH_STAFF: 2 });
  });
});

// add-stock-levels-usage task 1.4 — `MovementType` equals `stock_movements_type_chk` (movement_type BETWEEN 1
// AND 8, F-P6-05), and `StockState` holds the three states of P6-RULE-04 · research E6.
describe('MovementType = stock_movements.movement_type', () => {
  it('names exactly the values the CHECK BETWEEN allows, 1 – 8', () => {
    const between = /stock_movements_type_chk CHECK \(movement_type BETWEEN (\d+) AND (\d+)\)/;
    const match = files.map((sql) => between.exec(sql)).find((found) => found !== null);
    if (match?.[1] === undefined || match[2] === undefined)
      throw new Error('no movement_type CHECK');
    const allowed = Array.from(
      { length: Number(match[2]) - Number(match[1]) + 1 },
      (_, index) => Number(match[1]) + index,
    );
    expect(sorted(MovementType)).toStrictEqual(allowed);
    expect(allowed).toHaveLength(8);
  });

  it('names the eight types of DB Part 6 in order', () => {
    expect(MovementType).toStrictEqual({
      PURCHASE_IN: 1,
      TRANSFER_OUT: 2,
      TRANSFER_IN: 3,
      SALE_OUT: 4,
      SALE_RETURN_IN: 5,
      USAGE_OUT: 6,
      COUNT_ADJUST: 7,
      MANUAL_ADJUST: 8,
    });
  });

  it('StockState: negative, low, ok', () => {
    expect(Object.values(StockState)).toStrictEqual(['negative', 'low', 'ok']);
  });
});

describe('PriceSource (P2-RULE-03 / 05 — an API value, no column)', () => {
  it('names the four sources 1 – 4', () => {
    expect(PriceSource).toStrictEqual({
      BRANCH: 1,
      BARBER_OVERRIDE: 2,
      HOME: 3,
      HOME_FALLBACK_BRANCH: 4,
    });
  });
});

describe('DiscountInvalidReason (P4-RULE-07 — an API value, no column)', () => {
  it('names the six reasons of apply, in its fixed order', () => {
    expect(Object.values(DiscountInvalidReason)).toStrictEqual([
      'not_found',
      'inactive',
      'not_started',
      'expired',
      'not_valid_here',
      'exhausted',
    ]);
  });
});

// add-expenses-incomes task 1.3 — each set equals the CHECK of DB Part 7: `source BETWEEN 1 AND 6` and
// `paid_via IS NULL OR paid_via IN (1, 2, 3)` of `expenses`.
describe('expense constants = the CHECK lists of DB Part 7', () => {
  const part7 = readFileSync(join(source, 'part7-finance-closing-v1-constraints.sql'), 'utf8');

  it('ExpenseSource = expenses.source, 1 to 6', () => {
    const between =
      /ALTER TABLE expenses\s+ADD CONSTRAINT expenses_source_chk\s+CHECK \(source BETWEEN (\d+) AND (\d+)\)/.exec(
        part7,
      );
    const [low, high] = [Number(between?.[1]), Number(between?.[2])];
    expect(sorted(ExpenseSource)).toStrictEqual(
      Array.from({ length: high - low + 1 }, (_, index) => low + index),
    );
    expect(ExpenseSource).toStrictEqual({
      MANUAL: 1,
      CASH_OUT: 2,
      PAYROLL: 3,
      PURCHASE: 4,
      MUST_RETURN_AUTO: 5,
      CASH_RETURN_REVERSAL: 6,
    });
  });

  it('ExpensePaidVia = expenses.paid_via, 1 to 3', () => {
    const list =
      /CONSTRAINT expenses_paid_via_chk CHECK \(paid_via IS NULL OR paid_via IN \(([0-9, ]+)\)\)/.exec(
        part7,
      );
    expect(sorted(ExpensePaidVia)).toStrictEqual(list?.[1]?.split(',').map(Number));
  });

  it('ExpenseCorrectionPath holds the six strings of Part 7 §12', () => {
    expect(Object.values(ExpenseCorrectionPath)).toStrictEqual([
      'reopen',
      'delete_and_recreate',
      'cancel_cash_out',
      'payroll_reopen',
      'cash_return',
      'cancel_cash_return',
    ]);
  });
});

// add-payroll-runs task 1.3 — the two codes whose CHECK is not a plain IN list (system_code BETWEEN 1 AND 8,
// the allocation basis inside a longer CHECK), and the warning codes (an API value, no column).
describe('payroll constants of DB Part 5', () => {
  const part5 = readFileSync(
    join(source, 'part5-commission-payroll-attendance-v1-constraints.sql'),
    'utf8',
  );

  it('PayrollSystemCode = payroll_line_categories.system_code, 1 to 8, EARNING 1 – 2', () => {
    const between = /system_code IS NULL OR system_code BETWEEN (\d+) AND (\d+)/.exec(part5);
    expect(sorted(PayrollSystemCode)).toStrictEqual(
      Array.from(
        { length: Number(between?.[2]) - Number(between?.[1]) + 1 },
        (_, index) => Number(between?.[1]) + index,
      ),
    );
    expect(PayrollSystemCode.COMMISSION).toBe(2);
    expect(PayrollSystemCode.COMMISSION_REVERSAL).toBe(3);
  });

  it('AllocationBasis = payroll_entry_branch_allocations.basis, 1 to 4', () => {
    const list = /allocated_gross_amount >= 0 AND basis IN \(([0-9, ]+)\)/.exec(part5);
    expect(sorted(AllocationBasis)).toStrictEqual(list?.[1]?.split(',').map(Number));
  });

  it('PayrollWarningCode holds the thirteen codes of P5-RULE-06 #7', () => {
    expect(Object.values(PayrollWarningCode).sort()).toStrictEqual([
      'capped',
      'closings_open',
      'employees_left',
      'no_salary',
      'open_exceptions',
      'override_dropped',
      'override_stale',
      'pending_leaves',
      'period_gap',
      'period_not_ended',
      'reopened_not_recalculated',
      'resigned',
      'stale',
    ]);
  });
});

// add-cash-outs-returns task 1.3 — `ExpenseSource` equals `expenses_source_chk` (source 1 – 6); `CashOutState`
// is the closed list of the DTO's `state` (OpenAPI Part 7 `CashOut.state`), no column.
describe('add-cash-outs-returns constants', () => {
  it('ExpenseSource = expenses.source, 1 to 6', () => {
    const part7 = files[files.length - 1] ?? '';
    const between =
      /ALTER TABLE expenses\s+ADD CONSTRAINT expenses_source_chk\s+CHECK \(source BETWEEN (\d+) AND (\d+)\)/.exec(
        part7,
      );
    const [low, high] = [Number(between?.[1]), Number(between?.[2])];
    expect(sorted(ExpenseSource)).toStrictEqual(
      Array.from({ length: high - low + 1 }, (_, index) => low + index),
    );
    expect(ExpenseSource).toStrictEqual({
      MANUAL: 1,
      CASH_OUT: 2,
      PAYROLL: 3,
      PURCHASE: 4,
      MUST_RETURN_AUTO: 5,
      CASH_RETURN_REVERSAL: 6,
    });
  });

  it('CashOutState holds the five strings of the DTO', () => {
    expect(Object.values(CashOutState)).toStrictEqual([
      'done',
      'outstanding',
      'charged_to_expense',
      'returned',
      'cancelled',
    ]);
  });
});
