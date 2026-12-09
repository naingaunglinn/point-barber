// Status columns are smallint codes with named constants (D-DB-03 · API-DATA-04 · AD-IMPL-04):
// code never compares a status with a number literal, it uses these names. The values are the DBML
// notes of point-sdd/docs/db (parts 1–8) for the 19 tables of AD-CMP-05, and branches.status, which the
// branch screens filter by and show as a badge when INACTIVE (add-branch-management). Whichever of
// add-shared-ui-components and add-foundation-auth-access merges first creates this file; the other
// extends it — a constant is never declared twice.

/** part3 — D-BKG-18. */
export const BookingStatus = { CANCELLED: 0, BOOKED: 1, STARTED: 2, COMPLETED: 3 } as const;
export type BookingStatus = (typeof BookingStatus)[keyof typeof BookingStatus];
/** part4 — D-VIS-07 · D-VIS-09. */
export const VisitStatus = { INCOMPLETE: 0, STARTED: 1, COMPLETED: 2, FINISHED: 3 } as const;
export type VisitStatus = (typeof VisitStatus)[keyof typeof VisitStatus];
/** part4 — FINISHED is immutable (D-VIS-08). */
export const SaleStatus = { CANCELLED: 0, OPEN: 1, FINISHED: 2 } as const;
export type SaleStatus = (typeof SaleStatus)[keyof typeof SaleStatus];
/** part4. */
export const DiscountRequestStatus = {
  CANCELLED: 0,
  PENDING: 1,
  APPROVED: 2,
  REJECTED: 3,
} as const;
/** part2. */
export const LeaveStatus = { CANCELLED: 0, PENDING: 1, APPROVED: 2, REJECTED: 3 } as const;
export type LeaveStatus = (typeof LeaveStatus)[keyof typeof LeaveStatus];
/** part5 — D-PAYR-06. */
export const PayrollRunStatus = {
  CANCELLED: 0,
  DRAFT: 1,
  CALCULATED: 2,
  FINALIZED: 3,
  PUBLISHED: 4,
  PAID: 5,
} as const;
/** part5. */
export const AttendanceExceptionStatus = {
  VOID: 0,
  OPEN: 1,
  EXCUSED: 2,
  CONFIRMED: 3,
  LEAVE: 4,
} as const;
/** part5 — attendance_records.method; QR_GPS = the own phone, MANUAL = a manager (D-ATT-06). */
export const AttendanceMethod = { QR_GPS: 1, MANUAL: 2 } as const;
export type AttendanceMethod = (typeof AttendanceMethod)[keyof typeof AttendanceMethod];
/** part5 — attendance_records.clock_out_source; NULL = still clocked in (D-ATT-04). */
export const ClockOutSource = { SELF: 1, MANUAL: 2, AUTO_SHIFT_END: 3 } as const;
export type ClockOutSource = (typeof ClockOutSource)[keyof typeof ClockOutSource];
/** part5 — attendance_exceptions.exception_type (D-ATT-03). */
export const AttendanceExceptionType = {
  LATE: 1,
  EARLY_LEAVE: 2,
  ABSENT: 3,
  INCOMPLETE: 4,
} as const;
export type AttendanceExceptionType =
  (typeof AttendanceExceptionType)[keyof typeof AttendanceExceptionType];
