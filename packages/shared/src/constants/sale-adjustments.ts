// Limits and names of add-sale-adjustments fixed in code, each with its source (CG-ARCH-09 ·
// P4-RULE-21). They are code, not settings: no source gives a number, so the design names one.

/** The most ledger rows one sale's read returns, `take` is this + 1 (design D5 · CG-PERF-02). */
export const SALE_ADJUSTMENTS_READ_MAX = 500;

/** The most sale ids one `EffectiveSale.ofMany` call takes; more is a programming error (design D5). */
export const EFFECTIVE_SALES_BATCH_MAX = 500;

/** The most ledger rows one `ofMany` call reads, `take` is this + 1; more answers 500 (design D5). */
export const EFFECTIVE_LEDGER_ROWS_MAX = 5_000;

/** `AdjustmentCreate.reason` `maxLength` (OpenAPI Part 4 · P4.ADJ.01 · API-DATA-11). */
export const ADJUSTMENT_REASON_MAX = 1_000;

/** `AdjustmentCreate.external_reference` `maxLength` (OpenAPI Part 4 · P4.ADJ.01 · P4.PAY.07). */
export const ADJUSTMENT_REFERENCE_MAX = 100;

/** The start of the `reason` of the type 9 row that links a difference sale (P4-RULE-12 · design D8). */
export const DIFFERENCE_LINK_TOKEN = 'difference_sale:';
