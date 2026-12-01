// Problem `code` values — each is also the language key `error.<code>` (API-ERR-01 · API-ERR-02 ·
// CG-ERR-03). add-repo-scaffold adds the three codes it raises; add-shared-ui-components the codes
// its components show (design D6); every later change adds its own from API-ERR-02 or its part's
// error table, together with both language files.
export const ErrorCode = {
  VALIDATION: 'validation',
  NOT_FOUND: 'not_found',
  INTERNAL_ERROR: 'internal_error',
  FORBIDDEN: 'forbidden',
  PHONE_INVALID: 'phone_invalid',
  PLAN_IN_USE: 'plan_in_use',
  PLAN_INACTIVE: 'plan_inactive',
  AMOUNT_INVALID: 'amount_invalid',
  // add-stock-levels-usage — Part 6 §12 · API-ERR-02 (task 1.4; texts proposed for the owner, S18):
  // the data rules a stock write refuses (P6-RULE-03): an archived product (P6.STK.02 / 05 / 07), a
  // disabled reason (P6.STK.05 / 07) and a usage whose branch is not found, context `{ branch_ids }`
  // (P6-RULE-06). Placed in sorted order beside their neighbours.
  PRODUCT_ARCHIVED: 'product_archived',
  REASON_INACTIVE: 'reason_inactive',
  REASON_REQUIRED: 'reason_required',
  FILE_TOO_LARGE: 'file_too_large',
  FILE_TYPE_NOT_ALLOWED: 'file_type_not_allowed',
  // add-foundation-auth-access — API-ERR-02 · Part 1 §11b · D4 · D11 (task 1.3).
  UNAUTHENTICATED: 'unauthenticated',
  SESSION_REVOKED: 'session_revoked',
  OTP_INVALID: 'otp_invalid',
  LOGIN_LOCKED: 'login_locked',
  // Declared for the parts whose endpoint text names it (API-PERM-03 v1.6); no endpoint of
  // add-foundation-auth-access returns it.
  OUT_OF_SCOPE: 'out_of_scope',
  COMPANY_SCOPE_REQUIRED: 'company_scope_required',
  CSRF: 'csrf',
  RATE_LIMITED: 'rate_limited',
  IDEMPOTENCY_KEY_REQUIRED: 'idempotency_key_required',
  IDEMPOTENCY_IN_PROGRESS: 'idempotency_in_progress',
  IDEMPOTENCY_MISMATCH: 'idempotency_mismatch',
  // Catalogue field codes inside `errors[]`, named by a schema with catalogueCode() (API-ERR-03 v1.6
  // · Part 1 v1.6 §11b · D4).
  EMAIL_INVALID: 'email_invalid',
  OTP_FORMAT: 'otp_format',
  // add-walkin-visit-checkout — API-ERR-02 · Part 4 §11 · Part 2 / 3 / 5 / 7 rules this change applies
  // (task 2.12). out_of_scope, phone_invalid and reason_required are above.
  UNPAID_VISIT_OPEN: 'unpaid_visit_open',
  DAY_CLOSED: 'day_closed',
  DATE_IN_FUTURE: 'date_in_future',
  PAYROLL_FINALIZED: 'payroll_finalized',
  SERVICE_REQUIRED: 'service_required',
  VISIT_NOT_COMPLETED: 'visit_not_completed',
  PAYMENTS_EXIST: 'payments_exist',
  AMOUNT_MISMATCH: 'amount_mismatch',
  ASSIGNMENT_IN_USE: 'assignment_in_use',
  ASSIGNMENT_OVERLAP: 'assignment_overlap',
  ASSIGNMENT_SCOPE_CONFLICT: 'assignment_scope_conflict',
  // FINISH — the change of a non-cash over-transfer above 10,000 Ks (API Part 4 v1.4 §11 — owner WR1).
  CHANGE_TOO_LARGE: 'change_too_large',
  AMOUNT_EXCEEDS_REMAINING: 'amount_exceeds_remaining',
  REFERENCE_REQUIRED: 'reference_required',
  REFERENCE_FORMAT: 'reference_format',
  DUPLICATE_REFERENCE: 'duplicate_reference',
  TOTAL_CHANGED: 'total_changed',
  INVALID_TRANSITION: 'invalid_transition',
  NOT_SOLD_HERE: 'not_sold_here',
  VARIANT_REQUIRED: 'variant_required',
  SERVICE_INACTIVE: 'service_inactive',
  CATEGORY_INACTIVE: 'category_inactive',
  OUTSIDE_WINDOW: 'outside_window',
  NOT_ASSIGNED_TO_BRANCH: 'not_assigned_to_branch',
  // A payment method that is not ACTIVE — the code Part 7 §12 defines for it, applied to P4.PAY.02.
  METHOD_INACTIVE: 'method_inactive',
  // 423 — a write on a finished record that reached the database guard (design D9: no endpoint should).
  LOCKED: 'locked',
  // add-late-entry — P4-RULE-13 · LE-1: the four late-entry times out of order or later than now.
  LATE_ENTRY_TIME: 'late_entry_time',
  // add-booking-cancel-reasons — Part 3 §9 · API-ERR-02 (task 2.2): 409 when a write would switch off,
  // re-flag or archive the no-show reason (`system_code` 1 — D-BKG-17 · P3.CRS.03 / 04). Shared with
  // add-payment-methods-admin, one neutral text (point-sdd #47). already_exists and conflict are reused.
  SYSTEM_ROW: 'system_row',
  TIERS_INVALID: 'tiers_invalid',
  // add-payment-methods-admin — API-ERR-02 · Part 4 §11 · design D5 (task 1.2): a reference format over 200
  // characters, that does not compile or that holds a nested quantifier (P4.PMT.02 / 03 · PM6).
  INVALID_REGEX: 'invalid_regex',
  // add-company-profile — API-ERR-02 · Part 1 v1.7 §11b · design D10 (task 1.2): a stale
  // `expected_updated_at` (API-IDEM-04 · CP3) and Zawgyi text refused by the server (API-SHAPE-05).
  CONFLICT: 'conflict',
  ZAWGYI_TEXT: 'zawgyi_text',
  // add-branch-management — API-ERR-02 · Part 1 §11b (v1.7) (task 1.1): a branch code the company
  // already has (P1.BR.02), and a deactivation while the branch is in use (P1-RULE-09 · owner BR2).
  // already_exists is shared with the catalogue changes (first merge declares it — design D10).
  ALREADY_EXISTS: 'already_exists',
  BRANCH_IN_USE: 'branch_in_use',
  BRANCH_REQUIRED: 'branch_required',
  // add-customer-management — Part 3 §9 · API-ERR-02 (task 1.4): an archive refused while BOOKED /
  // STARTED bookings exist, context `{ count }` (P3.CUS.07 · P3-RULE-02). already_exists, conflict and
  // zawgyi_text above are reused.
  CUSTOMER_HAS_ACTIVE_BOOKINGS: 'customer_has_active_bookings',
  // add-settings-store — API-ERR-02 · Part 1 §11b · P1-RULE-08 · API-AUTH-06 (task 1.8): a write of a
  // read-only key or a branch override of a company-only key; maintenance mode for a caller who may not
  // pass (texts owner-approved 05/Nov/2026, S18).
  SETTING_SCOPE: 'setting_scope',
  MAINTENANCE: 'maintenance',
  // add-schedule-patterns — Part 2 §13b · API-ERR-02 (task 2.2; texts proposed in design S18): segment
  // times out of order or overlapping (field codes of a 400 `validation`), the cross-branch travel gap
  // (D-SCH-02) and an own change of today's shifts (422 everywhere — owner C11).
  SEGMENT_OVERLAP: 'segment_overlap',
  END_BEFORE_START: 'end_before_start',
  CROSS_BRANCH_GAP: 'cross_branch_gap',
  SELF_ACTION: 'self_action',
  // add-attendance-clock — API-ERR-02 · Part 5 §16 · P5-RULE-13 / 17 (task 1.3; texts: design D11, S18):
  // the self clock-in refusals (manual-only mode, a token that is unknown or was replaced, a branch
  // without coordinates, a position too inaccurate or too far — contexts in P5.ATT.02) and the 409s
  // of a repeated clock-in / a clock-out with nothing open. not_assigned_to_branch and end_before_start
  // are declared above and reused.
  MANUAL_ONLY_MODE: 'manual_only_mode',
  QR_INVALID: 'qr_invalid',
  QR_REVOKED: 'qr_revoked',
  BRANCH_LOCATION_MISSING: 'branch_location_missing',
  GPS_INACCURATE: 'gps_inaccurate',
  TOO_FAR: 'too_far',
  ALREADY_CLOCKED_IN: 'already_clocked_in',
  NOT_CLOCKED_IN: 'not_clocked_in',
  // An effective date before today (P2-RULE-04) — shared with the dated writes of #14 / #15; its text is a
  // ★ proposal under the owner's standing rule of 01/Nov/2026 (add-schedule-patterns A3).
  EFFECTIVE_DATE_PAST: 'effective_date_past',
  // Two writers raced into the DB EXCLUDE `schedule_shifts_no_overlap` — one person's shifts never overlap,
  // at any branch (D-SCH-02 · Part 2 §13b · add-schedule-patterns design D4); 409. Its text is the one of
  // add-schedule-roster design S18, a ★ proposal for the owner to read.
  SHIFT_OVERLAP: 'shift_overlap',
  // add-attachments-upload — API-ERR-02 · Part 8 P8-RULE-03 · P8.ATT.05 (task 1.2; texts in the brief):
  // a file that cannot be linked, context `{ attachment_id, reason }` (422), and the removal of the
  // file a single-image field still uses, context `{ field }` (409). zawgyi_text above is reused.
  ATTACHMENT_INVALID: 'attachment_invalid',
  ATTACHMENT_IN_USE: 'attachment_in_use',
  // add-service-catalogue — Part 2 §13b · API-ERR-02 (task 2.2): a category archive refused while
  // non-archived services use it, context `{ count }` (P2.CAT.04); option pricing sent to the create
  // (P2.SVC.02) or to the update (P2.SVC.04) instead of the options endpoint (P2-RULE-02).
  CATEGORY_IN_USE: 'category_in_use',
  OPTIONS_REQUIRED: 'options_required',
  USE_OPTIONS_ENDPOINT: 'use_options_endpoint',
  // add-leave-types — Part 2 §13b · API-ERR-02 (task 1.3 — design D4 / D10): an archive refused while a
  // PENDING leave uses the type (P2.LVT.04 — no context). already_exists, conflict and zawgyi_text above
  // are reused.
  LEAVE_TYPE_IN_USE: 'leave_type_in_use',
  // add-employee-management — Part 1 §11b · API-ERR-02 (task 1.1): the last active company admin cannot
  // be switched off (P1-RULE-12 · D7). already_exists, conflict, invalid_transition and rate_limited
  // are declared above and reused; the field code not_multiple_of is in FieldIssueCode.
  LAST_ADMIN: 'last_admin',
  // add-website-management — Part 8 §16 · API-ERR-02 (task 1.4; texts proposed for the owner, S18):
  // closures (P8.WEB.06 – 08 · P8-RULE-12 · owner WM4) and the report / closure range of 366 days
  // (`context.max_days`); the four per-day field codes of a 400 `validation` week (P8.WEB.04 · WM3).
  CLOSURE_OVERLAP: 'closure_overlap',
  DATE_IN_PAST: 'date_in_past',
  CLOSURE_STARTED: 'closure_started',
  CLOSURE_PAST: 'closure_past',
  RANGE_TOO_LONG: 'range_too_long',
  CLOSES_BEFORE_OPENS: 'closes_before_opens',
  TIMES_REQUIRED: 'times_required',
  TIMES_NOT_ALLOWED: 'times_not_allowed',
  OVERNIGHT_NOT_ALLOWED: 'overnight_not_allowed',
  // add-product-catalogue — Part 6 §12 · API-ERR-02 (task 2.5; texts proposed for the owner, S18): a
  // product archive refused while any branch holds a quantity or a SENT transfer carries it, context
  // `{ branches[], in_transit_quantity }` (P6.PRD.06), and while a DRAFT purchase, DRAFT transfer,
  // IN_PROGRESS count or OPEN sale line has it, context `{ purchases, transfers, counts, sales }`.
  // already_exists, conflict, category_in_use and category_inactive above are reused.
  PRODUCT_HAS_STOCK: 'product_has_stock',
  PRODUCT_IN_OPEN_DOCUMENTS: 'product_in_open_documents',
  // add-product-lines — Part 4 §11 · Part 6 §12 · API-ERR-02 (task 1.4 — design D11; texts proposed in the
  // pull request, PL10 ★): a product line or product sale (P4.SAL.03 – 05 · 10 · 11) and the write-off
  // reason of the settings (P6.RSN.04 · P1.SET.03 / 04). `reason_inactive` is declared above by
  // add-stock-levels-usage and raised here by the write-off setting; payments_exist and day_closed are above.
  PRODUCT_NOT_SELLABLE: 'product_not_sellable',
  QUANTITY_NOT_ALLOWED: 'quantity_not_allowed',
  SERVICE_REQUIRES_VISIT: 'service_requires_visit',
  NO_LINES: 'no_lines',
  USE_VISIT_INCOMPLETE: 'use_visit_incomplete',
  REASON_IN_USE_BY_SETTING: 'reason_in_use_by_setting',
  // add-receivables — Part 5 §16 · API-ERR-02 (task 1.3; texts "needs text", English placeholders):
  // issue to oneself (P5-RULE-11 · owner C2), an employee who is not ACTIVE, a cancel of a receivable
  // with repayments or a pending line, a repayment above the balance (`context.balance_amount`) and a
  // reason patch or cancel of a drawer-issued receivable (`context.cash_out_id`).
  SELF_ISSUE: 'self_issue',
  EMPLOYEE_INACTIVE: 'employee_inactive',
  RECEIVABLE_IN_USE: 'receivable_in_use',
  REPAYMENT_EXCEEDS_BALANCE: 'repayment_exceeds_balance',
  CASH_OUT_LINKED: 'cash_out_linked',
  // add-expenses-incomes — Part 7 §12 · API-ERR-02 (task 1.4): 422 when the decider is the requester
  // (P7-RULE-15; the key is shared with add-leave-requests, so its text is neutral) and when a cash
  // manual income has no branch (P7-RULE-16 — an app rule: the check crosses tables).
  CASH_INCOME_REQUIRES_BRANCH: 'cash_income_requires_branch',
  // add-discount-requests — Part 4 §11 · API-ERR-02 (task 1.1; texts "needs text", English placeholders
  // until the owner writes them): a second request while one waits (409 — P4.DRQ.02, API-IDEM-05) and
  // the requester deciding their own request (422 — P4-RULE-08, owner B7 b). discount_source_exists,
  // invalid_transition, total_changed, amount_mismatch and reason_required belong to other changes and
  // are kept, not declared twice.
  DISCOUNT_REQUEST_PENDING: 'discount_request_pending',
  SELF_APPROVAL: 'self_approval',
} as const;