/** part5 — attendance_records.manual_reason; MANUAL records only (D-ATT-06 preset). */
export const ManualReason = { PHONE_UNAVAILABLE: 1, OTHER: 9 } as const;
export type ManualReason = (typeof ManualReason)[keyof typeof ManualReason];
/** part6 — POSTED is immutable. */
export const PurchaseStatus = { CANCELLED: 0, DRAFT: 1, POSTED: 2 } as const;
/** part6. */
export const StockTransferStatus = { CANCELLED: 0, DRAFT: 1, SENT: 2, RECEIVED: 3 } as const;
/** part6 — POSTED is immutable. */
export const StockCountStatus = { CANCELLED: 0, IN_PROGRESS: 1, POSTED: 2 } as const;
/** part7 — D-FIN-06; a reopen sets OPEN again. */
export const DailyClosingStatus = { OPEN: 1, CLOSED: 2 } as const;
/** part7 — D-FIN-03. */
export const ExpenseStatus = { PENDING: 1, APPROVED: 2, REJECTED: 3 } as const;
/** part7. */
export const ManualIncomeStatus = { PENDING: 1, APPROVED: 2, REJECTED: 3 } as const;
/** part5. */
export const EmployeeReceivableStatus = { CANCELLED: 0, ACTIVE: 1, SETTLED: 2 } as const;
/** part1. */
export const UserStatus = { DISABLED: 0, ACTIVE: 1, INVITED: 2 } as const;
/** part1 — D-EMP-04. */
export const EmployeeStatus = { INACTIVE: 0, ACTIVE: 1, RESIGNED: 2, TERMINATED: 3 } as const;
/** part8 — D-DAT-01. */
export const ImportJobStatus = {
  CANCELLED: 0,
  UPLOADED: 1,
  VALIDATED: 2,
  CONFIRMED: 3,
  FAILED: 4,
} as const;
/** part8. */
export const ImportJobRowStatus = {
  PENDING: 1,
  VALID: 2,
  ERROR: 3,
  IMPORTED: 4,
  SKIPPED: 5,
} as const;
/** part8. */
export const BackupRunStatus = { RUNNING: 1, SUCCESS: 2, FAILED: 3 } as const;
/** part8 — `backup_runs.kind` (`backup_runs_kind_chk`; add-backup-restore D-DB-03). */
export const BackupRunKind = { DAILY: 1, WEEKLY: 2, RESTORE_TEST: 3, RESTORE: 4 } as const;
/**
 * part1 — branches.status. The status chips of the branch list and the INACTIVE badge of the list and
 * the detail (add-branch-management design D9 · AD-CMP-05 master data: ACTIVE shows no badge), so it has
 * its table in STATUS_BY_TABLE.
 */
export const BranchStatus = { INACTIVE: 0, ACTIVE: 1 } as const;
export type BranchStatus = (typeof BranchStatus)[keyof typeof BranchStatus];

/**
 * part2 — leave_types.status (add-leave-types design D4 / D9): INACTIVE takes the type off the leave
 * request form, ACTIVE brings it back (P2.LVT.01 / 03). The list's status chips and badge, so it has its
 * table in STATUS_BY_TABLE (AD-CMP-05 master data: ACTIVE shows no badge, as for branches).
 */
export const LeaveTypeStatus = { INACTIVE: 0, ACTIVE: 1 } as const;
export type LeaveTypeStatus = (typeof LeaveTypeStatus)[keyof typeof LeaveTypeStatus];

// add-leave-requests — DB Part 2 v1.3 `leaves.day_portion` (task 1.3 · design D8 · D-DB-03 · D-LV-05); the
// CHECK-equality test is in status.test.ts (leaves_portion_chk). A half day (MORNING, AFTERNOON) is only
// for a single date (`leaves_half_day_single_chk`); the split time is the setting `leave.half_day_cutoff_time`.
/** part2 — leaves.day_portion: a whole day, the morning up to the cut-off, or the afternoon from it. */
export const DayPortion = { FULL: 1, MORNING: 2, AFTERNOON: 3 } as const;
export type DayPortion = (typeof DayPortion)[keyof typeof DayPortion];

/**
 * part2 — services.status (add-service-catalogue design D11): the service list's status chips and
 * INACTIVE badge, so it has its table in STATUS_BY_TABLE (AD-CMP-05 master data: ACTIVE shows no badge).
 */
export const ServiceStatus = { INACTIVE: 0, ACTIVE: 1 } as const;
export type ServiceStatus = (typeof ServiceStatus)[keyof typeof ServiceStatus];

/**
 * part3 — booking_cancel_reasons.status; INACTIVE = no longer offered, past bookings keep it. The INACTIVE
 * badge of Settings › Cancel reasons (add-booking-cancel-reasons design D9 · AD-CMP-05 master data: ACTIVE
 * shows no badge), so it has its table in STATUS_BY_TABLE.
 */
export const CancelReasonStatus = { INACTIVE: 0, ACTIVE: 1 } as const;
export type CancelReasonStatus = (typeof CancelReasonStatus)[keyof typeof CancelReasonStatus];

