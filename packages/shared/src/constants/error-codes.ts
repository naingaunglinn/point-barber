// Problem `code` values — each is also the language key `error.<code>` (API-ERR-01 · API-ERR-02 ·
// CG-ERR-03). Every change adds its codes from API-ERR-02 or its part's error table, together with
// both language files (error.json).
// Keep sorted; new entries go in their sorted place (a test fails otherwise). One comment line per
// code: the change and the spec or decision it comes from.
export const ErrorCode = {
  // add-public-booking-modal — API-ERR-02 · Part 3 §9 · D-BKG-09 · FE-BK-11 (task 1.3; 422, no details)
  ACTIVE_BOOKING_EXISTS: 'active_booking_exists',
  // add-sale-adjustments — API-ERR-02
  ADJUSTMENT_TARGET_INVALID: 'adjustment_target_invalid',
  // add-attendance-clock — API-ERR-02 · Part 5 §16 · P5-RULE-13 / 17 (task 1.3; texts: design D11, S18)
  ALREADY_CLOCKED_IN: 'already_clocked_in',
  // add-branch-management — API-ERR-02 · Part 1 §11b · P1.BR.02 · P1-RULE-09 (task 1.1)
  ALREADY_EXISTS: 'already_exists',
  // add-stock-counts — API-ERR-02 · Part 6 §12 · P6-RULE-10 (task 1.3; texts proposed in the pull request, CN6 ★)
  ALREADY_IN_COUNT: 'already_in_count',
  // add-cash-outs-returns — Part 7 §12 · API-ERR-02 (task 1.4); P7-RULE-09 – 11
  AMOUNT_BELOW_RETURNED: 'amount_below_returned',
  // add-walkin-visit-checkout — API-ERR-02 · Part 4 §11 (task 2.12)
  AMOUNT_EXCEEDS_REMAINING: 'amount_exceeds_remaining',
  // add-repo-scaffold · add-shared-ui-components — API-ERR-02 · CG-ERR-03 (design D6)
  AMOUNT_INVALID: 'amount_invalid',
  // add-walkin-visit-checkout — API-ERR-02 · Part 4 §11 (task 2.12)
  AMOUNT_MISMATCH: 'amount_mismatch',
  // add-commission-plans — API-ERR-02 (A1, #153; main carries no spec cite for these codes)
  ASSIGNMENT_IN_USE: 'assignment_in_use',
  // add-commission-plans — API-ERR-02 (A1, #153; main carries no spec cite for these codes)
  ASSIGNMENT_OVERLAP: 'assignment_overlap',
  // add-commission-plans — API-ERR-02 (A1, #153; main carries no spec cite for these codes)
  ASSIGNMENT_SCOPE_CONFLICT: 'assignment_scope_conflict',
  // add-attachments-upload — API-ERR-02 · Part 8 · P8-RULE-03 · P8.ATT.05 (task 1.2)
  ATTACHMENT_INVALID: 'attachment_invalid',
  // add-attachments-upload — API-ERR-02 · Part 8 · P8-RULE-03 · P8.ATT.05 (task 1.2)
  ATTACHMENT_IN_USE: 'attachment_in_use',
  // add-attendance-records — Part 5 §16 · P5.ATR.03 / 04 / 05 (task 1.4; text: design D11, S18)
  ATTENDANCE_OVERLAP: 'attendance_overlap',
  // add-payroll-runs — Part 5 §16 · API-ERR-02 · D9 (task 1.3)
  AUTO_LINE: 'auto_line',
  // add-backup-restore — API-ERR-02 · P8-RULE-10 · P8.BAK.03
  BACKUP_NOT_RESTORABLE: 'backup_not_restorable',
  // add-booking-visit-start — API-ERR-02 · Part 4 §11 · P4-RULE-02 #6 (task 1.2)
  BOOKING_NOT_TODAY: 'booking_not_today',
  // add-booking-visit-start — API-ERR-02 · Part 4 §11 · P4-RULE-02 #6 (task 1.2)
  BOOKING_OTHER_BRANCH: 'booking_other_branch',
  // add-discount-codes — API-ERR-02
  BRANCHES_REQUIRED: 'branches_required',
  // add-employee-management — API-ERR-02 · Part 1 §11b · P1.EMP.07 · P1-RULE-09 (owner CN3-B = A, 07/Dec/2026)
  BRANCH_INACTIVE: 'branch_inactive',
  // add-branch-management — API-ERR-02 · Part 1 §11b · P1.BR.02 · P1-RULE-09 (task 1.1)
  BRANCH_IN_USE: 'branch_in_use',
  // add-attendance-clock — API-ERR-02 · Part 5 §16 · P5-RULE-13 / 17 (task 1.3; texts: design D11, S18)
  BRANCH_LOCATION_MISSING: 'branch_location_missing',
  // add-stock-levels-usage — Part 6 §12 · API-ERR-02 · P6-RULE-06 (task 1.4; usage branch not found)
  BRANCH_REQUIRED: 'branch_required',
  // add-public-booking-modal — API-ERR-02 · Part 3 §9 · P3-RULE-10 (task 1.3; 403, also a filled honeypot)
  CAPTCHA_FAILED: 'captcha_failed',
  // add-public-booking-modal — API-ERR-02 · Part 3 §9 · FE-BK-16 (task 1.3; 503)
  CAPTCHA_UNAVAILABLE: 'captcha_unavailable',
  // add-expenses-incomes — Part 7 §12 · API-ERR-02 · P7-RULE-16 (task 1.4; 422, a cash manual income has no branch)
  CASH_INCOME_REQUIRES_BRANCH: 'cash_income_requires_branch',
  // add-cash-outs-returns — Part 7 §12 · API-ERR-02 (task 1.4); P7-RULE-09 – 11
  CASH_OUT_CONVERTED: 'cash_out_converted',
  // add-cash-outs-returns — Part 7 §12 · API-ERR-02 (task 1.4); P7-RULE-09 – 11
  CASH_OUT_HAS_RETURNS: 'cash_out_has_returns',
  // add-receivables — Part 5 §16 · API-ERR-02 · P5-RULE-11 (task 1.3)
  CASH_OUT_LINKED: 'cash_out_linked',
  // add-walkin-visit-checkout — API-ERR-02 · Part 4 §11 (task 2.12)
  CATEGORY_INACTIVE: 'category_inactive',
  // add-service-catalogue — Part 2 §13b · API-ERR-02 · P2.CAT.04 · P2-RULE-02 (task 2.2)
  CATEGORY_IN_USE: 'category_in_use',
  // add-payroll-runs — Part 5 §16 · API-ERR-02 · D9 (task 1.3)
  CATEGORY_NOT_ALLOWED: 'category_not_allowed',
  // add-walkin-visit-checkout — API Part 4 v1.4 §11 · owner WR1 (change above 10,000 Ks)
  CHANGE_TOO_LARGE: 'change_too_large',
  // add-attendance-records — Part 5 §16 · P5.ATR.03 / 04 / 05 (task 1.4; text: design D11, S18)
  CLOCK_TIME_INVALID: 'clock_time_invalid',
  // add-website-management — Part 8 §16 · API-ERR-02 · P8-RULE-12 · P8.WEB.04 – 08 (task 1.4)
  CLOSES_BEFORE_OPENS: 'closes_before_opens',
  // add-daily-closing — Part 7 §12 · API-ERR-02 (task 1.4; placeholder texts)
  CLOSING_CHANGED: 'closing_changed',
  // add-website-management — Part 8 §16 · API-ERR-02 · P8-RULE-12 · P8.WEB.04 – 08 (task 1.4)
  CLOSURE_OVERLAP: 'closure_overlap',
  // add-website-management — Part 8 §16 · API-ERR-02 · P8-RULE-12 · P8.WEB.04 – 08 (task 1.4)
  CLOSURE_PAST: 'closure_past',
  // add-website-management — Part 8 §16 · API-ERR-02 · P8-RULE-12 · P8.WEB.04 – 08 (task 1.4)
  CLOSURE_STARTED: 'closure_started',
  // add-discount-codes — API-ERR-02
  CODE_IN_USE: 'code_in_use',
  // add-foundation-auth-access — API-ERR-02 · Part 1 §11b · D4 (task 1.3)
  COMPANY_SCOPE_REQUIRED: 'company_scope_required',
  // add-backup-restore — API-ERR-02 · P8-RULE-10 · P8.BAK.03
  CONFIRM_MISMATCH: 'confirm_mismatch',
  // add-company-profile — API-ERR-02 · Part 1 v1.7 §11b · API-IDEM-04 · API-SHAPE-05 (design D10)
  CONFLICT: 'conflict',
  // add-stock-counts — API-ERR-02 · Part 6 §12 · P6-RULE-10 (task 1.3; texts proposed in the pull request, CN6 ★)
  COUNT_INCOMPLETE: 'count_incomplete',
  // add-stock-counts — API-ERR-02 · Part 6 §12 · P6-RULE-10 (task 1.3; texts proposed in the pull request, CN6 ★)
  COUNT_IN_PROGRESS: 'count_in_progress',
  // add-schedule-patterns — Part 2 §13b · API-ERR-02 · D-SCH-02 (task 2.2)
  CROSS_BRANCH_GAP: 'cross_branch_gap',
  // add-foundation-auth-access — API-ERR-02 · Part 1 §11b · D4 (task 1.3)
  CSRF: 'csrf',
  // add-customer-management — Part 3 §9 · API-ERR-02 · P3.CUS.07 · P3-RULE-02 (task 1.4)
  CUSTOMER_HAS_ACTIVE_BOOKINGS: 'customer_has_active_bookings',
  // add-discount-codes — API-ERR-02
  CUSTOMER_REQUIRED: 'customer_required',
  // add-sale-adjustments — API-ERR-02
  CUSTOMER_REQUIRED_FOR_DISCOUNT: 'customer_required_for_discount',
  // add-availability-lookup — P2.AVL.02 · P2-RULE-10 step 4 · Part 2 §13b (task 1.3; texts proposed in the pull request, D-PLT-20 S18)
  DATE_CLOSED: 'date_closed',
  // add-walkin-visit-checkout — API-ERR-02 · Part 4 §11 (task 2.12)
  DATE_IN_FUTURE: 'date_in_future',
  // add-website-management — Part 8 §16 · API-ERR-02 · P8-RULE-12 · P8.WEB.04 – 08 (task 1.4)
  DATE_IN_PAST: 'date_in_past',
  // add-walkin-visit-checkout — API-ERR-02 · Part 4 §11 (task 2.12)
  DAY_CLOSED: 'day_closed',
  // add-sale-adjustments — API-ERR-02
  DIFFERENCE_LINE_TYPE: 'difference_line_type',
  // add-discount-codes — API-ERR-02
  DISCOUNT_CODE_INVALID: 'discount_code_invalid',
  // add-discount-requests — Part 4 §11 · API-ERR-02 · P4.DRQ.02 · API-IDEM-05 (task 1.1; 409)
  DISCOUNT_REQUEST_PENDING: 'discount_request_pending',
  // add-discount-codes — API-ERR-02
  DISCOUNT_SOURCE_EXISTS: 'discount_source_exists',
  // add-stock-transfers — API-ERR-02 · Part 6 §12 · P6-RULE-09 (task 1.3)
  DUPLICATE_LINE: 'duplicate_line',
  // add-walkin-visit-checkout — API-ERR-02 · Part 4 §11 (task 2.12)
  DUPLICATE_REFERENCE: 'duplicate_reference',
  // add-payroll-runs — Part 5 §16 · API-ERR-02 · D9 (task 1.3)
  EARLIER_RUN_OPEN: 'earlier_run_open',
  // add-commission-estimate — Part 5 P5.CMS.02 · API-ERR-02 · D7 (task 1.2): the own-earnings flag is OFF (403, no context)
  EARNINGS_HIDDEN: 'earnings_hidden',
  // add-schedule-patterns — Part 2 §13b · API-ERR-02 · P2-RULE-04 (A3; text a ★ proposal, owner standing rule 01/Nov/2026)
  EFFECTIVE_DATE_PAST: 'effective_date_past',
  // add-foundation-auth-access — API-ERR-03 v1.6 · Part 1 v1.6 §11b · D4 (catalogue field code)
  EMAIL_INVALID: 'email_invalid',
  // add-receivables — Part 5 §16 · API-ERR-02 · P5-RULE-11 (task 1.3)
  EMPLOYEE_INACTIVE: 'employee_inactive',
  // add-schedule-patterns — Part 2 §13b · API-ERR-02 · D-SCH-02 (task 2.2)
  END_BEFORE_START: 'end_before_start',
  // add-data-export — API-ERR-02 · P8.EXP.01 · P8-RULE-08 (task 1.4; 422 with row_count, max_rows)
  EXPORT_TOO_LARGE: 'export_too_large',
  // add-repo-scaffold · add-shared-ui-components — API-ERR-02 · CG-ERR-03 (design D6)
  FILE_TOO_LARGE: 'file_too_large',
  // add-repo-scaffold · add-shared-ui-components — API-ERR-02 · CG-ERR-03 (design D6)
  FILE_TYPE_NOT_ALLOWED: 'file_type_not_allowed',
  // add-repo-scaffold · add-shared-ui-components — API-ERR-02 · CG-ERR-03 (design D6)
  FORBIDDEN: 'forbidden',
  // add-attendance-clock — API-ERR-02 · Part 5 §16 · P5-RULE-13 / 17 (task 1.3; texts: design D11, S18)
  GPS_INACCURATE: 'gps_inaccurate',
  // add-service-prices — Part 2 §13b · API-ERR-02 · P2-RULE-04 (task 2.2; texts proposed for the owner, S18)
  GRID_EFFECTIVE: 'grid_effective',
  // add-leave-requests — Part 2 §13b · API-ERR-02 · P2-RULE-09 · D-LV-05 (task 1.3)
  HALF_DAY_SINGLE_DATE: 'half_day_single_date',
  // add-android-shell — Part 1 §11b · API-ERR-02 · P1.AUTH.06 · ADR-005 (task 1.1)
  HANDOFF_INVALID: 'handoff_invalid',
  // add-option-services — Part 2 §13b · API-ERR-02 · P2-RULE-02 (task 1.5)
  HAS_VARIANT_PRICES: 'has_variant_prices',
  // add-staff-booking — API-ERR-02 · Part 3 §9 · P3-RULE-04 #3 · D-BKG-22 (task 2.2; texts proposed in the pull request, S18)
  HOME_ADDRESS_REQUIRED: 'home_address_required',
  // add-foundation-auth-access — API-ERR-02 · Part 1 §11b · D4 (task 1.3)
  IDEMPOTENCY_IN_PROGRESS: 'idempotency_in_progress',
  // add-foundation-auth-access — API-ERR-02 · Part 1 §11b · D4 (task 1.3)
  IDEMPOTENCY_KEY_REQUIRED: 'idempotency_key_required',
  // add-foundation-auth-access — API-ERR-02 · Part 1 §11b · D4 (task 1.3)
  IDEMPOTENCY_MISMATCH: 'idempotency_mismatch',
  // add-data-import — API-ERR-02 · Part 8 §16 · P8.IMP.03 - 09 (task 1.2; texts: needs text)
  IMPORT_FILE_UNREADABLE: 'import_file_unreadable',
  // add-data-import — API-ERR-02 · Part 8 §16 · P8.IMP.03 - 09 (task 1.2; texts: needs text)
  IMPORT_MAPPING_INCOMPLETE: 'import_mapping_incomplete',
  // add-data-import — API-ERR-02 · Part 8 §16 · P8.IMP.03 - 09 (task 1.2; texts: needs text)
  IMPORT_NO_VALID_ROWS: 'import_no_valid_rows',
  // add-data-import — API-ERR-02 · Part 8 §16 · P8.IMP.03 - 09 (task 1.2; texts: needs text)
  IMPORT_TOO_MANY_ROWS: 'import_too_many_rows',
  // add-repo-scaffold · add-shared-ui-components — API-ERR-02 · CG-ERR-03 (design D6)
  INTERNAL_ERROR: 'internal_error',
  // add-payment-methods-admin — API-ERR-02 · Part 4 §11 · P4.PMT.02 / 03 · design D5 (task 1.2)
  INVALID_REGEX: 'invalid_regex',
  // add-walkin-visit-checkout — API-ERR-02 · Part 4 §11 (task 2.12)
  INVALID_TRANSITION: 'invalid_transition',
  // add-employee-management — Part 1 §11b · API-ERR-02 · P1-RULE-12 (task 1.1)
  LAST_ADMIN: 'last_admin',
  // add-late-entry — P4-RULE-13 · LE-1 (the four late-entry times out of order or after now)
  LATE_ENTRY_TIME: 'late_entry_time',
  // add-attendance-records — Part 5 §16 · P5.EXC.02 · P2.LV.03 (task 1.4; text: design D11, S18)
  LEAVE_NOT_COVERING: 'leave_not_covering',
  // add-leave-requests — Part 2 §13b · API-ERR-02 · P2.LV.06 – 08 · owner LR1 (task 1.3)
  LEAVE_NOT_PENDING: 'leave_not_pending',
  // add-leave-requests — Part 2 §13b · API-ERR-02 · P2-RULE-09 · D-LV-02 (task 1.3)
  LEAVE_OVERLAP: 'leave_overlap',
  // add-leave-types — Part 2 §13b · API-ERR-02 · P2.LVT.04 (task 1.3)
  LEAVE_TYPE_IN_USE: 'leave_type_in_use',
  // add-walkin-visit-checkout — 423 from the database guard on a finished record (design D9)
  LOCKED: 'locked',
  // add-foundation-auth-access — API-ERR-02 · Part 1 §11b · D4 (task 1.3)
  LOGIN_LOCKED: 'login_locked',
  // add-settings-store — API-ERR-02 · Part 1 §11b · P1-RULE-08 · API-AUTH-06 (task 1.8)
  MAINTENANCE: 'maintenance',
  // add-attendance-clock — API-ERR-02 · Part 5 §16 · P5-RULE-13 / 17 (task 1.3; texts: design D11, S18)
  MANUAL_ONLY_MODE: 'manual_only_mode',
  // add-walkin-visit-checkout — Part 7 §12 · P4.PAY.02 (a payment method that is not ACTIVE)
  METHOD_INACTIVE: 'method_inactive',
  // add-payroll-runs — Part 5 §16 · API-ERR-02 · D9 (task 1.3)
  NET_NEGATIVE: 'net_negative',
  // add-booking-noshow — Part 3 §9 · P3.BKG.10 · D-BKG-17 (task 2.1; 422, texts of design D9 proposed in the pull request, S18)
  NOSHOW_TOO_EARLY: 'noshow_too_early',
  // add-stock-counts — API-ERR-02 · Part 6 §12 · P6-RULE-10 (task 1.3; texts proposed in the pull request, CN6 ★)
  NOTHING_TO_COUNT: 'nothing_to_count',
  // add-walkin-visit-checkout — API-ERR-02 · Part 4 §11 (task 2.12)
  NOT_ASSIGNED_TO_BRANCH: 'not_assigned_to_branch',
  // add-attendance-clock — API-ERR-02 · Part 5 §16 · P5-RULE-13 / 17 (task 1.3; texts: design D11, S18)
  NOT_CLOCKED_IN: 'not_clocked_in',
  // add-staff-booking — API-ERR-02 · Part 3 §9 · P3-RULE-04 #3 · P2-RULE-06 (task 2.2; raised by the booking callers of the availability answer; texts proposed in the pull request, S18)
  // add-booking-visit-start — API-ERR-02 · Part 4 §11 · NV-1 = A, HOME performer check (task 1.2)
  NOT_ELIGIBLE: 'not_eligible',
  // add-repo-scaffold · add-shared-ui-components — API-ERR-02 · CG-ERR-03 (design D6)
  NOT_FOUND: 'not_found',
  // add-staff-booking — API-ERR-02 · Part 3 §9 · P3.BKG.06 · D-BKG-22 (task 2.2; texts proposed in the pull request, S18)
  NOT_HOME_BOOKING: 'not_home_booking',
  // add-cash-outs-returns — Part 7 §12 · API-ERR-02 (task 1.4); P7-RULE-09 – 11
  NOT_MUST_RETURN: 'not_must_return',
  // add-walkin-visit-checkout — API-ERR-02 · Part 4 §11 (task 2.12)
  NOT_SOLD_HERE: 'not_sold_here',
  // add-product-lines — Part 4 §11 · Part 6 §12 · API-ERR-02 (task 1.4 — design D11; texts proposed in the pull request, PL10 ★)
  NO_LINES: 'no_lines',
  // add-discount-codes — API-ERR-02
  ONCE_PER_CUSTOMER: 'once_per_customer',
  // add-daily-closing — Part 7 §12 · API-ERR-02 (task 1.4; placeholder texts)
  OPEN_SALES_EXIST: 'open_sales_exist',
  // add-service-catalogue — Part 2 §13b · API-ERR-02 · P2.CAT.04 · P2-RULE-02 (task 2.2)
  OPTIONS_REQUIRED: 'options_required',
  // add-option-services — Part 2 §13b · API-ERR-02 · P2-RULE-02 (task 1.5)
  OPTION_GROUPS_LIMIT: 'option_groups_limit',
  // add-foundation-auth-access — API-ERR-03 v1.6 · Part 1 v1.6 §11b · D4 (catalogue field code)
  OTP_FORMAT: 'otp_format',
  // add-foundation-auth-access — API-ERR-02 · Part 1 §11b · D4 (task 1.3)
  OTP_INVALID: 'otp_invalid',
  // add-walkin-visit-checkout — API-ERR-02 · Part 4 §11 (task 2.12)
  OUTSIDE_WINDOW: 'outside_window',
  // API-PERM-03 v1.6 — declared for the parts whose endpoint text names it
  OUT_OF_SCOPE: 'out_of_scope',
  // add-website-management — Part 8 §16 · API-ERR-02 · P8-RULE-12 · P8.WEB.04 – 08 (task 1.4)
  OVERNIGHT_NOT_ALLOWED: 'overnight_not_allowed',
  // add-service-prices — Part 2 §13b · API-ERR-02 · P2-RULE-04 (task 2.2; texts proposed for the owner, S18)
  OVERRIDE_NOT_ALLOWED: 'override_not_allowed',
  // add-walkin-visit-checkout — API-ERR-02 · Part 4 §11 (task 2.12)
  PAYMENTS_EXIST: 'payments_exist',
  // add-walkin-visit-checkout — API-ERR-02 · Part 4 §11 (task 2.12)
  PAYROLL_FINALIZED: 'payroll_finalized',
  // add-payroll-runs — Part 5 §16 · API-ERR-02 · D9 (task 1.3)
  PERIOD_INVALID: 'period_invalid',
  // add-payroll-runs — Part 5 §16 · API-ERR-02 · D9 (task 1.3)
  PERIOD_OVERLAP: 'period_overlap',
  // add-repo-scaffold · add-shared-ui-components — API-ERR-02 · CG-ERR-03 (design D6)
  PHONE_INVALID: 'phone_invalid',
  // add-commission-plans — API-ERR-02 (A1, #153; main carries no spec cite for these codes)
  PLAN_INACTIVE: 'plan_inactive',
  // add-commission-plans — API-ERR-02 (A1, #153; main carries no spec cite for these codes)
  PLAN_IN_USE: 'plan_in_use',
  // add-daily-closing — Part 7 §12 · API-ERR-02 (task 1.4; placeholder texts)
  PREVIOUS_DAY_OPEN: 'previous_day_open',
  // add-staff-booking — API-ERR-02 · Part 3 §9 · P3-RULE-04 #5 · D-BKG-12 (task 2.2; texts proposed in the pull request, S18)
  PRICE_CHANGED: 'price_changed',
  // add-service-prices — Part 2 §13b · API-ERR-02 · P2-RULE-04 (task 2.2; texts proposed for the owner, S18)
  PRICE_OVERLAP: 'price_overlap',
  // add-stock-levels-usage — Part 6 §12 · API-ERR-02 · P6-RULE-03 · P6.STK.02 / 05 / 07 (task 1.4)
  PRODUCT_ARCHIVED: 'product_archived',
  // add-product-catalogue — Part 6 §12 · API-ERR-02 · P6.PRD.06 (task 2.5; texts proposed for the owner, S18)
  PRODUCT_HAS_STOCK: 'product_has_stock',
  // add-purchases — Part 6 §12 · P6-RULE-03 · P6-RULE-08 (task 1.3; an INACTIVE product on a purchase line; texts proposed for the owner, PU11)
  PRODUCT_INACTIVE: 'product_inactive',
  // add-product-catalogue — Part 6 §12 · API-ERR-02 · P6.PRD.06 (task 2.5; texts proposed for the owner, S18)
  PRODUCT_IN_OPEN_DOCUMENTS: 'product_in_open_documents',
  // add-product-lines — Part 4 §11 · Part 6 §12 · API-ERR-02 (task 1.4 — design D11; texts proposed in the pull request, PL10 ★) · P4.SAL.03 – 05
  PRODUCT_NOT_SELLABLE: 'product_not_sellable',
  // add-attendance-clock — API-ERR-02 · Part 5 §16 · P5-RULE-13 / 17 (task 1.3; texts: design D11, S18)
  QR_INVALID: 'qr_invalid',
  // add-attendance-clock — API-ERR-02 · Part 5 §16 · P5-RULE-13 / 17 (task 1.3; texts: design D11, S18)
  QR_REVOKED: 'qr_revoked',
  // add-product-lines — Part 4 §11 · Part 6 §12 · API-ERR-02 (task 1.4 — design D11; texts proposed in the pull request, PL10 ★)
  QUANTITY_NOT_ALLOWED: 'quantity_not_allowed',
  // add-website-management — Part 8 §16 · API-ERR-02 · P8-RULE-12 · P8.WEB.04 – 08 (task 1.4)
  RANGE_TOO_LONG: 'range_too_long',
  // add-foundation-auth-access — API-ERR-02 · Part 1 §11b · D4 (task 1.3)
  RATE_LIMITED: 'rate_limited',
  // add-stock-levels-usage — Part 6 §12 · API-ERR-02 · P6-RULE-03 · P6.STK.05 / 07 (task 1.4)
  REASON_INACTIVE: 'reason_inactive',
  // add-finance-master-lists — API-ERR-02
  REASON_IN_USE: 'reason_in_use',
  // add-product-lines — Part 4 §11 · Part 6 §12 · API-ERR-02 (task 1.4 — design D11; texts proposed in the pull request, PL10 ★) · P6.RSN.04 · P1.SET.03 / 04
  REASON_IN_USE_BY_SETTING: 'reason_in_use_by_setting',
  // add-booking-reschedule-cancel — Part 3 §9 · API-ERR-02 · P3-RULE-07 (task 1.3 — design D12; texts proposed in the pull request, S18)
  REASON_NOT_ALLOWED: 'reason_not_allowed',
  // add-repo-scaffold · add-shared-ui-components — API-ERR-02 · CG-ERR-03 (design D6)
  REASON_REQUIRED: 'reason_required',
  // add-cash-outs-returns — Part 7 §12 · API-ERR-02 (task 1.4); P7-RULE-09 – 11
  REASON_TYPE_CHANGE: 'reason_type_change',
  // add-receivables — Part 5 §16 · API-ERR-02 · P5-RULE-11 (task 1.3)
  RECEIVABLE_IN_USE: 'receivable_in_use',
  // add-stock-transfers — API-ERR-02 · Part 6 §12 · P6-RULE-09 (task 1.3)
  RECEIVER_NOT_AT_BRANCH: 'receiver_not_at_branch',
  // add-attendance-records — Part 5 §16 · P5.ATR.04 / 05 / 06 (task 1.4; text: design D11, S18)
  RECORD_VOIDED: 'record_voided',
  // add-walkin-visit-checkout — API-ERR-02 · Part 4 §11 (task 2.12)
  REFERENCE_FORMAT: 'reference_format',
  // add-walkin-visit-checkout — API-ERR-02 · Part 4 §11 (task 2.12)
  REFERENCE_REQUIRED: 'reference_required',
  // add-refunds — Part 4 §11 · P4.RFD.02 (D6)
  REFUND_EXCEEDS_REMAINING: 'refund_exceeds_remaining',
  // add-receivables — Part 5 §16 · API-ERR-02 · P5-RULE-11 (task 1.3)
  REPAYMENT_EXCEEDS_BALANCE: 'repayment_exceeds_balance',
  // add-reports-sales — Part 8 §16 · API-ERR-02 (task 1.6): a report statement over 15 s → 422.
  REPORT_TIMEOUT: 'report_timeout',
  // add-backup-restore — API-ERR-02 · P8-RULE-10 · P8.BAK.03
  RESTORE_PENDING: 'restore_pending',
  // add-cash-outs-returns — Part 7 §12 · API-ERR-02 (task 1.4); P7-RULE-09 – 11
  RETURN_EXCEEDS_OUTSTANDING: 'return_exceeds_outstanding',
  // add-role-permission-matrix — Part 1 §11b · API-ERR-02 · P1.RL.06 · P1-RULE-09 (task 1.1; 409 with context.active_assignments)
  ROLE_IN_USE: 'role_in_use',
  // add-stock-transfers — API-ERR-02 · Part 6 §12 · P6-RULE-09 (task 1.3)
  SAME_BRANCH: 'same_branch',
  // add-schedule-patterns — Part 2 §13b · API-ERR-02 · D-SCH-02 (task 2.2)
  SEGMENT_OVERLAP: 'segment_overlap',
  // add-schedule-patterns — Part 2 §13b · API-ERR-02 · D-SCH-02 (task 2.2)
  SELF_ACTION: 'self_action',
  // add-discount-requests — Part 4 §11 · API-ERR-02 · P4-RULE-08 · owner B7 b (task 1.1; 422)
  SELF_APPROVAL: 'self_approval',
  // add-receivables — Part 5 §16 · API-ERR-02 · P5-RULE-11 (task 1.3)
  SELF_ISSUE: 'self_issue',
  // add-walkin-visit-checkout — API-ERR-02 · Part 4 §11 (task 2.12)
  SERVICE_INACTIVE: 'service_inactive',
  // add-walkin-visit-checkout — API-ERR-02 · Part 4 §11 (task 2.12)
  SERVICE_REQUIRED: 'service_required',
  // add-product-lines — Part 4 §11 · Part 6 §12 · API-ERR-02 (task 1.4 — design D11; texts proposed in the pull request, PL10 ★)
  SERVICE_REQUIRES_VISIT: 'service_requires_visit',
  // add-foundation-auth-access — API-ERR-02 · Part 1 §11b · D4 (task 1.3)
  SESSION_REVOKED: 'session_revoked',
  // add-settings-store — API-ERR-02 · Part 1 §11b · P1-RULE-08 · API-AUTH-06 (task 1.8)
  SETTING_SCOPE: 'setting_scope',
  // add-salaries-pay-tab — API-ERR-02
  SHARES_INVALID: 'shares_invalid',
  // add-schedule-patterns — D-SCH-02 · Part 2 §13b · design D4 (409 from schedule_shifts_no_overlap; text S18)
  SHIFT_OVERLAP: 'shift_overlap',
  // add-staff-booking — API-ERR-02 · Part 3 §9 · P3-RULE-04 #6 · AD-CAL-05 (task 2.2; AD wording "This time was just taken", the rest proposed in the pull request, S18)
  SLOT_TAKEN: 'slot_taken',
  // add-booking-noshow — Part 3 §9 · P3.BKG.10 · D-BKG-17 (task 2.1; 422, texts of design D9 proposed in the pull request, S18)
  SNOOZE_LIMIT: 'snooze_limit',
  // add-purchases — Part 6 §12 · P6-RULE-08 · P6.SUP.06 (task 1.3; an INACTIVE or archived supplier on a purchase; texts proposed for the owner, PU11)
  SUPPLIER_INACTIVE: 'supplier_inactive',
  // add-finance-master-lists — API-ERR-02
  SYSTEM_CATEGORY_NOT_ALLOWED: 'system_category_not_allowed',
  // add-booking-cancel-reasons — Part 3 §9 · API-ERR-02 · D-BKG-17 · P3.CRS.03 / 04 (task 2.2)
  SYSTEM_ROW: 'system_row',
  // add-cash-outs-returns — Part 7 §12 · API-ERR-02 (task 1.4); P7-RULE-09 – 11
  TAKER_REQUIRED: 'taker_required',
  // add-commission-plans — API-ERR-02 (A1, #153; main carries no spec cite for these codes)
  TIERS_INVALID: 'tiers_invalid',
  // add-website-management — Part 8 §16 · API-ERR-02 · P8-RULE-12 · P8.WEB.04 – 08 (task 1.4)
  TIMES_NOT_ALLOWED: 'times_not_allowed',
  // add-website-management — Part 8 §16 · API-ERR-02 · P8-RULE-12 · P8.WEB.04 – 08 (task 1.4)
  TIMES_REQUIRED: 'times_required',
  // add-attendance-clock — API-ERR-02 · Part 5 §16 · P5-RULE-13 / 17 (task 1.3; texts: design D11, S18)
  TOO_FAR: 'too_far',
  // add-public-booking-modal — API-ERR-02 · Part 3 §9 · owner PB2 / PB7 (task 1.3; 422; text proposed in the pull request, S18)
  TOO_MANY_SERVICES: 'too_many_services',
  // add-walkin-visit-checkout — API-ERR-02 · Part 4 §11 (task 2.12)
  TOTAL_CHANGED: 'total_changed',
  // add-booking-visit-start — API-ERR-02 · Part 4 §11 · P4.SAL.06 · P4-RULE-04 (task 1.2)
  TRANSPORT_LINE_LOCKED: 'transport_line_locked',
  // add-foundation-auth-access — API-ERR-02 · Part 1 §11b · D4 (task 1.3)
  UNAUTHENTICATED: 'unauthenticated',
  // add-walkin-visit-checkout — API-ERR-02 · Part 4 §11 (task 2.12)
  UNPAID_VISIT_OPEN: 'unpaid_visit_open',
  // add-cash-outs-returns — Part 7 §12 · API-ERR-02 (task 1.4); P7-RULE-09 – 11
  USE_CANCEL: 'use_cancel',
  // add-service-catalogue — Part 2 §13b · API-ERR-02 · P2.CAT.04 · P2-RULE-02 (task 2.2)
  USE_OPTIONS_ENDPOINT: 'use_options_endpoint',
  // add-product-lines — Part 4 §11 · Part 6 §12 · API-ERR-02 (task 1.4 — design D11; texts proposed in the pull request, PL10 ★)
  USE_VISIT_INCOMPLETE: 'use_visit_incomplete',
  // add-repo-scaffold · add-shared-ui-components — API-ERR-02 · CG-ERR-03 (design D6)
  VALIDATION: 'validation',
  // add-service-prices — Part 2 §13b · API-ERR-02 · P2-RULE-04 (task 2.2; texts proposed for the owner, S18)
  VARIANT_NOT_OF_SERVICE: 'variant_not_of_service',
  // add-walkin-visit-checkout — API-ERR-02 · Part 4 §11 (task 2.12)
  VARIANT_REQUIRED: 'variant_required',
  // add-daily-closing — Part 7 §12 · API-ERR-02 (task 1.4; placeholder texts)
  VERIFICATION_NOT_REQUIRED: 'verification_not_required',
  // add-walkin-visit-checkout — API-ERR-02 · Part 4 §11 (task 2.12)
  VISIT_NOT_COMPLETED: 'visit_not_completed',
  // add-company-profile — API-ERR-02 · Part 1 v1.7 §11b · API-IDEM-04 · API-SHAPE-05 (design D10)
  ZAWGYI_TEXT: 'zawgyi_text',
} as const;

