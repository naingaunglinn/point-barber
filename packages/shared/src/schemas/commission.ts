import { z } from 'zod';

import { COMMISSION_TIERS_MAX } from '../commission/tiers.js';
import { CommissionPlanStatus } from '../constants/status.js';

import { codeOf, repeated, userRefSchema, wireAmount, wireDate, wireDateTime } from './wire.js';

// add-commission-plans — commission plans, plan assignments and the month preview, P5.COM.01 – 07,
// P5.CPA.01 – 04 and P5.CMS.01 (API Part 5 §2 – §4 · OpenAPI Part 5 `CommissionPlan*`, `PlanAssignment*`,
// `CommissionPreviewItem`). Amounts are whole MMK as JSON integers (API-DATA-02): `1500.5` and `-1` are
// `invalid_type` / `too_small` here, answered 400 `validation`. A rate or an order of tiers that breaks
// a rule is NOT a shape error: `rate_percent` is any finite number and `validateTiers` answers 422
// `tiers_invalid` (spec "Tier rules").

/** Limits with their source (CG-ARCH-09): the DB `varchar(150)`, the OpenAPI `maxItems` / `maxLength`. */
export const CommissionLimits = {
  /** `commission_plans.name_mm` / `name_en` varchar(150). */
  NAME_MAX: 150,
  /** `CommissionPlanCreate.tiers` `maxItems`. */
  TIERS_MAX: COMMISSION_TIERS_MAX,
  /** `PlanAssignmentCreate.note` `maxLength`. */
  NOTE_MAX: 1_000,
} as const;

const nameMm = z.string().trim().min(1).max(CommissionLimits.NAME_MAX);
const nameEn = z.string().trim().max(CommissionLimits.NAME_MAX).nullish();
const description = z.string().nullish();
const note = z.string().max(CommissionLimits.NOTE_MAX).nullish();
const month = z.string().regex(/^[0-9]{4}-(0[1-9]|1[0-2])$/);

/** One tier of a request; `to_amount` absent = null = the last tier. */
const tierInputSchema = z.object({
  from_amount: z.int().min(0),
  to_amount: z.int().min(0).nullable().default(null),
  rate_percent: z.number(),
});
const tiersSchema = z.array(tierInputSchema).min(1).max(CommissionLimits.TIERS_MAX);

/** P5.COM.02 body. */
export const commissionPlanCreateSchema = z.object({
  name_mm: nameMm,
  name_en: nameEn,
  description_mm: description,
  tiers: tiersSchema,
});

/** P5.COM.04 body: every member optional but the stale check (API-IDEM-04). */
export const commissionPlanUpdateSchema = z.object({
  name_mm: nameMm.optional(),
  name_en: nameEn,
  description_mm: description,
  status: codeOf(CommissionPlanStatus).optional(),
  tiers: tiersSchema.optional(),
  expected_updated_at: wireDateTime,
});

/** P5.COM.05 body: an empty body is the copy named "<source> v2" (brief CP4). */
export const commissionPlanNewVersionSchema = z.object({
  name_mm: nameMm.optional(),
  name_en: nameEn,
  tiers: tiersSchema.optional(),
});

/** P5.CPA.02 body: `branch_id` null or absent = all branches; `effective_to` null or absent = open. */
export const planAssignmentCreateSchema = z.object({
  employee_id: z.uuid(),
  commission_plan_id: z.uuid(),
  branch_id: z.uuid().nullish(),
  effective_from: wireDate,
  effective_to: wireDate.nullish(),
  note,
});

/** P5.CPA.03 body: `null` for `effective_to` reopens the row; `null` for `branch_id` is all branches. */
export const planAssignmentUpdateSchema = z.object({
  effective_to: wireDate.nullable().optional(),
  note,
  commission_plan_id: z.uuid().optional(),
  branch_id: z.uuid().nullable().optional(),
  expected_updated_at: wireDateTime,
});

/** P5.CPA.04 body (`ReasonBody`): trimmed; a blank one fails here and is answered 400 `reason_required`. */
export const assignmentWithdrawSchema = z.object({ reason: z.string().trim().min(1) });

/** P5.CMS.01 query. */
export const commissionPreviewQuerySchema = z.object({
  month,
  employee_id: z.uuid().optional(),
  branch_id: z.uuid().optional(),
});