/**
 * part3 — customers.status. The status chips of the customer list and its INACTIVE badge (add-customer-
 * management design D11 · AD-CMP-05 master data: ACTIVE shows no badge, as for branches), so it has its
 * table in STATUS_BY_TABLE. An archived customer keeps its status; its badge is a derived state.
 */
export const CustomerStatus = { INACTIVE: 0, ACTIVE: 1 } as const;
export type CustomerStatus = (typeof CustomerStatus)[keyof typeof CustomerStatus];

/**
 * part6 — products.status. The product list's status chips and INACTIVE badge (add-product-catalogue design
 * D11 · AD-CMP-05 master data: ACTIVE shows no badge), so it has its table in STATUS_BY_TABLE.
 */
export const ProductStatus = { INACTIVE: 0, ACTIVE: 1 } as const;
export type ProductStatus = (typeof ProductStatus)[keyof typeof ProductStatus];

/** part6 — suppliers.status; the supplier list's chips and badge, as `ProductStatus` (design D11). */
export const SupplierStatus = { INACTIVE: 0, ACTIVE: 1 } as const;
export type SupplierStatus = (typeof SupplierStatus)[keyof typeof SupplierStatus];

/** part5 — commission_plans.status; INACTIVE keeps working for existing assignments (D-COM-01). */
export const CommissionPlanStatus = { INACTIVE: 0, ACTIVE: 1 } as const;
export type CommissionPlanStatus = (typeof CommissionPlanStatus)[keyof typeof CommissionPlanStatus];

/** part6 — stock_adjustment_reasons.status; INACTIVE = disabled, never deleted (D-STK-05). */
export const AdjustmentReasonStatus = { INACTIVE: 0, ACTIVE: 1 } as const;
export type AdjustmentReasonStatus =
  (typeof AdjustmentReasonStatus)[keyof typeof AdjustmentReasonStatus];

/** part1 — roles.status. */
export const RoleStatus = { INACTIVE: 0, ACTIVE: 1 } as const;
export type RoleStatus = (typeof RoleStatus)[keyof typeof RoleStatus];

/** The constants by table name — the key the status map and the language keys use. */
export const STATUS_BY_TABLE = {
  bookings: BookingStatus,
  visits: VisitStatus,
  sales: SaleStatus,
  discount_requests: DiscountRequestStatus,
  leaves: LeaveStatus,
  payroll_runs: PayrollRunStatus,
  attendance_exceptions: AttendanceExceptionStatus,
  purchases: PurchaseStatus,
  stock_transfers: StockTransferStatus,
  stock_counts: StockCountStatus,
  daily_closings: DailyClosingStatus,
  expenses: ExpenseStatus,
  manual_incomes: ManualIncomeStatus,
  employee_receivables: EmployeeReceivableStatus,
  users: UserStatus,
  employees: EmployeeStatus,
  import_jobs: ImportJobStatus,
  import_job_rows: ImportJobRowStatus,
  backup_runs: BackupRunStatus,
  // add-branch-management — the branch screens' badge and status chips (design D9).
  branches: BranchStatus,
  // add-leave-types — the leave-type list's status chips and badge (design D9).
  leave_types: LeaveTypeStatus,
  // add-service-catalogue — the service list's status chips and INACTIVE badge (design D11).
  services: ServiceStatus,
  // add-booking-cancel-reasons — the INACTIVE badge of the cancel-reason list (design D9).
  booking_cancel_reasons: CancelReasonStatus,
  // add-customer-management — the customer list's status chips and badge (design D11).
  customers: CustomerStatus,
  // add-product-catalogue — the product and supplier lists' status chips and INACTIVE badge (design D11).
  products: ProductStatus,
  suppliers: SupplierStatus,
  // add-commission-plans — the plan list's status chips and INACTIVE badge (design D9).
  commission_plans: CommissionPlanStatus,
  // add-product-catalogue — the stock adjustment reasons' INACTIVE (disabled) badge (design D11 · D-STK-05).
  stock_adjustment_reasons: AdjustmentReasonStatus,
  // add-role-permission-matrix — the role list's INACTIVE (archived) badge (design D9 · AD-CMP-05).
  roles: RoleStatus,
} as const;

export type StatusTable = keyof typeof STATUS_BY_TABLE;
/** A status code of one table: `StatusCode<'sales'>` = 0 | 1 | 2. */
export type StatusCode<T extends StatusTable> =
  (typeof STATUS_BY_TABLE)[T][keyof (typeof STATUS_BY_TABLE)[T]];

