// The audit actions of the discount requests (API Part 4 §10 · P4-RULE-21 · add-discount-requests D1):
// named in the `@Audited` lists of the controllers; every write produces its row, a refusal none.
export const DISCOUNT_REQUEST_CREATE = 'discount_request.create';
export const DISCOUNT_REQUEST_CANCEL = 'discount_request.cancel';
export const DISCOUNT_REQUEST_REMOVE = 'discount_request.remove';
export const DISCOUNT_REQUEST_APPROVE = 'discount_request.approve';
export const DISCOUNT_REQUEST_REJECT = 'discount_request.reject';
