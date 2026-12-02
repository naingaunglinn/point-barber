import { z } from 'zod';

import { ErrorCode } from '../constants/error-codes.js';
import { PurchaseStatus } from '../constants/status.js';
import { CATALOGUE_CODE_PREFIX } from './catalogue-code.js';
import { listQuerySchema } from './list-query.js';
import { warningSchema } from './sales.js';
import { codeOf, repeated, userRefSchema, wireAmount, wireDate, wireDateTime } from './wire.js';

// add-purchases — the eight purchase endpoints' shapes and the supplier picker's (API Part 6 v1.2 §14 · OpenAPI
// Part 6 `PurchaseItemInput` / `PurchaseCreate` / `PurchaseUpdate` / `PurchaseItemsReplace` / `PurchasePost` /
// `PurchaseCancel` / `Purchase` / `PurchaseListItem` / `SupplierPick` · design D4 · task 1.4). A failed bound is
// the Zod issue name (API-ERR-03); request schemas are plain z.object, so an unknown member is stripped
// (CG-API-03). Zawgyi text is a service check (400 `zawgyi_text`), and so is a blank cancel reason (400
// `reason_required`).

/** The bounds of Part 6 §14 and the DB columns. */
export const PurchaseLimits = {
  /** `quantity`: whole pieces (D-STK-01), 1 – 100,000. */
  QUANTITY_MAX: 100_000,
  INVOICE_MAX: 100,
  NOTES_MAX: 2_000,
  CANCEL_REASON_MAX: 1_000,
  SEARCH_MAX: 100,
} as const;

/** The largest whole number the wire carries (API-DATA-02 — a JSON integer): a line or purchase total above it is 400. */
const WIRE_MAX = BigInt(Number.MAX_SAFE_INTEGER);

export const PURCHASE_SORTS = ['-purchased_at', 'purchased_at', '-created_at'] as const;
export type PurchaseSort = (typeof PURCHASE_SORTS)[number];

/** A free text: trimmed, at most `max` characters, blank stored as null (D-DB-04). */
const text = (max: number) =>
  z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? null : value),
    z.string().trim().max(max).nullable(),
  );

// ———— requests ————

/** One line of a create / replace body; `id` names an existing draft line of a replace (D5). */
export const purchaseItemInputSchema = z.object({
  id: z.uuid().nullish(),
  branch_id: z.uuid(),
  product_id: z.uuid(),
  quantity: z.int().min(1).max(PurchaseLimits.QUANTITY_MAX),
  unit_cost_amount: wireAmount,
});
export type PurchaseItemInput = z.infer<typeof purchaseItemInputSchema>;

/**
 * Reading 7 of the proposal: `quantity × unit cost` of a line and Σ of the lines are computed with `BigInt`; a value
 * above the wire's largest whole number is 400 `validation` at the line's `unit_cost_amount`.
 */
function wireLimit(ctx: z.core.ParsePayload<{ items: PurchaseItemInput[] }>): void {
  let sum = 0n;
  ctx.value.items.forEach((item, index) => {
    const line = BigInt(item.quantity) * BigInt(item.unit_cost_amount);
    sum += line;
    if (line > WIRE_MAX || sum > WIRE_MAX) {
      ctx.issues.push({
        code: 'too_big',
        origin: 'number',
        maximum: Number.MAX_SAFE_INTEGER,
        inclusive: true,
        input: item.unit_cost_amount,
        path: ['items', index, 'unit_cost_amount'],
      });
      sum = 0n;
    }
  });
}

const items = z.array(purchaseItemInputSchema).min(1);

/** P6.PUR.02 body: ≥ 1 line; the supplier, the invoice reference and the notes are optional. */
export const purchaseCreateSchema = z
  .object({
    supplier_id: z.uuid().nullable().optional(),
    invoice_reference: text(PurchaseLimits.INVOICE_MAX).optional(),
    purchased_at: wireDateTime,
    notes: text(PurchaseLimits.NOTES_MAX).optional(),
    items,
  })
  .check(wireLimit);
export type PurchaseCreate = z.infer<typeof purchaseCreateSchema>;

/** P6.PUR.04 body: the four header members are optional; `expected_updated_at` is required (API-IDEM-04). */
export const purchaseUpdateSchema = z.object({
  supplier_id: z.uuid().nullable().optional(),
  invoice_reference: text(PurchaseLimits.INVOICE_MAX).optional(),
  purchased_at: wireDateTime.optional(),
  notes: text(PurchaseLimits.NOTES_MAX).optional(),
  expected_updated_at: wireDateTime,
});
export type PurchaseUpdate = z.infer<typeof purchaseUpdateSchema>;

/** P6.PUR.05 body. */
export const purchaseItemsReplaceSchema = z
  .object({ items, expected_updated_at: wireDateTime })
  .check(wireLimit);
export type PurchaseItemsReplace = z.infer<typeof purchaseItemsReplaceSchema>;

/** P6.PUR.07 body: the total the Admin saw and the version he read (owner D3). */
export const purchasePostSchema = z.object({
  expected_total_amount: wireAmount,
  expected_updated_at: wireDateTime,
});
export type PurchasePost = z.infer<typeof purchasePostSchema>;