// add-foundation-auth-access — DB Part 1 v3.4, Part 1b v1, Part 8 v1.1 (task 1.2). Not in
// STATUS_BY_TABLE: no status label shows them (AD-CMP-05) — branches.status, above, now has one. Each set equals the CHECK list of its
// column in db/source (status.test.ts).

/** part1 — companies.status (add-company-profile — `Company.status`, P1.CO.01). */
export const CompanyStatus = { INACTIVE: 0, ACTIVE: 1 } as const;
export type CompanyStatus = (typeof CompanyStatus)[keyof typeof CompanyStatus];

/** part1 — employee_roles.scope_type; COMPANY reaches every branch, also later ones. */
export const ScopeType = { COMPANY: 1, BRANCHES: 2 } as const;
export type ScopeType = (typeof ScopeType)[keyof typeof ScopeType];

/** part1b — user_sessions.login_method. */
export const LoginMethod = { GOOGLE: 1, EMAIL_OTP: 2 } as const;
export type LoginMethod = (typeof LoginMethod)[keyof typeof LoginMethod];

/** part1b — user_sessions.revoke_reason; also the `reason` of a session_revoked problem. */
export const RevokeReason = {
  LOGOUT: 1,
  DEVICE_REMOVED: 2,
  ADMIN_REVOKE_ALL: 3,
  ACCOUNT_INACTIVE: 4,
} as const;
export type RevokeReason = (typeof RevokeReason)[keyof typeof RevokeReason];

/** part8 — audit_events.source. */
export const AuditSource = { APP: 1, DB_TRIGGER: 2, SYSTEM_JOB: 3 } as const;
export type AuditSource = (typeof AuditSource)[keyof typeof AuditSource];

/** part1 — users.ui_language; NULL = the system default (D-PLT-03). */
export const UiLanguage = { MY: 1, EN: 2 } as const;
export type UiLanguage = (typeof UiLanguage)[keyof typeof UiLanguage];

/** part4 — visits.location_type (D-SVC-06); also the `location_type` of a price quote. */
export const LocationType = { BRANCH: 1, HOME: 2 } as const;
export type LocationType = (typeof LocationType)[keyof typeof LocationType];

/** part3 — bookings.channel (D-DB-03 · add-staff-booking design D3): a staff booking is STAFF, the website's ONLINE. */
export const BookingChannel = { ONLINE: 1, STAFF: 2 } as const;
export type BookingChannel = (typeof BookingChannel)[keyof typeof BookingChannel];

/** part3 — bookings.cancelled_by_actor (D-DB-03): who cancelled; SYSTEM = the no-show timer. */
export const BookingCancelActor = { CUSTOMER: 1, STAFF: 2, SYSTEM: 3 } as const;
export type BookingCancelActor = (typeof BookingCancelActor)[keyof typeof BookingCancelActor];

/** part4 — sale_items.line_type; TRANSPORT_FEE = the home-service fee line (D-SVC-06). */
export const SaleItemLineType = { SERVICE: 1, PRODUCT: 2, TRANSPORT_FEE: 3 } as const;
export type SaleItemLineType = (typeof SaleItemLineType)[keyof typeof SaleItemLineType];

/** part4 — payment_methods.kind (D-PAY-01). */
export const PaymentMethodKind = { CASH: 1, MOBILE_WALLET: 2, BANK_TRANSFER: 3, CARD: 4 } as const;
export type PaymentMethodKind = (typeof PaymentMethodKind)[keyof typeof PaymentMethodKind];

/** part4 — payment_methods.status. */
export const PaymentMethodStatus = { INACTIVE: 0, ACTIVE: 1 } as const;
export type PaymentMethodStatus = (typeof PaymentMethodStatus)[keyof typeof PaymentMethodStatus];

/** part4 — refunds.kind; OVERPAYMENT_RETURN = the change of a non-cash over-transfer (D-PAY-05). */
export const RefundKind = { SALE_REFUND: 1, OVERPAYMENT_RETURN: 2 } as const;
export type RefundKind = (typeof RefundKind)[keyof typeof RefundKind];

