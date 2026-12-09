// Database errors the one error mapper turns into a problem (CG-DB-12 · add-foundation-auth-access
// design D14). Read by shape, so the HTTP layer needs no Prisma import.

interface PrismaLikeError {
  readonly code?: unknown;
  readonly meta?: unknown;
  readonly message?: unknown;
}

/**
 * A unique violation on a `client_request_id` index: another request with the same Idempotency-Key
 * created its row after this one's find() — the last line behind the advisory lock. The
 * transaction is aborted; the client's retry replays.
 */
export function isClientRequestIdConflict(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { code, meta, message } = error as PrismaLikeError;
  // P2002 = unique constraint failed; P2010 = a raw query failed (here with SQLSTATE 23505).
  if (code !== 'P2002' && code !== 'P2010') return false;
  const text = `${JSON.stringify(meta ?? {})} ${typeof message === 'string' ? message : ''}`;
  return (code === 'P2002' || text.includes('23505')) && text.includes('client_request_id');
}

interface DriverAdapterCause {
  readonly originalCode?: unknown;
  readonly constraint?: { readonly index?: unknown };
}

/**
 * The index a unique violation (SQLSTATE 23505) hit, read from the driver adapter's cause — the same
 * for a model call (P2002) and a raw query (P2010); null for any other error.
 */
export function uniqueViolationIndex(error: unknown): string | null {
  if (typeof error !== 'object' || error === null) return null;
  const { code, meta } = error as PrismaLikeError;
  if (code !== 'P2002' && code !== 'P2010') return null;
  const cause = (meta as { driverAdapterError?: { cause?: DriverAdapterCause } } | undefined)
    ?.driverAdapterError?.cause;
  if (cause?.originalCode !== '23505') return null;
  const index = cause.constraint?.index;
  return typeof index === 'string' ? index : null;
}

/**
 * A second non-voided payment with the reference of the same method hit payments_reference_unique
 * (D-PAY-02 · P4-RULE-09 · add-walkin-visit-checkout design D9) — the final guard behind the
 * reference lock, so two simultaneous payments can never both be stored.
 */
export function isPaymentReferenceConflict(error: unknown): boolean {
  return uniqueViolationIndex(error) === 'payments_reference_unique';
}

/**
 * A second branch with a code the company already has hit branches_company_id_code_idx (P1.BR.02 ·
 * Part 1 §11b · add-branch-management design D3): answered 409 already_exists.
 */
export function isBranchCodeTaken(error: unknown): boolean {
  return uniqueViolationIndex(error) === 'branches_company_id_code_idx';
}

/**
 * A second employee with a code the company already has hit employees_company_id_employee_code_idx
 * (P1.EMP.04 · add-employee-management design D3): the final word behind an update of the code.
 */
export function isEmployeeCodeTaken(error: unknown): boolean {
  return uniqueViolationIndex(error) === 'employees_company_id_employee_code_idx';
}

/**
 * A second user with an e-mail address `users` already has — in any status, the address is stored in lower
 * case — hit `users_email_key` (P1-RULE-01 · add-employee-management design D3): 409 already_exists with
 * `context.field = "email"`; the unique constraint is the final word in a race.
 */
export function isUserEmailTaken(error: unknown): boolean {
  return uniqueViolationIndex(error) === 'users_email_key';
}

/**
 * A second non-archived category or service with a Myanmar name the company already has hit
 * `service_categories_name_active` / `services_name_active` (P2.CAT.02 · P2.SVC.02 · add-service-catalogue
 * design D8): answered 409 already_exists — the index is the final word in a race (API-IDEM-05).
 */
export function isCatalogueNameTaken(error: unknown): boolean {
  const index = uniqueViolationIndex(error);
  return index === 'service_categories_name_active' || index === 'services_name_active';
}

/**
 * A second non-archived leave type with a Myanmar name the company already has hit
 * leave_types_name_active (P2.LVT.02 / 03 · Part 2 §13b · add-leave-types design D5): 409 already_exists.
 */
export function isLeaveTypeNameTaken(error: unknown): boolean {
  return uniqueViolationIndex(error) === 'leave_types_name_active';
}

/**
 * A second non-archived role with a Myanmar name the company already has hit roles_company_name_mm_active
 * (P1.RL.02 / 04 · add-role-permission-matrix design D5): the final word behind two creates at once, answered
 * 409 already_exists with `context.field = "name_mm"` (RM5).
 */
export function isRoleNameTaken(error: unknown): boolean {
  return uniqueViolationIndex(error) === 'roles_company_name_mm_active';
}

/**
 * A second non-archived cancel reason with a Myanmar name the company already has hit
 * booking_cancel_reasons_name_active (P3.CRS.02 / 03 · add-booking-cancel-reasons design D6): the final
 * word behind the service's pre-check, answered 409 already_exists.
 */
export function isCancelReasonNameTaken(error: unknown): boolean {
  return uniqueViolationIndex(error) === 'booking_cancel_reasons_name_active';
}

