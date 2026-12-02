import { z } from 'zod';

import { SaleStatus } from '../constants/status.js';

import { listQuerySchema } from './list-query.js';
import { paymentSchema } from './sales.js';
import { codeOf, repeated, wireDate } from './wire.js';

// add-daily-closing task 1.6 — P4.PAY.01, the payments list (API Part 4 §8 · OpenAPI Part 4
// `PaymentListItem` and the `paymentList` parameters). The query is a plain z.object: an unknown member
// is stripped, never refused (CG-API-03).

const flag = z.stringbool({ truthy: ['true'], falsy: ['false'] });

/**
 * Filters (spec "Filters use the effective method …"): `from` / `to` are sale business dates; a
 * non-uuid id or a `from` after `to` is 400 `validation` (the issue sits on `from`); `sale_status` is
 * repeatable and defaults to FINISHED; `limit` 1 – 100 (default 25) comes from `listQuerySchema`.
 */
export const paymentListQuerySchema = listQuerySchema
  .extend({
    branch_id: z.uuid().optional(),
    from: wireDate.optional(),
    to: wireDate.optional(),
    payment_method_id: z.uuid().optional(),
    verified: flag.optional(),
    requires_verification: flag.optional(),
    collected_by_employee_id: z.uuid().optional(),
    include_voided: flag.default(false),
    sale_status: repeated(
      z.string().regex(/^\d+$/).transform(Number).pipe(codeOf(SaleStatus)),
    ).default([SaleStatus.FINISHED]),
    q: z.string().optional(),
  })
  .superRefine((query, ctx) => {
    if (query.from !== undefined && query.to !== undefined && query.from > query.to) {
      ctx.addIssue({
        code: 'invalid_value',
        values: [query.to],
        input: query.from,
        path: ['from'],
      });
    }
  });

/** `PaymentListItem` — the `Payment` members plus the sale's branch, receipt number, status and date. */
export const paymentListItemSchema = paymentSchema.extend({
  branch_id: z.uuid(),
  receipt_number: z.string().nullable().optional(),
  sale_status: codeOf(SaleStatus),
  sale_business_date: wireDate.nullable().optional(),
});

export type PaymentListQuery = z.infer<typeof paymentListQuerySchema>;
export type PaymentListItem = z.infer<typeof paymentListItemSchema>;
