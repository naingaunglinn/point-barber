import { z } from 'zod';

import { REFUND_QUERY_MAX, REFUND_REASON_MAX, REFUND_REFERENCE_MAX } from '../constants/refunds.js';
import { RefundKind, SaleItemLineType } from '../constants/status.js';
import { listQuerySchema } from './list-query.js';
import { paymentMethodRefSchema, warningSchema } from './sales.js';
import {
  codeOf,
  employeeRefSchema,
  userRefSchema,
  wireAmount,
  wireDate,
  wireDateTime,
  wirePositiveAmount,
} from './wire.js';

// add-refunds tasks 1.5 – 1.6 — the request and response schemas of P4.RFD.01 – 03, one per schema of
// point-sdd docs/api/openapi/part4-visits-sales-payments.yaml (`RefundCreate`, `RefundItemCreate`,
// `Refund`, `RefundItem`, `RefundListItem`) with `RefundItemCreate.quantity` minimum 0 (RF-7: a
// price-only product refund — owner 19/Nov/2026, point-sdd #40 comment 6999872108, item 4). Money is a
// whole-kyat integer (D-PLT-04); a failed bound is the Zod issue name (API-ERR-03).

/** Blank after trimming is null: a blank reference is stored as null (P4-RULE-14). */
const blankAsNull = (value: unknown): unknown =>
  typeof value === 'string' && value.trim() === '' ? null : value;

/** `RefundItemCreate` — one line of a kind 1 refund; `quantity` 0 is a price-only refund (RF-7). */
export const refundItemCreateSchema = z.object({
  sale_item_id: z.uuid(),
  quantity: z.int().min(0).default(1),
  amount: wirePositiveAmount,
  back_to_stock: z.boolean().default(true),
});

/**
 * The members of `RefundCreate` as sent. `reason` is only bounded above here: a blank one is
 * `reason_required` (400, API-DATA-11), which the service answers, not a Zod issue.
 */
const refundCreateMembers = z.object({
  sale_id: z.uuid(),
  kind: codeOf(RefundKind),
  payment_method_id: z.uuid(),
  external_reference: z
    .preprocess(blankAsNull, z.string().trim().max(REFUND_REFERENCE_MAX).nullable())
    .optional(),
  reason: z.string().trim().max(REFUND_REASON_MAX),
  items: z.array(refundItemCreateSchema).optional(),
  amount: wirePositiveAmount.optional(),
});

/**
 * P4.RFD.02 body (`RefundCreate`). Kind 1 needs `items` (at least 1, one per line) and its `amount` is
 * dropped — the server sums the items; kind 2 needs `amount` and no items (a kind 2 request with
 * `items`, or without `amount`, is 400 `validation`). The result is one shape per kind.
 */
export const refundCreateSchema = refundCreateMembers
  .superRefine((body, ctx) => {
    if (body.kind === RefundKind.SALE_REFUND) {
      if (body.items === undefined || body.items.length === 0) {
        ctx.addIssue({
          code: 'too_small',
          origin: 'array',
          minimum: 1,
          inclusive: true,
          input: body.items,
          path: ['items'],
        });
        return;
      }
      const lines = body.items.map((item) => item.sale_item_id);
      if (new Set(lines).size !== lines.length) {
        ctx.addIssue({ code: 'custom', input: body.items, path: ['items'] });
      }
      return;
    }
    if (body.amount === undefined) {
      ctx.addIssue({
        code: 'invalid_type',
        expected: 'number',
        input: undefined,
        path: ['amount'],
      });
    }
    if (body.items !== undefined && body.items.length > 0) {
      ctx.addIssue({ code: 'custom', input: body.items, path: ['items'] });
    }
  })
  .transform((body) => {
    const common = {
      sale_id: body.sale_id,
      payment_method_id: body.payment_method_id,
      external_reference: body.external_reference ?? null,
      reason: body.reason,
    };
    return body.kind === RefundKind.SALE_REFUND
      ? { ...common, kind: RefundKind.SALE_REFUND, items: body.items ?? [] }
      : { ...common, kind: RefundKind.OVERPAYMENT_RETURN, amount: body.amount ?? 0 };
  });

/** P4.RFD.01 query: the filters of the list; `from` / `to` are refund business dates (owner F6). */
export const refundListQuerySchema = listQuerySchema
  .extend({
    branch_id: z.uuid().optional(),
    from: wireDate.optional(),
    to: wireDate.optional(),
    kind: z.string().regex(/^\d+$/).transform(Number).pipe(codeOf(RefundKind)).optional(),
    sale_id: z.uuid().optional(),
    q: z.string().trim().min(1).max(REFUND_QUERY_MAX).optional(),
  })
  .superRefine((query, ctx) => {
    if (query.from !== undefined && query.to !== undefined && query.from > query.to) {
      ctx.addIssue({ code: 'custom', input: query.from, path: ['from'] });
    }
  });

/** `RefundItem` — one refunded line; `quantity` 0 is a price-only refund of a product line. */
export const refundItemSchema = z.strictObject({
  id: z.uuid(),
  sale_item_id: z.uuid(),
  line_type: codeOf(SaleItemLineType),
  description_mm: z.string(),
  description_en: z.string().nullable(),
  performed_by: employeeRefSchema.nullable(),
  quantity: wireAmount,
  amount: wirePositiveAmount,
});

/** `RefundListItem` — a row of the list (P4.RFD.01). */
export const refundListItemSchema = z.strictObject({
  id: z.uuid(),
  sale_id: z.uuid(),
  original_receipt_number: z.string(),
  branch_id: z.uuid(),
  kind: codeOf(RefundKind),
  payment_method: paymentMethodRefSchema,
  amount: wirePositiveAmount,
  refund_receipt_number: z.string(),
  business_date: wireDate,
  refunded_at: wireDateTime,
  refunded_by: userRefSchema,
  automatic_change: z.boolean(),
});

/** `Refund` — the answer of P4.RFD.02 and P4.RFD.03: the refund with its items. */
export const refundSchema = z.strictObject({
  id: z.uuid(),
  sale_id: z.uuid(),
  original_receipt_number: z.string(),
  branch_id: z.uuid(),
  kind: codeOf(RefundKind),
  payment_method: paymentMethodRefSchema,
  amount: wirePositiveAmount,
  external_reference: z.string().nullable(),
  reason: z.string(),
  refund_receipt_number: z.string(),
  business_date: wireDate,
  refunded_at: wireDateTime,
  refunded_by: userRefSchema,
  automatic_change: z.boolean(),
  items: z.array(refundItemSchema),
  warnings: z.array(warningSchema),
  created_at: wireDateTime,
});

export type RefundItemCreate = z.infer<typeof refundItemCreateSchema>;
export type RefundCreate = z.infer<typeof refundCreateSchema>;
export type RefundListQuery = z.infer<typeof refundListQuerySchema>;
export type RefundItemDto = z.infer<typeof refundItemSchema>;
export type RefundListItemDto = z.infer<typeof refundListItemSchema>;
export type RefundDto = z.infer<typeof refundSchema>;
