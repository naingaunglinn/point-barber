import { z } from 'zod';

import { DiscountCodeStatus, DiscountScope, DiscountType } from '../constants/status.js';
import { LIST_LIMIT_DEFAULT, LIST_LIMIT_MAX } from './list-query.js';
import { codeOf, repeated, userRefSchema, wireAmount, wireDate, wireDateTime } from './wire.js';

// add-discount-codes — the discount-code master, P4.DSC.01 – 05 (API Part 4 · OpenAPI `DiscountCode`,
// `DiscountCodeCreate`, `DiscountCodeUpdate`, `AvailableCode` · design D8 · tasks 1.5 / 1.6). Request
// objects are plain z.object: an unknown member is stripped (CG-API-03). A failed bound is the Zod issue
// at its member (API-ERR-03). The code text is stored uppercase by the service, not by the schema.

/** DB Part 4 `discount_codes`: `name_mm` / `name_en` varchar(150); `code` `^[A-Z0-9_-]{2,40}$`. */
export const DiscountCodeLimits = {
  NAME_MAX: 150,
  CODE_MIN: 2,
  CODE_MAX: 40,
  PERCENT_MAX: 100,
} as const;

const codeText = z.string().regex(/^[A-Za-z0-9_-]{2,40}$/);
const nameMm = z.string().trim().min(1).max(DiscountCodeLimits.NAME_MAX);
const blankAsNull = (value: unknown): unknown =>
  typeof value === 'string' && value.trim() === '' ? null : value;
/** Optional, at most 150 characters after trimming; blank → null (the client falls back to Myanmar). */
const nameEn = z
  .preprocess(blankAsNull, z.string().trim().max(DiscountCodeLimits.NAME_MAX).nullable())
  .optional();

const discountType = codeOf(DiscountType);
const scopeType = codeOf(DiscountScope);
const codeStatus = codeOf(DiscountCodeStatus);

const members = {
  code: codeText,
  name_mm: nameMm,
  name_en: nameEn,
  discount_type: discountType,
  discount_percent: z.int().min(1).max(DiscountCodeLimits.PERCENT_MAX).nullable().optional(),
  discount_amount: z.int().min(1).nullable().optional(),
  is_public: z.boolean(),
  once_per_customer: z.boolean(),
  max_uses: z.int().min(1).nullable().optional(),
  scope_type: scopeType,
  branch_ids: z.array(z.uuid()).optional(),
  valid_from: wireDate.nullable().optional(),
  valid_to: wireDate.nullable().optional(),
  status: codeStatus,
};

interface Rules {
  discount_type?: number | undefined;
  discount_percent?: number | null | undefined;
  discount_amount?: number | null | undefined;
  scope_type?: number | undefined;
  branch_ids?: string[] | undefined;
  valid_from?: string | null | undefined;
  valid_to?: string | null | undefined;
}

const present = (value: unknown): boolean => value !== null && value !== undefined;

/** `valid_to` before `valid_from` → an issue at `valid_to` (`YYYY-MM-DD` texts sort as dates). */
function datesInOrder(value: Rules, ctx: z.RefinementCtx): void {
  const { valid_from: from, valid_to: to } = value;
  if (typeof from === 'string' && typeof to === 'string' && to < from) {
    ctx.addIssue({ code: 'custom', path: ['valid_to'], message: 'valid_to is before valid_from' });
  }
}

/**
 * The rules of one create body, also those of an update after the merge (spec "A code holds one value",
 * "A code is valid at every branch or at a listed set"): PERCENT carries a percent and no amount, AMOUNT
 * an amount and no percent; ALL_BRANCHES carries no branch id; no branch id repeats. A BRANCHES code
 * with no branch passes here: it is the 422 `branches_required` of the service.
 */
export function discountCodeRules(value: Rules, ctx: z.RefinementCtx): void {
  const issue = (member: string, message: string) => {
    ctx.addIssue({ code: 'custom', path: [member], message });
  };
  if (value.discount_type === DiscountType.PERCENT) {
    if (!present(value.discount_percent))
      issue('discount_percent', 'a percent code needs a percent');
    else if (present(value.discount_amount))
      issue('discount_amount', 'a percent code has no amount');
  } else if (value.discount_type === DiscountType.AMOUNT) {
    if (!present(value.discount_amount)) issue('discount_amount', 'an amount code needs an amount');
    else if (present(value.discount_percent))
      issue('discount_percent', 'an amount code has no percent');
  }
  const ids = value.branch_ids ?? [];
  if (value.scope_type === DiscountScope.ALL_BRANCHES && ids.length > 0) {
    issue('branch_ids', 'a code for all branches lists no branch');
  } else if (new Set(ids).size !== ids.length) {
    issue('branch_ids', 'a branch is listed twice');
  }
  datesInOrder(value, ctx);
}