/** P6.PUR.08 body: the reason is trimmed; a blank one is the service's 400 `reason_required`. */
export const purchaseCancelSchema = z.object({
  reason: z.string().trim().max(PurchaseLimits.CANCEL_REASON_MAX),
});
export type PurchaseCancel = z.infer<typeof purchaseCancelSchema>;

const statuses = repeated(z.string().regex(/^\d+$/).transform(Number).pipe(codeOf(PurchaseStatus)));

/** P6.PUR.01 query: `status` default (service) 1, 2; `limit` 1 – 100, default 25; `to` before `from` is 400. */
export const purchaseListQuerySchema = listQuerySchema
  .extend({
    status: statuses.optional(),
    branch_id: z.uuid().optional(),
    supplier_id: z.uuid().optional(),
    from: wireDate.optional(),
    to: wireDate.optional(),
    q: z.string().trim().max(PurchaseLimits.SEARCH_MAX).optional(),
    post_requested: z
      .enum(['true', 'false'])
      .transform((value) => value === 'true')
      .optional(),
    sort: z.enum(PURCHASE_SORTS).default('-purchased_at'),
  })
  .check((ctx) => {
    const { from, to } = ctx.value;
    if (from !== undefined && to !== undefined && to < from) {
      ctx.issues.push({
        code: 'custom',
        message: `${CATALOGUE_CODE_PREFIX}${ErrorCode.END_BEFORE_START}`,
        path: ['to'],
        input: to,
      });
    }
  });
export type PurchaseListQuery = z.infer<typeof purchaseListQuerySchema>;

/** P6.SUP.02 query: the name search (case-insensitive, anywhere in the name). */
export const supplierPickerQuerySchema = z.object({ q: z.string().trim().optional() });
export type SupplierPickerQuery = z.infer<typeof supplierPickerQuerySchema>;

// ———— responses ————

/** OpenAPI `SupplierPick` — the supplier picker's row and the supplier of a purchase. */
export const supplierPickSchema = z.strictObject({ id: z.uuid(), name: z.string() });
export type SupplierPick = z.infer<typeof supplierPickSchema>;

const productSchema = z.strictObject({
  id: z.uuid(),
  name_mm: z.string(),
  name_en: z.string().nullable(),
  sku: z.string().nullable(),
  is_sellable: z.boolean(),
  category_id: z.uuid(),
});

/** OpenAPI `PurchaseItem` — `line_total_amount` = quantity × unit cost. */
export const purchaseItemSchema = z.strictObject({
  id: z.uuid(),
  branch_id: z.uuid(),
  product: productSchema,
  quantity: z.int(),
  unit_cost_amount: wireAmount,
  line_total_amount: wireAmount,
});
export type PurchaseItem = z.infer<typeof purchaseItemSchema>;

/** OpenAPI `PurchaseBranchTotal` — `expense_id` is the branch's source-4 expense once POSTED (null for a 0 subtotal). */
export const purchaseBranchTotalSchema = z.strictObject({
  branch_id: z.uuid(),
  line_count: z.int(),
  quantity: z.int(),
  amount: wireAmount,
  expense_id: z.uuid().nullable().optional(),
});
export type PurchaseBranchTotal = z.infer<typeof purchaseBranchTotalSchema>;

/** OpenAPI `Purchase`. */
export const purchaseSchema = z.strictObject({
  id: z.uuid(),
  status: codeOf(PurchaseStatus),
  supplier: supplierPickSchema.nullable().optional(),
  invoice_reference: z.string().nullable().optional(),
  purchased_at: wireDateTime,
  business_date: wireDate,
  notes: z.string().nullable().optional(),
  items: z.array(purchaseItemSchema),
  totals_by_branch: z.array(purchaseBranchTotalSchema),
  other_branches: z.array(z.strictObject({ branch_id: z.uuid(), line_count: z.int() })),
  partial_view: z.boolean(),
  total_amount: wireAmount.nullable().optional(),
  created_by: userRefSchema,
  created_at: wireDateTime,
  post_requested: z.strictObject({ at: wireDateTime, by: userRefSchema }).nullable().optional(),
  posted_at: wireDateTime.nullable().optional(),
  posted_by: userRefSchema.nullable().optional(),
  cancelled_at: wireDateTime.nullable().optional(),
  actions: z.strictObject({
    can_edit: z.boolean(),
    can_request_post: z.boolean(),
    can_post: z.boolean(),
    can_cancel: z.boolean(),
  }),
  warnings: z.array(warningSchema),
  updated_at: wireDateTime,
});
export type Purchase = z.infer<typeof purchaseSchema>;

/** OpenAPI `PurchaseListItem`. */
export const purchaseListItemSchema = z.strictObject({
  id: z.uuid(),
  status: codeOf(PurchaseStatus),
  supplier: supplierPickSchema.nullable().optional(),
  invoice_reference: z.string().nullable().optional(),
  purchased_at: wireDateTime,
  business_date: wireDate,
  branch_ids: z.array(z.uuid()),
  line_count: z.int(),
  total_amount: wireAmount.nullable().optional(),
  partial_view: z.boolean(),
  created_by: userRefSchema,
  post_requested_at: wireDateTime.nullable().optional(),
  posted_at: wireDateTime.nullable().optional(),
});
export type PurchaseListItem = z.infer<typeof purchaseListItemSchema>;