export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

/**
 * `warnings[].code` of a write that succeeded (API-ERR-04 · `Warning` of OpenAPI): never a refusal. The
 * list grows with each change that returns one; `params` are named in the route's spec.
 */
export const WarningCode = {
  // add-expenses-incomes — Part 7 §12 (task 1.4): the expense or income date is in an earlier month than
  // today, so that month's P&L changes; `params { date }` (P7-RULE-15, P7-RULE-16).
  PREVIOUS_MONTH_PNL: 'previous_month_pnl',
} as const;

export type WarningCode = (typeof WarningCode)[keyof typeof WarningCode];

/** `errors[].code` of a schema failure: the Zod issue name, unchanged (API-ERR-03 v1.6). */
export const FieldIssueCode = {
  TOO_SMALL: 'too_small',
  TOO_BIG: 'too_big',
  INVALID_TYPE: 'invalid_type',
  // add-company-profile — a failed link pattern or URL check (Part 1 v1.7 §11b · CP2 · design D10).
  INVALID_FORMAT: 'invalid_format',
  // add-settings-store — a value that is not one of the listed choices (Zod 4 `invalid_value`).
  INVALID_VALUE: 'invalid_value',
  // add-employee-management — the rating step: 4.7 is not a multiple of 0.5 (Zod 4 `not_multiple_of`).
  NOT_MULTIPLE_OF: 'not_multiple_of',
} as const;

export type FieldIssueCode = (typeof FieldIssueCode)[keyof typeof FieldIssueCode];

/** Message keys the client shows that the API never returns (API-ERR-03 v1.6). */
export const ClientMessageCode = {
  REQUIRED: 'required',
  DATE_INVALID: 'date_invalid',
  UNKNOWN: 'unknown',
} as const;

export type ClientMessageCode = (typeof ClientMessageCode)[keyof typeof ClientMessageCode];