/**
 * A second non-archived payroll line category with a Myanmar name the company already has hit
 * payroll_line_categories_name_active (P5.CAT.02 / 03 / 05 · add-salaries-pay-tab design D8 · SA5): the
 * final word behind the service's pre-check, answered 409 already_exists.
 */
export function isPayrollCategoryNameTaken(error: unknown): boolean {
  return uniqueViolationIndex(error) === 'payroll_line_categories_name_active';
}

/** The five unique indexes of the Part 6 masters (DB Part 6 v1.2): a name, a SKU or a reason name taken. */
const INVENTORY_NAME_INDEXES: ReadonlySet<string> = new Set([
  'product_categories_name_active',
  'products_name_active',
  'products_sku_active',
  'suppliers_name_active',
  'stock_adjustment_reasons_name',
]);

/**
 * A second non-archived product category, product, SKU or supplier with a name the company already has,
 * or a second reason with a Myanmar name (add-product-catalogue design D8 · API-IDEM-05): the final
 * word behind the service's pre-check, answered 409 already_exists.
 */
export function isInventoryNameTaken(error: unknown): boolean {
  const index = uniqueViolationIndex(error);
  return index !== null && INVENTORY_NAME_INDEXES.has(index);
}

/**
 * A second non-archived option group of the service, or value of the group, with a Myanmar name already
 * held hit `option_groups_name_active` / `option_values_name_active` (P2.OPT.02 · add-option-services
 * design D4 step 2): the final word behind the pre-check, answered 409 already_exists.
 */
export function isOptionNameTaken(error: unknown): boolean {
  const index = uniqueViolationIndex(error);
  return index === 'option_groups_name_active' || index === 'option_values_name_active';
}

/**
 * A customer whose phone another request took first hit the unique index on
 * `customers (company_id, phone_normalized)` (P3.CUS.05 · add-customer-management design D5): the
 * transaction is aborted, so the service reads the holder in a new one and answers 409 already_exists.
 */
export function isCustomerPhoneTaken(error: unknown): boolean {
  return uniqueViolationIndex(error) === 'customers_company_id_phone_normalized_idx';
}

/**
 * A second payment method with a code the company already has, or a second non-archived one with its
 * Myanmar name, hit payment_methods_company_id_code_idx / payment_methods_name_active (P4.PMT.02 / 03 ·
 * add-payment-methods-admin design D3): the final word behind the service's pre-checks, 409 already_exists.
 */
export function isPaymentMethodTaken(error: unknown): boolean {
  const index = uniqueViolationIndex(error);
  return index === 'payment_methods_company_id_code_idx' || index === 'payment_methods_name_active';
}

/** The SQLSTATE of a failed query (`55P03` lock_not_available, `23505` …), from the driver adapter. */
export function sqlStateOf(error: unknown): string | null {
  if (typeof error !== 'object' || error === null) return null;
  const { meta } = error as PrismaLikeError;
  const code = (meta as { driverAdapterError?: { cause?: DriverAdapterCause } } | undefined)
    ?.driverAdapterError?.cause?.originalCode;
  return typeof code === 'string' ? code : null;
}

/**
 * A write on a finished record that reached the guard triggers of DB Part 4 — `RAISE … 'finished_immutable'
 * USING ERRCODE = 'P0001'` (P4-RULE-01 · design D9). The API checks the state first, so this is a bug.
 */
export function isFinishedImmutable(error: unknown): boolean {
  if (sqlStateOf(error) !== 'P0001') return false;
  const meta = (error as PrismaLikeError).meta as
    { driverAdapterError?: { cause?: { originalMessage?: unknown } } } | undefined;
  const message = meta?.driverAdapterError?.cause?.originalMessage;
  return typeof message === 'string' && message.includes('finished_immutable');
}

/**
 * Two writers put overlapping shifts of one person into `schedule_shifts` and the DB EXCLUDE
 * `schedule_shifts_no_overlap` refused the second — SQLSTATE `23P01` (D-SCH-02 · add-schedule-patterns
 * design D4): answered 409 `shift_overlap`, the transaction rolled back.
 */
export function isShiftOverlap(error: unknown): boolean {
  if (sqlStateOf(error) !== '23P01') return false;
  const meta = (error as PrismaLikeError).meta as
    { driverAdapterError?: { cause?: { originalMessage?: unknown } } } | undefined;
  const message = meta?.driverAdapterError?.cause?.originalMessage;
  return typeof message === 'string' && message.includes('schedule_shifts_no_overlap');
}

/**
 * Two BOOKED or STARTED bookings of one barber whose blocks overlap (any branch): the DB EXCLUDE
 * `bookings_no_overlap` refused the second — SQLSTATE `23P01` (D-BKG-08 · API-IDEM-05 · add-staff-booking design
 * D4): the create answers 409 `slot_taken` with a fresh `next_free`. Only this constraint counts.
 */
export function isBookingOverlap(error: unknown): boolean {
  if (sqlStateOf(error) !== '23P01') return false;
  const meta = (error as PrismaLikeError).meta as
    { driverAdapterError?: { cause?: { originalMessage?: unknown } } } | undefined;
  const message = meta?.driverAdapterError?.cause?.originalMessage;
  return typeof message === 'string' && message.includes('bookings_no_overlap');
}