export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

/**
 * `warnings[].code` of a write that succeeded (API-ERR-04 · `Warning` of OpenAPI): never a refusal. The
 * list grows with each change that returns one; `params` are named in the route's spec.
 */
export const WarningCode = {
  // add-booking-visit-start — Part 4 P4-RULE-05 (task 1.3): the booked price kept at START from a booking;
  // `params { sale_item_id, booked_amount, performer_amount }`.
  BOOKED_PRICE_KEPT: 'booked_price_kept',
  // add-cash-outs-returns — Part 7 §12 · P7-RULE-11: a return against a cash out already charged to expense wrote a
  // reversal; `params { expense_id }` of the reversal.
  CHARGED_TO_EXPENSE: 'charged_to_expense',
  // add-booking-visit-start — Part 4 P4-RULE-05 (task 1.3): the performer's lower price used; same `params`.
  PERFORMER_PRICE_LOWER: 'performer_price_lower',
  // add-expenses-incomes — Part 7 §12 (task 1.4): the expense or income date is in an earlier month than
  // today, so that month's P&L changes; `params { date }` (P7-RULE-15, P7-RULE-16).
  PREVIOUS_MONTH_PNL: 'previous_month_pnl',
  // add-staff-booking — Part 3 §4 P3-RULE-04 #9 · AD-BKG-06 (task 2.2): the customer has another BOOKED booking from now
  // on; `params { starts_at }` of the earliest. An info note, never a block (D-BKG-09).
  CUSTOMER_HAS_UPCOMING_BOOKING: 'customer_has_upcoming_booking',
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
  // add-role-permission-matrix — Part 1 §11b · P1.RL.02 / 05: a code that is no non-archived permission (params.codes; task 1.1).
  PERMISSION_UNKNOWN: 'permission_unknown',
} as const;

export type FieldIssueCode = (typeof FieldIssueCode)[keyof typeof FieldIssueCode];

/** Message keys the client shows that the API never returns (API-ERR-03 v1.6). */
export const ClientMessageCode = {
  REQUIRED: 'required',
  DATE_INVALID: 'date_invalid',
  UNKNOWN: 'unknown',
} as const;

export type ClientMessageCode = (typeof ClientMessageCode)[keyof typeof ClientMessageCode];
