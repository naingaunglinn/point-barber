import { z } from 'zod';

import { ADJUSTMENT_REASON_MAX, ADJUSTMENT_REFERENCE_MAX } from '../constants/sale-adjustments.js';
import { SaleAdjustmentType } from '../constants/status.js';
import { codeOf, wirePositiveAmount } from './wire.js';

// add-sale-adjustments tasks 1.4 / 1.5 — the four request bodies, one per schema of point-sdd
// docs/api/openapi/part4-visits-sales-payments.yaml: `AdjustmentCreate` (P4.ADJ.01),
// `CustomerCorrectionRequest` (P4.SAL.12), `DifferenceSaleRequest` (P4.SAL.13) and the body of
// `paymentReferenceCorrect` (P4.PAY.07). A blank `reason` passes here: it is the service's 400
// `reason_required` (API-DATA-11 · reasonText of sales.ts), and more than 1,000 characters is a
// `validation` error on `reason`.

/** Free text of at most 1,000 characters after trimming; blank is checked by the service. */
const reasonText = z.string().trim().max(ADJUSTMENT_REASON_MAX);

/** The members each type carries and the members it must not (DB `sale_adjustments_type_refs_chk`). */
type Member = 'payment_id' | 'sale_item_id' | 'new_payment_method_id' | 'new_employee_id';
const MEMBERS: readonly Member[] = [
  'payment_id',
  'sale_item_id',
  'new_payment_method_id',
  'new_employee_id',
];
const REQUIRED: Record<number, readonly Member[]> = {
  [SaleAdjustmentType.PAYMENT_METHOD]: ['payment_id', 'new_payment_method_id'],
  [SaleAdjustmentType.PERFORMER]: ['sale_item_id', 'new_employee_id'],
  [SaleAdjustmentType.COLLECTED_BY]: ['payment_id', 'new_employee_id'],
  [SaleAdjustmentType.OTHER]: [],
};

/**
 * P4.ADJ.01 body — a closed object (an `amount` is refused, never stripped: the refunds spec "An
 * amount is not a member"). A member of another type, or a missing one, names itself in `errors[]`;
 * a `null` counts as absent, as the OpenAPI schema allows it.
 */
export const saleAdjustmentCreateSchema = z
  .strictObject({
    adjustment_type: codeOf(SaleAdjustmentType),
    payment_id: z.uuid().nullish(),
    sale_item_id: z.uuid().nullish(),
    new_payment_method_id: z.uuid().nullish(),
    new_employee_id: z.uuid().nullish(),
    // Only type 1 to a reference method uses it; the service checks the need, trims and normalises.
    external_reference: z.string().max(ADJUSTMENT_REFERENCE_MAX).nullish(),
    reason: reasonText,
  })
  .check((ctx) => {
    const { value } = ctx;
    const required = REQUIRED[value.adjustment_type] ?? [];
    const foreign = (member: Member | 'external_reference') =>
      value[member] !== null && value[member] !== undefined;
    for (const member of MEMBERS) {
      const present = foreign(member);
      if (required.includes(member) === present) continue;
      ctx.issues.push({
        code: 'custom',
        path: [member],
        message: present ? 'not a member of this type' : 'a member of this type',
        input: value[member],
      });
    }
    if (
      value.adjustment_type !== SaleAdjustmentType.PAYMENT_METHOD &&
      foreign('external_reference')
    ) {
      ctx.issues.push({
        code: 'custom',
        path: ['external_reference'],
        message: 'not a member of this type',
        input: value.external_reference,
      });
    }
  });

/** P4.SAL.12 body: `phone: null` detaches; a blank phone is the service's 400 `phone_invalid`. */
export const customerCorrectionSchema = z.object({
  phone: z.string().max(50).nullable(),
  name: z.string().max(255).nullish(),
  reason: reasonText,
});

/** P4.SAL.13 body: whole kyats of at least 1 (D-PLT-04); a line of another sale is the service's. */
export const differenceSaleSchema = z.object({
  sale_item_id: z.uuid(),
  amount: wirePositiveAmount,
  reason: reasonText,
});

/** P4.PAY.07 body: the corrected reference, trimmed (the service normalises its digits). */
export const referenceCorrectionSchema = z.object({
  external_reference: z.string().trim().min(1).max(ADJUSTMENT_REFERENCE_MAX),
  reason: reasonText,
});

export type SaleAdjustmentCreate = z.infer<typeof saleAdjustmentCreateSchema>;
export type CustomerCorrection = z.infer<typeof customerCorrectionSchema>;
export type DifferenceSaleRequest = z.infer<typeof differenceSaleSchema>;
export type ReferenceCorrection = z.infer<typeof referenceCorrectionSchema>;