/** part4 — receipt_counters.kind: the sale series and the RF series (D-PAY-06). */
export const ReceiptCounterKind = { SALE: 1, REFUND: 2 } as const;
export type ReceiptCounterKind = (typeof ReceiptCounterKind)[keyof typeof ReceiptCounterKind];

/**
 * Part 2 P2-RULE-03 / 05 — the `price_source` of a quote item (no column: an API value). HOME_FALLBACK_BRANCH
 * = a HOME quote that used the branch-level BRANCH row because no HOME row exists.
 */
export const PriceSource = {
  BRANCH: 1,
  BARBER_OVERRIDE: 2,
  HOME: 3,
  HOME_FALLBACK_BRANCH: 4,
} as const;
export type PriceSource = (typeof PriceSource)[keyof typeof PriceSource];

// add-walkin-visit-checkout — the enums of the Part 2 / 3 / 4 response DTOs (task 2.2 – 2.4). Each set
// equals the CHECK list of its column in db/source (status.test.ts).

/** part4 — visits.proxy_reason; NULL = recorded by the performer (D-VIS-04 / 12). */
export const ProxyReason = { PHONE_UNAVAILABLE: 1, OTHER: 2 } as const;
export type ProxyReason = (typeof ProxyReason)[keyof typeof ProxyReason];

/** part4 — visits.late_entry_reason; NULL = not a late entry (D-VIS-13). */
export const LateEntryReason = {
  INTERNET_OUTAGE: 1,
  POWER_OUTAGE: 2,
  PHONE_BROKEN: 3,
  FORGOT: 4,
  OTHER: 9,
} as const;
export type LateEntryReason = (typeof LateEntryReason)[keyof typeof LateEntryReason];

/** part4 — discount_codes.discount_type and discount_requests.discount_type. */
export const DiscountType = { PERCENT: 1, AMOUNT: 2 } as const;
export type DiscountType = (typeof DiscountType)[keyof typeof DiscountType];

/** part4 — sale_adjustments.adjustment_type; OTHER = a note only (F-P4-07). */
export const SaleAdjustmentType = {
  PAYMENT_METHOD: 1,
  PERFORMER: 2,
  COLLECTED_BY: 3,
  OTHER: 9,
} as const;
export type SaleAdjustmentType = (typeof SaleAdjustmentType)[keyof typeof SaleAdjustmentType];

/** part5 — employee_receivables.kind; separate balances (D-PAYR-04 · F-P5-06). */
export const ReceivableKind = { SALARY_ADVANCE: 1, STAFF_LOAN: 2 } as const;
export type ReceivableKind = (typeof ReceivableKind)[keyof typeof ReceivableKind];

/** part2 — services.pricing_mode (D-SVC-05). */
export const ServicePricingMode = { SIMPLE: 1, OPTIONS: 2 } as const;
export type ServicePricingMode = (typeof ServicePricingMode)[keyof typeof ServicePricingMode];

/** part2 — service_categories.status. */
export const ServiceCategoryStatus = { INACTIVE: 0, ACTIVE: 1 } as const;
export type ServiceCategoryStatus =
  (typeof ServiceCategoryStatus)[keyof typeof ServiceCategoryStatus];

/** part8 — attachments.kind; a receipt PDF / PNG is a DOCUMENT (add-walkin-visit-checkout design D10). */
export const AttachmentKind = { DOCUMENT: 1, IMAGE: 2, IMPORT_FILE: 3 } as const;
export type AttachmentKind = (typeof AttachmentKind)[keyof typeof AttachmentKind];

// add-booking-cancel-reasons — DB Part 3 v3 `booking_cancel_reasons` (task 1.3 · design D3 · D-DB-03).
// `CancelReasonStatus` is above, in STATUS_BY_TABLE; each set equals the CHECK list of its column in
// db/source (status.test.ts).

/**
 * part3 — booking_cancel_reasons.system_code; NULL = a reason the admin made. NO_SHOW = the locked row
 * the no-show timer cancels with (D-BKG-17): its names may change, never its status or note flag.
 */
export const CancelReasonSystemCode = { NO_SHOW: 1 } as const;
export type CancelReasonSystemCode =
  (typeof CancelReasonSystemCode)[keyof typeof CancelReasonSystemCode];

