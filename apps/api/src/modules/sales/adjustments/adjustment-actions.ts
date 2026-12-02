// The audit action names of add-sale-adjustments, exported beside PAYMENT_ADD (design D10 ·
// P4-RULE-21 · CG-ARCH-09); `@Audited({ actions: [...] })` names them.

/** P4.ADJ.01 — an adjustment of a FINISHED sale. */
export const ADJUSTMENT_CREATE = 'sale.adjust';
/** P4.SAL.12 — the customer attached, replaced or detached after FINISH. */
export const SALE_CUSTOMER_SET = 'sale.customer_set';
/** P4.SAL.13 — a difference sale created from a FINISHED sale. */
export const SALE_DIFFERENCE_CREATE = 'sale.difference_create';
/** P4.PAY.07 — a mistyped KBZPay reference corrected. */
export const PAYMENT_REFERENCE_CORRECT = 'payment.reference_correct';
