import { z } from 'zod';

import { DiscountRequestStatus, DiscountType } from '../constants/status.js';

import { listQuerySchema } from './list-query.js';
import { codeOf, repeated, wireDate } from './wire.js';

// add-discount-requests — request bodies and the list query of P4.DRQ.01 / 02 / 05 / 06 (API Part 4 §5 ·
// OpenAPI Part 4 `DiscountRequestCreate`, `DiscountDecisionBody`). `DiscountRequest` itself is
// `discountRequestSchema` in sales.ts. Amounts are whole MMK JSON integers (API-DATA-02 · CG-MONEY-02):
// 2000.5 is `invalid_type`, 0 is `too_small`. A blank reason fails here as `too_small`; the controller
// answers it as 400 `reason_required` (P4.DRQ.02).

export const DiscountRequestLimits = { REASON_MAX: 1000, NOTE_MAX: 1000 } as const;

const reasonText = z.string().trim().min(1).max(DiscountRequestLimits.REASON_MAX);

/**
 * P4.DRQ.02 body. PERCENT (1) takes `discount_percent` 1 – 100 and no amount; AMOUNT (2) takes
 * `discount_amount` ≥ 1 and no percent. A missing value, or both values, fails on the member.
 */
export const discountRequestCreateSchema = z
  .object({
    discount_type: codeOf(DiscountType),
    discount_percent: z.int().min(1).max(100).nullish(),
    discount_amount: z.int().min(1).nullish(),
    reason: reasonText,
  })
  .superRefine((value, ctx) => {
    const percent = value.discount_percent ?? null;
    const amount = value.discount_amount ?? null;
    const [needed, other] =
      value.discount_type === DiscountType.PERCENT
        ? (['discount_percent', 'discount_amount'] as const)
        : (['discount_amount', 'discount_percent'] as const);
    const neededValue = needed === 'discount_percent' ? percent : amount;
    const otherValue = needed === 'discount_percent' ? amount : percent;
    if (neededValue === null) {
      ctx.addIssue({
        code: 'invalid_type',
        expected: 'number',
        input: undefined,
        path: [needed],
      });
    }
    if (otherValue !== null) {
      ctx.addIssue({ code: 'custom', input: otherValue, path: [other] });
    }
  });

/** P4.DRQ.05 / 06 body: an optional note, trimmed, at most 1,000 characters; blank becomes null. */
export const discountDecisionBodySchema = z.object({
  note: z
    .string()
    .trim()
    .max(DiscountRequestLimits.NOTE_MAX)
    .transform((note) => (note === '' ? null : note))
    .nullish(),
});

/** P4.DRQ.01 query: `status` repeatable, default PENDING; `from` / `to` are Myanmar dates. */
export const discountRequestListQuerySchema = listQuerySchema
  .extend({
    branch_id: z.uuid().optional(),
    status: repeated(
      z.string().regex(/^\d+$/).transform(Number).pipe(codeOf(DiscountRequestStatus)),
    ).default([DiscountRequestStatus.PENDING]),
    requested_by_user_id: z.uuid().optional(),
    from: wireDate.optional(),
    to: wireDate.optional(),
  })
  .superRefine((query, ctx) => {
    if (query.from !== undefined && query.to !== undefined && query.from > query.to) {
      ctx.addIssue({ code: 'custom', input: query.from, path: ['from'] });
    }
  });

export type DiscountRequestCreate = z.infer<typeof discountRequestCreateSchema>;
export type DiscountDecisionBody = z.infer<typeof discountDecisionBodySchema>;
export type DiscountRequestListQuery = z.infer<typeof discountRequestListQuerySchema>;
