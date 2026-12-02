import { z } from 'zod';

import { MovementType, StockState } from '../constants/status.js';
import { CATALOGUE_CODE_PREFIX } from './catalogue-code.js';
import { ErrorCode } from '../constants/error-codes.js';
import { listQuerySchema } from './list-query.js';
import { warningSchema } from './sales.js';
import { codeOf, repeated, userRefSchema, wireDate, wireDateTime } from './wire.js';

// add-stock-levels-usage — the stock levels, movements, usage, adjustment, recompute and picker shapes
// (API Part 6 v1.2 §14 · OpenAPI Part 6 `StockLevel` / `StockMovement` / `UsageCreate` / `AdjustmentCreate` /
// `StockLevelUpdate` / `MovementResult` / `RecomputeResult` / `ProductPick` · design D13 · task 1.5).
// A failed bound is the Zod issue name (API-ERR-03); request schemas are plain z.object, so an unknown
// member is stripped (CG-API-03). Zawgyi in a note is a service check (400 `zawgyi_text`), not a schema one.

/** The bounds of Part 6 §14 and the DB columns. */
export const StockLimits = {
  /** `UsageCreate.quantity` (D-STK-04): bottles / boxes used up. */
  USAGE_QUANTITY_MAX: 99,
  USAGE_NOTE_MAX: 500,
  /** `AdjustmentCreate.quantity_delta`: ± 100,000, never 0. */
  ADJUSTMENT_DELTA_MAX: 100_000,
  ADJUSTMENT_NOTE_MAX: 1_000,
  QUERY_MAX: 255,
  PICKER_LIMIT_DEFAULT: 100,
  PICKER_LIMIT_MAX: 200,
  /** P6.STK.06 returns at most this many usages and no cursor (SL5 ★). */
  OWN_USAGES_MAX: 200,
} as const;

/** The six forms the product picker serves (P6.PRD.02). */
export const PICKER_PURPOSES = [
  'sale',
  'usage',
  'purchase',
  'transfer',
  'adjust',
  'count',
] as const;
export type PickerPurpose = (typeof PICKER_PURPOSES)[number];

export const STOCK_LEVEL_SORTS = ['name', 'quantity', 'state'] as const;
export type StockLevelSort = (typeof STOCK_LEVEL_SORTS)[number];

export const STOCK_MOVEMENT_SORTS = ['-occurred_at', 'occurred_at'] as const;
export type StockMovementSort = (typeof STOCK_MOVEMENT_SORTS)[number];

/** `true` / `false` in a query string. */
const flag = z.stringbool({ truthy: ['true'], falsy: ['false'] });

/** An optional note: trimmed, at most `max` characters, blank stored as null (D-DB-04). */
const noteText = (max: number) =>
  z
    .preprocess(
      (value) => (typeof value === 'string' && value.trim() === '' ? null : value),
      z.string().trim().max(max).nullable(),
    )
    .optional();

/** The search text of the levels list and the picker: trimmed, part of a name or the SKU. */
const searchText = z.string().trim().max(StockLimits.QUERY_MAX).optional();

/** The `to` before `from` refusal of a date range: the issue sits at `to` (catalogue code `end_before_start`). */
function checkRange(ctx: { value: { from?: string; to?: string }; issues: z.core.$ZodRawIssue[] }) {
  const { from, to } = ctx.value;
  if (from !== undefined && to !== undefined && to < from) {
    ctx.issues.push({
      code: 'custom',
      message: `${CATALOGUE_CODE_PREFIX}${ErrorCode.END_BEFORE_START}`,
      path: ['to'],
      input: to,
    });
  }
}

// ———— requests ————

/**
 * P6.STK.05 body (OpenAPI `UsageCreate`): `quantity` 1 – 99, default 1; the branch is optional and, when
 * omitted, resolved by the service (P6-RULE-06) — never compared on a replay.
 */