/**
 * Two PENDING or APPROVED leaves of one employee with a half-day unit in common: the DB EXCLUDE
 * `leaves_no_overlap` refused the second — SQLSTATE `23P01` (P2-RULE-09 · D-LV-02 · API-IDEM-05 ·
 * add-leave-requests design D5): answered 409 `leave_overlap`, the transaction rolled back. Only this
 * constraint counts: another exclusion is a bug and stays a 500.
 */
export function isLeaveOverlap(error: unknown): boolean {
  if (sqlStateOf(error) !== '23P01') return false;
  const meta = (error as PrismaLikeError).meta as
    { driverAdapterError?: { cause?: { originalMessage?: unknown } } } | undefined;
  const message = meta?.driverAdapterError?.cause?.originalMessage;
  return typeof message === 'string' && message.includes('leaves_no_overlap');
}

/**
 * Two non-cancelled payroll runs of one company share a day: the EXCLUDE `payroll_runs_no_overlap` refused the
 * second — SQLSTATE `23P01` (P5-RULE-05 · API-IDEM-05 · add-payroll-runs): the service answers 409
 * `period_overlap` with the run it finds in a new transaction. Only this constraint counts.
 */
export function isPayrollRunOverlap(error: unknown): boolean {
  if (sqlStateOf(error) !== '23P01') return false;
  const meta = (error as PrismaLikeError).meta as
    { driverAdapterError?: { cause?: { originalMessage?: unknown } } } | undefined;
  const message = meta?.driverAdapterError?.cause?.originalMessage;
  return typeof message === 'string' && message.includes('payroll_runs_no_overlap');
}

/**
 * A closure that shares a day with another non-archived closure of the branch hit the exclusion
 * constraint branch_closures_no_overlap (SQLSTATE 23P01 — P8-RULE-12 · add-website-management design
 * D6): the pre-check missed a race, and the answer is the same 409 `closure_overlap`.
 */
export function isClosureOverlap(error: unknown): boolean {
  if (sqlStateOf(error) === '23P01') return true;
  const message =
    typeof error === 'object' && error !== null ? (error as PrismaLikeError).message : null;
  return typeof message === 'string' && message.includes('branch_closures_no_overlap');
}

/**
 * Two non-archived rows of one price key with overlapping dates hit the exclusion constraint
 * `service_prices_no_overlap` (SQLSTATE 23P01 — P2-RULE-04 · API-IDEM-05 · add-service-prices design D3): a
 * writer outside the service-row lock raced this one; the write is rolled back and answered 409
 * `price_overlap`.
 */
export function isPriceOverlap(error: unknown): boolean {
  if (sqlStateOf(error) === '23P01') return true;
  const message =
    typeof error === 'object' && error !== null ? (error as PrismaLikeError).message : null;
  return typeof message === 'string' && message.includes('service_prices_no_overlap');
}

/**
 * A second code with the text a code of the company already has (archived ones too) hit
 * discount_codes_company_id_code_idx (P4.DSC.03 / 05 · add-discount-codes design D3): 409 already_exists.
 */
export function isDiscountCodeTaken(error: unknown): boolean {
  return uniqueViolationIndex(error) === 'discount_codes_company_id_code_idx';
}

/**
 * A second PENDING request for one sale hit the partial unique index `discount_requests_one_pending`
 * (P4.DRQ.02 · P4-RULE-08 · add-discount-requests D3): answered 409 discount_request_pending — the
 * final word behind the sale row lock (API-IDEM-05).
 */
export function isDiscountRequestPending(error: unknown): boolean {
  return uniqueViolationIndex(error) === 'discount_requests_one_pending';
}

/**
 * A second visit for one booking hit `visits_one_per_booking` (P4-RULE-02 · add-booking-visit-start
 * design D4): answered 409 `invalid_transition`, the second wall behind the booking row lock.
 */
export function isVisitOnePerBooking(error: unknown): boolean {
  return uniqueViolationIndex(error) === 'visits_one_per_booking';
}

/**
 * Two non-archived rows of one assignment key with overlapping days hit the exclusion constraint
 * `employee_commission_plans_no_overlap` (SQLSTATE 23P01 — P5-RULE-03 · add-commission-plans design D5): a
 * writer outside the employee lock raced this one; answered 409 `assignment_overlap`.
 */
export function isAssignmentOverlap(error: unknown): boolean {
  if (sqlStateOf(error) === '23P01') return true;
  const message =
    typeof error === 'object' && error !== null ? (error as PrismaLikeError).message : null;
  return typeof message === 'string' && message.includes('employee_commission_plans_no_overlap');
}

/** add-role-permission-matrix design D5 step 5: a second unrevoked assignment of one role to one employee (F-P1-03). */
export function isRoleAssignmentTaken(error: unknown): boolean {
  return uniqueViolationIndex(error) === 'employee_roles_one_active';
}