/** P4.DSC.03 body — `DiscountCodeCreate`; absent flags are false and an absent status is ACTIVE. */
export const discountCodeCreateSchema = z
  .object({
    ...members,
    is_public: members.is_public.default(false),
    once_per_customer: members.once_per_customer.default(false),
    status: members.status.default(DiscountCodeStatus.ACTIVE),
  })
  .superRefine(discountCodeRules);

/**
 * P4.DSC.05 body — `DiscountCodeUpdate`: every member optional (API-SHAPE-04), `expected_updated_at`
 * required and compared to the millisecond. The service checks the merged value with
 * `discountCodeCreateSchema`; only the order of the dates is checked here.
 */
export const discountCodeUpdateSchema = z
  .object(members)
  .partial()
  .extend({ expected_updated_at: wireDateTime })
  .superRefine(datesInOrder);

/** P4.DSC.01 query: `status` repeatable, default ACTIVE; `include_archived` `true` / `false`. */
export const discountCodeListQuerySchema = z.object({
  status: repeated(z.string().regex(/^\d+$/).transform(Number).pipe(codeStatus)).default([
    DiscountCodeStatus.ACTIVE,
  ]),
  include_archived: z.stringbool({ truthy: ['true'], falsy: ['false'] }).default(false),
  is_public: z.stringbool({ truthy: ['true'], falsy: ['false'] }).optional(),
  branch_id: z.uuid().optional(),
  q: z.string().trim().optional(),
  limit: z.coerce.number().int().min(1).max(LIST_LIMIT_MAX).default(LIST_LIMIT_DEFAULT),
  cursor: z.string().min(1).optional(),
});

/** OpenAPI Part 4 `DiscountCode` (P4.DSC.01 – 07), strict; `updated_at` carries its milliseconds. */
export const discountCodeSchema = z.strictObject({
  id: z.uuid(),
  code: z.string(),
  name_mm: z.string(),
  name_en: z.string().nullable(),
  discount_type: discountType,
  discount_percent: z.int().min(1).max(DiscountCodeLimits.PERCENT_MAX).nullable(),
  discount_amount: wireAmount.nullable(),
  is_public: z.boolean(),
  once_per_customer: z.boolean(),
  max_uses: z.int().min(1).nullable(),
  used_count: z.int().min(0),
  scope_type: scopeType,
  branch_ids: z.array(z.uuid()),
  valid_from: wireDate.nullable(),
  valid_to: wireDate.nullable(),
  status: codeStatus,
  archived_at: wireDateTime.nullable(),
  created_by: userRefSchema,
  created_at: wireDateTime,
  updated_at: wireDateTime,
});

/** OpenAPI Part 4 `AvailableCode` — an internal code the checkout lists (P4.DSC.02). */
export const availableCodeSchema = z.strictObject({
  id: z.uuid(),
  code: z.string(),
  name_mm: z.string(),
  name_en: z.string().nullable(),
  discount_type: discountType,
  discount_percent: z.int().nullable(),
  discount_amount: wireAmount.nullable(),
  once_per_customer: z.boolean(),
  valid_to: wireDate.nullable(),
});

/** P4.DSC.02 query: `branch_id` required, `date` optional (today, or the late-entry date). */
export const availableQuerySchema = z.object({
  branch_id: z.uuid(),
  date: wireDate.optional(),
});

/** P4.SAL.08 body: the code as typed, 2 – 40 characters after trimming; the service uppercases it. */
export const applyCodeBodySchema = z.object({
  code: z.string().trim().min(DiscountCodeLimits.CODE_MIN).max(DiscountCodeLimits.CODE_MAX),
});

export type DiscountCodeCreateBody = z.infer<typeof discountCodeCreateSchema>;
export type DiscountCodeUpdateBody = z.infer<typeof discountCodeUpdateSchema>;
export type DiscountCodeListQuery = z.infer<typeof discountCodeListQuerySchema>;
export type DiscountCode = z.infer<typeof discountCodeSchema>;
export type AvailableCode = z.infer<typeof availableCodeSchema>;
export type AvailableQuery = z.infer<typeof availableQuerySchema>;
export type ApplyCodeBody = z.infer<typeof applyCodeBodySchema>;