export const usageCreateSchema = z.object({
  branch_id: z.uuid().nullable().optional(),
  product_id: z.uuid(),
  quantity: z.int().min(1).max(StockLimits.USAGE_QUANTITY_MAX).default(1),
  adjustment_reason_id: z.uuid().nullable().optional(),
  note: noteText(StockLimits.USAGE_NOTE_MAX),
});
export type UsageCreate = z.infer<typeof usageCreateSchema>;

/** P6.STK.07 body (OpenAPI `AdjustmentCreate`): `quantity_delta` ± 100,000 and not 0. */
export const adjustmentCreateSchema = z.object({
  branch_id: z.uuid(),
  product_id: z.uuid(),
  quantity_delta: z
    .int()
    .min(-StockLimits.ADJUSTMENT_DELTA_MAX)
    .max(StockLimits.ADJUSTMENT_DELTA_MAX)
    .refine((value) => value !== 0, { error: 'quantity_delta must not be 0' }),
  reason_id: z.uuid(),
  note: noteText(StockLimits.ADJUSTMENT_NOTE_MAX),
});
export type AdjustmentCreate = z.infer<typeof adjustmentCreateSchema>;

/**
 * P6.STK.02 body (OpenAPI `StockLevelUpdate`): the branch threshold, a whole number ≥ 0, or null for the
 * product default (`branch_stock_levels_threshold_chk`). `expected_updated_at` is optional: sent, it is the
 * stale check (null when the row did not exist); omitted, there is none (proposal reading 8).
 */
export const stockLevelUpdateSchema = z.object({
  low_stock_threshold: z.int().min(0).nullable(),
  expected_updated_at: wireDateTime.nullable().optional(),
});
export type StockLevelUpdate = z.infer<typeof stockLevelUpdateSchema>;

/** P6.STK.08 body: `branch_id` omitted or null = every branch the caller's `stock.update` covers. */
export const recomputeBodySchema = z.object({
  branch_id: z.uuid().nullable().optional(),
});
export type RecomputeBody = z.infer<typeof recomputeBodySchema>;

/**
 * P6.STK.01 query: `branch_id` omitted lists the existing rows of every branch in scope; `state`
 * repeatable; `include_zero` default true; `sort` default `name`; `limit` 1 – 100, default 25.
 */
export const stockLevelsQuerySchema = listQuerySchema.extend({
  branch_id: z.uuid().optional(),
  category_id: z.uuid().optional(),
  q: searchText,
  state: repeated(z.enum([StockState.NEGATIVE, StockState.LOW, StockState.OK])).optional(),
  sellable: flag.optional(),
  include_zero: flag.default(true),
  sort: z.enum(STOCK_LEVEL_SORTS).default('name'),
});
export type StockLevelsQuery = z.infer<typeof stockLevelsQuerySchema>;

/**
 * P6.STK.03 query: `type` repeatable 1 – 8, `from` / `to` business dates (`to` before `from` →
 * `end_before_start` on `to`), `sort` default `-occurred_at`.
 */
export const stockMovementsQuerySchema = listQuerySchema
  .extend({
    branch_id: z.uuid().optional(),
    product_id: z.uuid().optional(),
    type: repeated(
      z.string().regex(/^\d+$/).transform(Number).pipe(codeOf(MovementType)),
    ).optional(),
    from: wireDate.optional(),
    to: wireDate.optional(),
    recorded_by_user_id: z.uuid().optional(),
    sort: z.enum(STOCK_MOVEMENT_SORTS).default('-occurred_at'),
  })
  .check(checkRange);
export type StockMovementsQuery = z.infer<typeof stockMovementsQuerySchema>;

/** P6.STK.06 query: `from` / `to` default (service) to today − 29 … today; `to` before `from` is refused. */
export const ownUsagesQuerySchema = z
  .object({ from: wireDate.optional(), to: wireDate.optional() })
  .check(checkRange);
export type OwnUsagesQuery = z.infer<typeof ownUsagesQuerySchema>;

