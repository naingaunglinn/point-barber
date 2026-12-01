// Limits fixed in code that the API and the app both read (API-LIM-03 "fixed limits" · CG-ARCH-09):
// code, not a setting and not an environment variable.

/** Staff API requests one session may make in SESSION_REQUEST_WINDOW_SECONDS (API-LIM-03). */
export const SESSION_REQUEST_LIMIT = 600;
export const SESSION_REQUEST_WINDOW_SECONDS = 60;

/**
 * add-booking-cancel-reasons — the bound of every cancel-reason read (`take`, CG-PERF-02) and of a
 * reorder's `ids`; add-public-booking-modal's manage page reads the reasons with it too (its design D3).
 */
export const CANCEL_REASONS_MAX_ROWS = 100;

// add-expenses-incomes task 1.3 — the limits of the two hand-entered ledgers (design D3 · CG-ARCH-09).

/** OpenAPI Part 7 `ExpenseCreate.amount` / `IncomeCreate.amount`: 1 to 1,000,000,000 Ks. */
export const MONEY_ROW_AMOUNT_MAX = 1_000_000_000;
/** OpenAPI Part 7 `ExpenseCreate.description_mm` / `IncomeCreate.description_mm`: at most 2,000 characters. */
export const FINANCE_DESCRIPTION_MAX = 2_000;
/** OpenAPI Part 7 `ReasonBody.reason`: 1 to 1,000 characters after trimming (reject, delete). */
export const FINANCE_REASON_MAX = 1_000;
/** OpenAPI Part 7 `attachment_ids`: 1 to 10 files on one expense or income (P8-RULE-03). */
export const FINANCE_ATTACHMENTS_MAX = 10;

/**
 * add-finance-master-lists — the bound of a reorder's `ids` (CG-API-03): the same 1,000 as the API's
 * READ_ROW_CEILING, which no master list may pass (design D7); the service still checks the exact set.
 */
export const FINANCE_LISTS_MAX_ROWS = 1_000;

/**
 * add-service-eligibility — the most items one P2.ELG.02 set carries (CG-API-03): the cells of a branch's
 * matrix (employees × services), which the matrix read caps at the same ceiling as every unbounded-by-the-
 * spec read (READ_ROW_CEILING); each item takes a row lock inside the 30 s transaction.
 */
export const ELIGIBILITY_SET_MAX_ITEMS = 1_000;
