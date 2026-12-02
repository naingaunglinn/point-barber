// The fixed numbers of the report layer (add-reports-sales design D2 · D3 · D5 · ADR-015 decisions 2 and 7 ·
// CG-ARCH-09): named constants, not settings.

/** The most business dates one report covers, counted inclusively (ADR-015 decision 2 · reading 2). */
export const REPORT_MAX_DAYS = 366;

/** The most months report ⑥ shows after the range is snapped to whole months (P8-RULE-14 · reading 3). */
export const REPORT_MAX_MONTHS = 12;

/** One report statement is cancelled after this many milliseconds → 422 `report_timeout` (ADR-015 decision 1). */
export const REPORT_STATEMENT_TIMEOUT_MS = 15_000;

/** A breakdown above this many rows is an internal error, never a cut list (design D5). */
export const REPORT_BREAKDOWN_MAX_ROWS = 1_000;

/** A detail page holds at most this many rows (P8-RULE-14 · API-DATA-08). */
export const REPORT_PAGE_LIMIT_MAX = 100;
export const REPORT_PAGE_LIMIT_DEFAULT = 25;