/** P5.COM.01 query: `status` repeatable, default ACTIVE only; `include_archived` `true` / `false`. */
export const commissionPlansQuerySchema = z.object({
  // Digits only: `?status=` or a blank is a 400, never status 0 (INACTIVE).
  status: repeated(
    z.string().regex(/^\d+$/).transform(Number).pipe(codeOf(CommissionPlanStatus)),
  ).default([CommissionPlanStatus.ACTIVE]),
  include_archived: z.stringbool({ truthy: ['true'], falsy: ['false'] }).default(false),
});

/** P5.CPA.01 query: current and future rows unless `include_ended` or `active_on` says otherwise. */
export const planAssignmentsQuerySchema = z.object({
  employee_id: z.uuid().optional(),
  commission_plan_id: z.uuid().optional(),
  branch_id: z.uuid().optional(),
  active_on: wireDate.optional(),
  include_ended: z.stringbool({ truthy: ['true'], falsy: ['false'] }).default(false),
});

// Responses (OpenAPI Part 5). The contract requires only the members of each `required` list; the
// mappers always send the rest, so they are required here too.

const employeeSchema = z.strictObject({
  id: z.uuid(),
  display_name: z.string(),
  employee_code: z.string().nullable().optional(),
});

/** `PlanAssignment` — `used` is true once a FINALIZED / PUBLISHED / PAID run references the row. */
export const planAssignmentSchema = z.strictObject({
  id: z.uuid(),
  employee: employeeSchema,
  commission_plan: z.strictObject({
    id: z.uuid(),
    name_mm: z.string(),
    name_en: z.string().nullable().optional(),
  }),
  branch_id: z.uuid().nullable(),
  effective_from: wireDate,
  effective_to: wireDate.nullable(),
  assigned_by: userRefSchema,
  note: z.string().nullable().optional(),
  used: z.boolean(),
  created_at: wireDateTime,
  // The millisecond form: the client echoes it as `expected_updated_at` (API-IDEM-04).
  updated_at: wireDateTime,
});

const tierSchema = z.strictObject({
  tier_order: z.int().min(1),
  from_amount: wireAmount,
  to_amount: wireAmount.nullable(),
  rate_percent: z.number().min(0).max(100),
});

/** `CommissionPlan` — `assignments` is the detail read only (P5.COM.03). */
export const commissionPlanSchema = z.strictObject({
  id: z.uuid(),
  name_mm: z.string(),
  name_en: z.string().nullable().optional(),
  description_mm: z.string().nullable().optional(),
  status: codeOf(CommissionPlanStatus),
  archived_at: wireDateTime.nullable().optional(),
  tiers: z.array(tierSchema).min(1),
  in_use: z.boolean(),
  active_assignment_count: z.int().min(0),
  assignments: z.array(planAssignmentSchema).optional(),
  created_at: wireDateTime,
  updated_at: wireDateTime,
});

/** `CommissionPreviewItem` — `reversal_amount` is 0 until the payroll change adds it (row 53). */
export const commissionPreviewItemSchema = z.strictObject({
  employee: employeeSchema,
  assignment_id: z.uuid(),
  branch_id: z.uuid().nullable().optional(),
  window_from: wireDate,
  window_to: wireDate,
  commissionable_amount: wireAmount,
  commission_amount: wireAmount,
  effective_rate_percent: z.number().min(0).max(100),
  tier_breakdown: z.array(
    z.strictObject({
      tier_order: z.int(),
      from_amount: wireAmount,
      to_amount: wireAmount.nullable().optional(),
      rate_percent: z.number().min(0).max(100),
      base_amount: wireAmount,
      commission_amount: wireAmount,
    }),
  ),
  reversal_amount: wireAmount,
});

export type CommissionPlanCreate = z.infer<typeof commissionPlanCreateSchema>;
export type CommissionPreviewQuery = z.infer<typeof commissionPreviewQuerySchema>;
export type CommissionPlansQuery = z.infer<typeof commissionPlansQuerySchema>;
export type CommissionPlanUpdate = z.infer<typeof commissionPlanUpdateSchema>;
export type CommissionPlanNewVersion = z.infer<typeof commissionPlanNewVersionSchema>;
export type PlanAssignmentsQuery = z.infer<typeof planAssignmentsQuerySchema>;
export type PlanAssignmentCreate = z.infer<typeof planAssignmentCreateSchema>;
export type PlanAssignmentUpdate = z.infer<typeof planAssignmentUpdateSchema>;
export type CommissionPlan = z.infer<typeof commissionPlanSchema>;
export type PlanAssignment = z.infer<typeof planAssignmentSchema>;
export type CommissionPreviewItem = z.infer<typeof commissionPreviewItemSchema>;
