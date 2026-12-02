// Limits of the refund endpoints that the API and the app both read (add-refunds task 1.3 ·
// CG-ARCH-09): each with its source.

/** `refunds.reason` is 1 to 1,000 characters after trimming (OpenAPI `RefundCreate.reason` · DB `refunds_reason_chk`). */
export const REFUND_REASON_MAX = 1_000;

/** `refunds.external_reference` is at most 100 characters (OpenAPI `RefundCreate.external_reference`). */
export const REFUND_REFERENCE_MAX = 100;

/**
 * The most refunds one sale's read returns: a sale's refunds grow only by Admin actions and no source
 * gives a number (design D8). A longer result is a defect (500), never a cut list.
 */
export const SALE_REFUNDS_READ_MAX = 500;

/** `limit` of `GET /v1/refunds` is at most 100 (API-DATA-08 · API-LIM-03). */
export const REFUND_LIST_LIMIT_MAX = 100;

/** `limit` of `GET /v1/refunds` defaults to 25 (API-DATA-08 · API-LIM-03). */
export const REFUND_LIST_LIMIT_DEFAULT = 25;

/** `q` of `GET /v1/refunds`: a receipt number as typed, 1 to 40 characters (as P4.RCP.03 reads one). */
export const REFUND_QUERY_MAX = 40;
