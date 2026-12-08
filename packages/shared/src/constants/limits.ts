// Limits fixed in code that the API and the app both read (API-LIM-03 "fixed limits" · CG-ARCH-09):
// code, not a setting and not an environment variable.

/** Export files are kept this long, then `exports.purge` removes them (D-DAT-02 · P8-RULE-08 · add-jobs-panel D5). */
export const EXPORT_FILE_RETENTION_HOURS = 24;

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

// add-realtime-gateway task 1.6 — the socket's fixed numbers (ADR-008 · API-RT-01 · design D12 · CG-ARCH-09).

/** Sockets one session may hold; the 11th evicts the oldest (RT-2 = A, owner, point-sdd #40 comment 6968171265). */
export const MAX_SOCKETS_PER_SESSION = 10;
/** Bytes of one message the server accepts; the client sends only `auth` (RT-3 = A, owner, point-sdd #40 comment 6968171265). */
export const RT_MAX_MESSAGE_BYTES = 1_024;
/** The first reconnect delay, milliseconds (RT-4 ★ · ADR-008 "exponential back-off"). */
export const RT_RECONNECT_DELAY_MS = 1_000;
/** The longest reconnect delay, milliseconds (RT-4 ★). */
export const RT_RECONNECT_DELAY_MAX_MS = 30_000;
/** The random spread of a reconnect delay, ±50 % (RT-4 ★). */
export const RT_RECONNECT_RANDOMIZATION = 0.5;
/** `visit.*` / `sale.*` of one branch leave at most once per this many milliseconds (ADR-008 · RT-1 ★). */
export const RT_COALESCE_MS = 1_000;
/** The refetch safety net runs this often while the page is visible, milliseconds (ADR-008 · API-RT-02). */
export const RT_SAFETY_NET_MS = 300_000;

// add-pnl task 1.3 — the P&L's fixed numbers (ADR-015 item 2 · API Part 7 P7.PNL.02 · CG-ARCH-09). The 15 s
// statement limit is `REPORT_STATEMENT_TIMEOUT_MS` of `reports/constants.ts` (ADR-015 item 1 · Part 8 §17), which the P&L
// reuses as it is.

/** The trend covers at most this many whole months, `from_month` included (422 `range_too_long` above — ADR-015 item 2). */
export const PNL_TREND_MAX_MONTHS = 12;
/** `branch_id` of a P&L request holds at most this many ids: a defence bound, not a business limit (design D7). */
export const PNL_BRANCH_IDS_MAX = 50;

// add-public-booking-modal task 1.3 — the fixed limits of the website booking (design D3 · CG-ARCH-09 ·
// CG-PERF-02 · CG-API-03).

/**
 * The schema bound of every list the website sends: `items` of the create, the quote and #64's reschedule, the
 * repeatable `item` and `employee_id` of the lookups (owner PB7 ★). More answers 400 `validation`.
 */
export const PUBLIC_ARRAY_MAX = 100;
/** The `take` of each query of the booking options (categories, services, variant cells, barbers); a capped read logs `warn`. */
export const PUBLIC_OPTIONS_MAX_ROWS = 1_000;