// add-stock-transfers — DB Part 6 v1.2 `stock_transfers.receiver_type` (task 1.3 · design D9 · D-DB-03); the
// CHECK-equality test is in status.test.ts (stock_transfers_receiver_chk).

/** part6 — stock_transfers.receiver_type: one named employee, or every active staff member of the receiving branch. */
export const ReceiverType = { EMPLOYEE: 1, BRANCH_STAFF: 2 } as const;
export type ReceiverType = (typeof ReceiverType)[keyof typeof ReceiverType];

// add-product-catalogue — DB Part 6 v1.2 (task 1.4 · design D3 · D-DB-03). `ProductStatus` and
// `SupplierStatus` are above, in STATUS_BY_TABLE (the web screens' chips); the category and reason sets are
// not (the category badge is the `master` state, the reasons screen comes later); each set equals the CHECK
// list of its column in db/source (status.test.ts). The purchase, transfer and count constants (`PurchaseStatus`, `StockTransferStatus`,
// `StockCountStatus`) are already above.

/** part6 — product_categories.status; INACTIVE = not offered for a new product, existing products stay. */
export const ProductCategoryStatus = { INACTIVE: 0, ACTIVE: 1 } as const;
export type ProductCategoryStatus =
  (typeof ProductCategoryStatus)[keyof typeof ProductCategoryStatus];

// add-discount-codes — DB Part 4 `discount_codes` (task 1.3 · D-DB-03 · P4-RULE-07). Not in
// STATUS_BY_TABLE: the Discount codes screen's status labels and badge are not given by the brief, so
// they are not added here. Each set equals the CHECK list of its column in db/source (status.test.ts).

/** part4 — discount_codes.scope_type: every branch, also later ones, or the listed set. */
export const DiscountScope = { ALL_BRANCHES: 1, BRANCHES: 2 } as const;
export type DiscountScope = (typeof DiscountScope)[keyof typeof DiscountScope];

/** part4 — discount_codes.status; archiving is `archived_at`, not a status. */
export const DiscountCodeStatus = { INACTIVE: 0, ACTIVE: 1 } as const;
export type DiscountCodeStatus = (typeof DiscountCodeStatus)[keyof typeof DiscountCodeStatus];

/**
 * The `reason` of a 422 `discount_code_invalid`, in the order apply checks (API Part 4 · P4-RULE-07).
 * An API value, no column: each has the language key `pos.discount.reason.<reason>`.
 */
export const DiscountInvalidReason = {
  NOT_FOUND: 'not_found',
  INACTIVE: 'inactive',
  NOT_STARTED: 'not_started',
  EXPIRED: 'expired',
  NOT_VALID_HERE: 'not_valid_here',
  EXHAUSTED: 'exhausted',
} as const;
export type DiscountInvalidReason =
  (typeof DiscountInvalidReason)[keyof typeof DiscountInvalidReason];

// add-finance-master-lists — DB Part 7 v1.2 (task 1.3 · design D3 · D-DB-03). Each set equals the CHECK
// list of its column in db/source (status.test.ts). ExpenseStatus and ManualIncomeStatus are above.

/** part7 — cash_out_reasons.accounting_type and cash_outs.accounting_type (D-FIN-08): what a cash out with this reason becomes. */
export const CashOutAccountingType = {
  EXPENSE: 1,
  EMPLOYEE_BALANCE: 2,
  CASH_MOVEMENT: 3,
  MUST_RETURN: 4,
} as const;
export type CashOutAccountingType =
  (typeof CashOutAccountingType)[keyof typeof CashOutAccountingType];

/** part7 — cash_out_reasons.status; INACTIVE = not offered for a new cash out. */
export const CashOutReasonStatus = { INACTIVE: 0, ACTIVE: 1 } as const;
export type CashOutReasonStatus = (typeof CashOutReasonStatus)[keyof typeof CashOutReasonStatus];

/** part7 — expense_categories.status and income_categories.status. */
export const FinanceCategoryStatus = { INACTIVE: 0, ACTIVE: 1 } as const;
export type FinanceCategoryStatus =
  (typeof FinanceCategoryStatus)[keyof typeof FinanceCategoryStatus];