/** P6.PRD.02 query: `branch_id` and `purpose` required; `limit` 1 – 200, default 100. */
export const productPickerQuerySchema = z.object({
  branch_id: z.uuid(),
  purpose: z.enum(PICKER_PURPOSES),
  q: searchText,
  category_id: z.uuid().optional(),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(StockLimits.PICKER_LIMIT_MAX)
    .default(StockLimits.PICKER_LIMIT_DEFAULT),
});
export type ProductPickerQuery = z.infer<typeof productPickerQuerySchema>;

// ———— responses ————

export const productRefSchema = z.strictObject({
  id: z.uuid(),
  name_mm: z.string(),
  name_en: z.string().nullable(),
  sku: z.string().nullable(),
  is_sellable: z.boolean(),
  category_id: z.uuid(),
});

const stateSchema = z.enum([StockState.NEGATIVE, StockState.LOW, StockState.OK]);

/** OpenAPI `StockLevel` — one product at one branch (a branch without a row answers 0 and `updated_at` null). */
export const stockLevelSchema = z.strictObject({
  branch_id: z.uuid(),
  product: productRefSchema,
  quantity_on_hand: z.int(),
  low_stock_threshold: z.int().min(0).nullable(),
  effective_threshold: z.int().min(0).nullable(),
  state: stateSchema,
  incoming_quantity: z.int().min(0),
  low_stock_notified_at: wireDateTime.nullable(),
  updated_at: wireDateTime.nullable(),
});
export type StockLevel = z.infer<typeof stockLevelSchema>;

/** OpenAPI `MovementReference` — what the movement came from; `label` is a receipt / RF number, a reference or a route. */
export const movementReferenceSchema = z.strictObject({
  type: z.enum(['purchase', 'transfer', 'sale', 'refund', 'count']),
  id: z.uuid(),
  item_id: z.uuid(),
  label: z.string().nullable(),
});
export type MovementReference = z.infer<typeof movementReferenceSchema>;

/** OpenAPI `StockMovement` — `balance_after` is computed on read (design D7). */
export const stockMovementSchema = z.strictObject({
  id: z.uuid(),
  branch_id: z.uuid(),
  product: productRefSchema,
  movement_type: codeOf(MovementType),
  quantity_delta: z.int(),
  balance_after: z.int(),
  reference: movementReferenceSchema.nullable(),
  adjustment_reason: z
    .strictObject({ id: z.uuid(), name_mm: z.string(), name_en: z.string().nullable() })
    .nullable(),
  note: z.string().nullable(),
  occurred_at: wireDateTime,
  business_date: wireDate,
  recorded_by: userRefSchema,
  created_at: wireDateTime,
});
export type StockMovement = z.infer<typeof stockMovementSchema>;

/** OpenAPI `MovementResult` — the answer of a usage and an adjustment, with `negative_stock` / `low_stock` warnings. */
export const movementResultSchema = z.strictObject({
  movement: stockMovementSchema,
  level: stockLevelSchema,
  warnings: z.array(warningSchema),
});
export type MovementResult = z.infer<typeof movementResultSchema>;

/** OpenAPI `RecomputeResult` — the pairs checked, the ones that differed and how many were set to the ledger. */
export const recomputeResultSchema = z.strictObject({
  checked: z.int().min(0),
  mismatches: z.array(
    z.strictObject({
      branch_id: z.uuid(),
      product_id: z.uuid(),
      cached_quantity: z.int(),
      ledger_quantity: z.int(),
    }),
  ),
  fixed: z.int().min(0),
});
export type RecomputeResult = z.infer<typeof recomputeResultSchema>;

/** OpenAPI `ProductPick` — a picker row with the quantity at the branch and its state. */
export const productPickSchema = z.strictObject({
  id: z.uuid(),
  category_id: z.uuid(),
  name_mm: z.string(),
  name_en: z.string().nullable().optional(),
  sku: z.string().nullable().optional(),
  is_sellable: z.boolean(),
  sell_price_amount: z.int().min(0).nullable().optional(),
  status: z.union([z.literal(0), z.literal(1)]),
  quantity_on_hand: z.int(),
  state: stateSchema.optional(),
  recent: z.boolean().optional(),
});
export type ProductPick = z.infer<typeof productPickSchema>;
