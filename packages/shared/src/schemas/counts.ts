import { z } from 'zod';

import { ErrorCode } from '../constants/error-codes.js';
import { StockCountStatus } from '../constants/status.js';
import { CATALOGUE_CODE_PREFIX } from './catalogue-code.js';
import { listQuerySchema } from './list-query.js';
import { warningSchema } from './sales.js';
import { productRefSchema } from './stock.js';
import { codeOf, repeated, userRefSchema, wireDate, wireDateTime } from './wire.js';

// add-stock-counts — the eight count endpoints' shapes (API Part 6 v1.2 §14 · OpenAPI Part 6 `CountCreate` /
// `CountItemsUpdate` / `CountItemAdd` / `StockCount` / `StockCountListItem` / `CountReview` · design D5 · D6 ·
// D7 · D9 · D10 · task 1.4). A failed bound is the Zod issue name (API-ERR-03); request schemas are plain
// z.object, so an unknown member is stripped (CG-API-03). Zawgyi in a note, notes or a reason is a service check
// (400 `zawgyi_text`), not a schema one; so is a blank cancel reason (400 `reason_required`, not `validation`).

/** The bounds of Part 6 §14 and the DB columns. */
export const CountLimits = {
  /** `counted_quantity`: whole pieces (D-STK-01), 0 – 100,000 or null (not counted yet). */
  QUANTITY_MAX: 100_000,
  NOTES_MAX: 2_000,
  /** A line's note (`stock_count_items.note`). */
  NOTE_MAX: 500,
  CANCEL_REASON_MAX: 1_000,
} as const;

/** P6.CNT.06 `filter` (design D7): every line, the lines not counted yet, or the counted lines that differ. */
export const COUNT_REVIEW_FILTERS = ['all', 'uncounted', 'different'] as const;
export type CountReviewFilter = (typeof COUNT_REVIEW_FILTERS)[number];

/** A free text: trimmed, at most `max` characters, blank stored as null (D-DB-04). */
const text = (max: number) =>
  z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? null : value),
    z.string().trim().max(max).nullable(),
  );

/** `counted_quantity`: an integer 0 – 100,000, or null for "not counted yet". */
const countedQuantity = z.int().min(0).max(CountLimits.QUANTITY_MAX).nullable();

// ———— requests ————

/**
 * P6.CNT.02 body (OpenAPI `CountCreate`): `category_ids` omitted or empty = the whole branch (owner D8); a
 * repeated id is kept once (D5).
 */
export const countCreateSchema = z.object({
  branch_id: z.uuid(),
  category_ids: z
    .array(z.uuid())
    .transform((ids) => [...new Set(ids)])
    .optional(),
  notes: text(CountLimits.NOTES_MAX).optional(),
});
export type CountCreate = z.infer<typeof countCreateSchema>;

/**
 * One line of P6.CNT.04: `counted_quantity` is required (null = not counted); `adjustment_reason_id` and `note`
 * keep the stored value when omitted and clear it when null (CN4 — a recorded reading).
 */
export const countItemUpdateSchema = z.object({
  item_id: z.uuid(),
  counted_quantity: countedQuantity,
  adjustment_reason_id: z.uuid().nullable().optional(),
  note: text(CountLimits.NOTE_MAX).optional(),
});
export type CountItemUpdate = z.infer<typeof countItemUpdateSchema>;

/** P6.CNT.04 body (OpenAPI `CountItemsUpdate`): 1 … n lines. */
export const countItemsUpdateSchema = z.object({
  items: z.array(countItemUpdateSchema).min(1),
});
export type CountItemsUpdate = z.infer<typeof countItemsUpdateSchema>;

/** P6.CNT.05 body (OpenAPI `CountItemAdd`): a product found on the shelf, optionally already counted. */
export const countItemAddSchema = z.object({
  product_id: z.uuid(),
  counted_quantity: countedQuantity.optional(),
});
export type CountItemAdd = z.infer<typeof countItemAddSchema>;

/** P6.CNT.07 body: `expected_updated_at` is the stale check and is optional (design D8). */
export const countPostSchema = z.object({
  expected_updated_at: wireDateTime.optional(),
});
export type CountPost = z.infer<typeof countPostSchema>;

/** P6.CNT.08 body: the reason is trimmed; a blank one is the service's 400 `reason_required` (design D9). */
export const countCancelSchema = z.object({
  reason: z.string().trim().max(CountLimits.CANCEL_REASON_MAX),
});
export type CountCancel = z.infer<typeof countCancelSchema>;

const statuses = repeated(
  z.string().regex(/^\d+$/).transform(Number).pipe(codeOf(StockCountStatus)),
);