/** part7 — expense_categories.system_code (D-DB-03); NULL = a category the admin made. */
export const ExpenseCategorySystemCode = {
  SALARY: 1,
  PRODUCT_PURCHASE: 2,
  HOME_SERVICE_TRANSPORT: 3,
} as const;
export type ExpenseCategorySystemCode =
  (typeof ExpenseCategorySystemCode)[keyof typeof ExpenseCategorySystemCode];

/** part7 — cash_out_reasons.system_code (owner CM6): the system transport reason ④. */
export const CashOutReasonSystemCode = { HOME_SERVICE_TRANSPORT: 1 } as const;
export type CashOutReasonSystemCode =
  (typeof CashOutReasonSystemCode)[keyof typeof CashOutReasonSystemCode];

// add-expenses-incomes — DB Part 7 v1.2 (task 1.3 · design D3 · D-DB-03 · OpenAPI `ExpenseCreate`). Each set
// equals the CHECK of its column in db/source (status.test.ts). `ExpenseStatus` and `ManualIncomeStatus`
// are above. Created by whichever of this change and add-cash-outs-returns merges first (same values).

/** part7 — expenses.source (`expenses_source_chk`: 1 – 6); 1 is the only hand-entered one. */
export const ExpenseSource = {
  MANUAL: 1,
  CASH_OUT: 2,
  PAYROLL: 3,
  PURCHASE: 4,
  MUST_RETURN_AUTO: 5,
  CASH_RETURN_REVERSAL: 6,
} as const;
export type ExpenseSource = (typeof ExpenseSource)[keyof typeof ExpenseSource];

/** part7 — expenses.paid_via (`expenses_paid_via_chk`: NULL or 1 – 3); NULL for the automatic sources. */
export const ExpensePaidVia = { BANK: 1, OWNER_PERSONAL: 2, OTHER: 3 } as const;
export type ExpensePaidVia = (typeof ExpensePaidVia)[keyof typeof ExpensePaidVia];

/** part7 §12 — `context.correction_path` of a 423 `locked` (and of `day_closed`: `reopen`). An API value, no column. */
export const ExpenseCorrectionPath = {
  REOPEN: 'reopen',
  DELETE_AND_RECREATE: 'delete_and_recreate',
  CANCEL_CASH_OUT: 'cancel_cash_out',
  PAYROLL_REOPEN: 'payroll_reopen',
  CASH_RETURN: 'cash_return',
  CANCEL_CASH_RETURN: 'cancel_cash_return',
} as const;
export type ExpenseCorrectionPath =
  (typeof ExpenseCorrectionPath)[keyof typeof ExpenseCorrectionPath];

// add-stock-levels-usage — DB Part 6 v1.2 (task 1.4 · design D3 · D-DB-03).

/**
 * part6 — stock_movements.movement_type (F-P6-05): the CHECK `stock_movements_type_chk` allows 1 – 8, and
 * the sign and the one reference of each type are fixed by `stock_movements_type_refs_chk` (status.test.ts).
 */
export const MovementType = {
  PURCHASE_IN: 1,
  TRANSFER_OUT: 2,
  TRANSFER_IN: 3,
  SALE_OUT: 4,
  SALE_RETURN_IN: 5,
  USAGE_OUT: 6,
  COUNT_ADJUST: 7,
  MANUAL_ADJUST: 8,
} as const;
export type MovementType = (typeof MovementType)[keyof typeof MovementType];

/**
 * The `state` of a branch's stock of a product (P6-RULE-04 · research E6): negative below 0, low at or below
 * the effective threshold, ok otherwise. An API value, no column.
 */
export const StockState = { NEGATIVE: 'negative', LOW: 'low', OK: 'ok' } as const;
export type StockState = (typeof StockState)[keyof typeof StockState];

// add-payroll-runs — DB Part 5 v1.2 (task 1.3 · design D9 · D-DB-03). Not in STATUS_BY_TABLE (the run
// status badge already is); each set equals the CHECK list of its column in db/source (status.test.ts).

/** part5 — payroll_runs.period_type (D-PAYR-01). */
export const PayrollPeriodType = { MONTHLY: 1, WEEKLY: 2, BIWEEKLY: 3, CUSTOM: 4 } as const;
export type PayrollPeriodType = (typeof PayrollPeriodType)[keyof typeof PayrollPeriodType];

