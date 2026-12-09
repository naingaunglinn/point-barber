// The private rows of the audit log and the keys that are never shown (add-audit-log-screen design D3 · D5 ·
// reading 1 · P8-RULE-06 · owner F10 / C1 / F11 / OC3). One table, written once: the API builds its SQL
// condition from it and the unit test fails when a table of DB Part 5 is missing (risk R2).

/** The 14 pay tables of DB Part 5 v1.2 (P8-RULE-06): their audit rows need company-scope `payroll.view`. */
export const PAY_AUDIT_ENTITY_TYPES = [
  'payroll_runs',
  'payroll_entries',
  'payroll_lines',
  'payroll_attendance_items',
  'payroll_entry_branch_allocations',
  'payroll_line_categories',
  'commission_plans',
  'commission_plan_tiers',
  'employee_commission_plans',
  'commission_results',
  'commission_result_lines',
  'employee_salaries',
  'employee_receivables',
  'employee_receivable_repayments',
] as const;

/** The five app-action prefixes of the pay rows (P8-RULE-06). */
export const PAY_AUDIT_ACTION_PREFIXES = [
  'payroll.',
  'payroll_category.',
  'commission.',
  'salary.',
  'receivable.',
] as const;

/**
 * Which rows are private and the code that opens each class (company scope — owner AL-A = A). `anyOf` lists the codes
 * of which one is enough; a row that matches two classes needs the key of each. A code outside the permission
 * catalogue is held by nobody, so its class stays hidden (reading 2).
 */
export const PRIVATE_AUDIT_RULES = {
  /** Pay tables and pay actions. */
  pay: {
    entityTypes: PAY_AUDIT_ENTITY_TYPES,
    actionPrefixes: PAY_AUDIT_ACTION_PREFIXES,
    anyOf: ['payroll.view'],
  },
  /** `expenses` rows whose image has `source` 3 PAYROLL or the SALARY system category (owner C1 / E6). */
  payExpenses: {
    entityType: 'expenses',
    payrollSource: 3,
    anyOf: ['payroll.view'],
  },
  /** `cash_outs` rows with `accounting_type` 2 EMPLOYEE_BALANCE, and `cash_out.*` actions on such a cash out. */
  staffAdvance: {
    entityType: 'cash_outs',
    accountingType: 2,
    actionPrefix: 'cash_out.',
    anyOf: ['payroll.view', 'receivable.issue'],
  },
  /** `employee.document_*` actions and the `attachment.*` rows of an `employees` kind-1 attachment (owner OC3 = B). */
  employeeDocuments: {
    actionPrefix: 'employee.document_',
    attachmentActionPrefix: 'attachment.',
    attachmentEntityType: 'attachments',
    ownerEntityType: 'employees',
    attachmentKind: 1,
    anyOf: ['employee.documents'],
  },
} as const;

/** What a masked value reads (design D5). */
export const AUDIT_REDACTED_VALUE = '•••';

/** Keys whose value is replaced by `AUDIT_REDACTED_VALUE` at any depth (P8-RULE-06 ∪ the write-time deny list — reading 3). */
export const AUDIT_REDACTED_KEYS = [
  'token_hash',
  'manage_token_hash',
  'code_hash',
  'google_sub',
  'google_subject',
  'token',
  'id_token',
  'authorization_code',
] as const;

/** A key ending with this suffix is masked too. */
export const AUDIT_REDACTED_KEY_SUFFIX = '_secret';