/**
 * P6.CNT.01 query: `status` repeatable, omitted = every status; `from` / `to` = the MMT date of `started_at`
 * (`to` before `from` → 400 `validation`, `end_before_start` at `to`); `limit` 1 – 100, default 25.
 */
export const countListQuerySchema = listQuerySchema
  .extend({
    branch_id: z.uuid().optional(),
    status: statuses.optional(),
    from: wireDate.optional(),
    to: wireDate.optional(),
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
export type CountListQuery = z.infer<typeof countListQuerySchema>;

/** P6.CNT.06 query: `filter` default `all`. */
export const countReviewQuerySchema = z.object({
  filter: z.enum(COUNT_REVIEW_FILTERS).default('all'),
});
export type CountReviewQuery = z.infer<typeof countReviewQuerySchema>;

// ———— responses ————

const reasonRefSchema = z.strictObject({
  id: z.uuid(),
  name_mm: z.string(),
  name_en: z.string().nullable(),
});
const statusSchema = codeOf(StockCountStatus);
const progressSchema = z.strictObject({ counted: z.int().min(0), total: z.int().min(0) });

/**
 * OpenAPI `CountItem` — `expected_quantity` and `difference_quantity` are null while the count is IN_PROGRESS
 * (blind — owner D8); `difference_quantity` = counted − expected.
 */
export const countItemSchema = z.strictObject({
  id: z.uuid(),
  product: productRefSchema,
  counted_quantity: z.int().nullable(),
  expected_quantity: z.int().nullable(),
  difference_quantity: z.int().nullable(),
  adjustment_reason: reasonRefSchema.nullable(),
  note: z.string().nullable(),
  updated_at: wireDateTime,
});
export type CountItem = z.infer<typeof countItemSchema>;

/** OpenAPI `StockCount` — `category_ids` are computed from the lines (the table has no scope column — D10). */
export const stockCountSchema = z.strictObject({
  id: z.uuid(),
  branch_id: z.uuid(),
  status: statusSchema,
  category_ids: z.array(z.uuid()),
  started_at: wireDateTime,
  started_by: userRefSchema,
  posted_at: wireDateTime.nullable(),
  posted_by: userRefSchema.nullable(),
  cancelled_at: wireDateTime.nullable(),
  notes: z.string().nullable(),
  progress: progressSchema,
  items: z.array(countItemSchema),
  updated_at: wireDateTime,
});
export type StockCount = z.infer<typeof stockCountSchema>;

/** OpenAPI `StockCountWithWarnings` — the answer of the post. */
export const stockCountWithWarningsSchema = stockCountSchema.extend({
  warnings: z.array(warningSchema),
});
export type StockCountWithWarnings = z.infer<typeof stockCountWithWarningsSchema>;

/** OpenAPI `StockCountListItem` — `different_count` is set for a POSTED count only. */
export const stockCountListItemSchema = z.strictObject({
  id: z.uuid(),
  branch_id: z.uuid(),
  status: statusSchema,
  started_at: wireDateTime,
  started_by: userRefSchema,
  posted_at: wireDateTime.nullable(),
  progress: progressSchema,
  different_count: z.int().min(0).nullable(),
});
export type StockCountListItem = z.infer<typeof stockCountListItemSchema>;

/**
 * One line of OpenAPI `CountReview`: the quantities of the reviewer, who sees the expected quantity.
 * `last_unit_cost_amount` is an integer MMK or null — always null until add-purchases (CN1 ★).
 */
export const countReviewItemSchema = z.strictObject({
  item_id: z.uuid(),
  product: productRefSchema,
  expected_quantity: z.int(),
  counted_quantity: z.int().nullable(),
  difference_quantity: z.int().nullable(),
  adjustment_reason: reasonRefSchema.nullable(),
  note: z.string().nullable(),
  last_unit_cost_amount: z.int().min(0).nullable(),
});
export type CountReviewItem = z.infer<typeof countReviewItemSchema>;

/** The summary of the review, over every line whatever the filter (design D7). */
export const countReviewSummarySchema = z.strictObject({
  total: z.int().min(0),
  counted: z.int().min(0),
  uncounted: z.int().min(0),
  different: z.int().min(0),
  short_quantity: z.int().min(0),
  over_quantity: z.int().min(0),
  approx_cost_amount: z.int().min(0).nullable(),
});
export type CountReviewSummary = z.infer<typeof countReviewSummarySchema>;

/** OpenAPI `CountReview`. */
export const countReviewSchema = z.strictObject({
  count_id: z.uuid(),
  status: statusSchema,
  items: z.array(countReviewItemSchema),
  summary: countReviewSummarySchema,
});
export type CountReview = z.infer<typeof countReviewSchema>;