/** part5 — payroll_lines.kind and payroll_line_categories.kind; = the category's kind. */
export const PayrollLineKind = { EARNING: 1, DEDUCTION: 2 } as const;
export type PayrollLineKind = (typeof PayrollLineKind)[keyof typeof PayrollLineKind];

/** part5 — payroll_lines.source; a MANUAL line is added by the admin (D-PAYR-03). */
export const PayrollLineSource = { AUTO: 1, MANUAL: 2 } as const;
export type PayrollLineSource = (typeof PayrollLineSource)[keyof typeof PayrollLineSource];

/** part5 — payroll_attendance_items.item_type; LATE_TO_ABSENT = N counted lates make one day (D-PAYR-05). */
export const PayrollAttendanceItemType = {
  LATE: 1,
  EARLY_LEAVE: 2,
  ABSENT: 3,
  UNPAID_LEAVE: 4,
  LATE_TO_ABSENT: 5,
} as const;
export type PayrollAttendanceItemType =
  (typeof PayrollAttendanceItemType)[keyof typeof PayrollAttendanceItemType];

/** part5 — payroll_line_categories.system_code (1 – 2 EARNING, 3 – 8 DEDUCTION); NULL = admin-made. */
export const PayrollSystemCode = {
  BASIC: 1,
  COMMISSION: 2,
  COMMISSION_REVERSAL: 3,
  LATE: 4,
  ABSENT: 5,
  UNPAID_LEAVE: 6,
  ADVANCE_REPAYMENT: 7,
  LOAN_REPAYMENT: 8,
} as const;
export type PayrollSystemCode = (typeof PayrollSystemCode)[keyof typeof PayrollSystemCode];

/** part5 — commission_result_lines.kind; REVERSAL = a refund after finalize (D-COM-04). */
export const CommissionResultLineKind = { EARN: 1, REVERSAL: 2 } as const;
export type CommissionResultLineKind =
  (typeof CommissionResultLineKind)[keyof typeof CommissionResultLineKind];

/** part5 — payroll_entry_branch_allocations.basis; PRIMARY_BRANCH = the fallback when no hours exist. */
export const AllocationBasis = {
  ATTENDANCE_HOURS: 1,
  SCHEDULED_HOURS: 2,
  MANUAL_PERCENT: 3,
  PRIMARY_BRANCH: 4,
} as const;
export type AllocationBasis = (typeof AllocationBasis)[keyof typeof AllocationBasis];

/**
 * The `code` of a run or entry warning (P5-RULE-06 #7 · P5.RUN.03): an API value, no column. The run
 * carries any of them; an entry only `open_exceptions`, `capped`, `no_salary`, `override_stale`, `resigned`.
 */
export const PayrollWarningCode = {
  CAPPED: 'capped',
  CLOSINGS_OPEN: 'closings_open',
  EMPLOYEES_LEFT: 'employees_left',
  NO_SALARY: 'no_salary',
  OPEN_EXCEPTIONS: 'open_exceptions',
  OVERRIDE_DROPPED: 'override_dropped',
  OVERRIDE_STALE: 'override_stale',
  PENDING_LEAVES: 'pending_leaves',
  PERIOD_GAP: 'period_gap',
  PERIOD_NOT_ENDED: 'period_not_ended',
  REOPENED_NOT_RECALCULATED: 'reopened_not_recalculated',
  RESIGNED: 'resigned',
  STALE: 'stale',
} as const;
export type PayrollWarningCode = (typeof PayrollWarningCode)[keyof typeof PayrollWarningCode];
// add-cash-outs-returns — DB Part 7 v1.2 (task 1.3 · design D3 · D-DB-03). `ExpenseSource` is above
// (add-expenses-incomes, #125).

/**
 * The computed `state` of a cash out (P7.CSO.01 · design D3): an API value, no column. `done` is types
 * 1 – 3; the others are type 4 (D-FIN-09) or any cancelled row.
 */
export const CashOutState = {
  DONE: 'done',
  OUTSTANDING: 'outstanding',
  CHARGED_TO_EXPENSE: 'charged_to_expense',
  RETURNED: 'returned',
  CANCELLED: 'cancelled',
} as const;
export type CashOutState = (typeof CashOutState)[keyof typeof CashOutState];
