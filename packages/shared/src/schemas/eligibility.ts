import { z } from 'zod';

import { ELIGIBILITY_SET_MAX_ITEMS } from '../constants/limits.js';
import { warningSchema } from './sales.js';
import { wireDate } from './wire.js';

// Service eligibility — P2.ELG.01 – 03 (API Part 2 §3 · OpenAPI Part 2 v1.6 · add-service-eligibility
// design D2 · task 2.1). Requests are plain z.object (an unknown member is stripped — CG-API-03),
// responses strict. Shape only: the rules that need today, the stored rows or the assignments (the
// effective date, `not_assigned_to_branch`, `not_sold_here`) run in the write (design D3).

/** P2.ELG.01 query: `as_of` defaults to today in Myanmar time; `employee_id` / `service_id` narrow the lists. */
export const eligibilityMatrixQuerySchema = z.object({
  as_of: wireDate.optional(),
  employee_id: z.uuid().optional(),
  service_id: z.uuid().optional(),
});

/** One cell of the bulk set: `home_allowed` omitted keeps the current value, false for a new row (P2-RULE-06). */
export const eligibilitySetItemSchema = z.object({
  employee_id: z.uuid(),
  service_id: z.uuid(),
  eligible: z.boolean(),
  home_allowed: z.boolean().optional(),
});

/** P2.ELG.02 body — 1 … `ELIGIBILITY_SET_MAX_ITEMS` items; an empty or longer list is a 400 `validation` (API-DATA-10 · CG-API-03). */
export const eligibilitySetRequestSchema = z.object({
  effective_from: wireDate,
  items: z.array(eligibilitySetItemSchema).min(1).max(ELIGIBILITY_SET_MAX_ITEMS),
});

/** P2.ELG.03 query: the rows effective on `as_of` (default today), or every non-archived row. */
export const employeeEligibilitiesQuerySchema = z.object({
  as_of: wireDate.optional(),
  include_history: z.stringbool({ truthy: ['true'], falsy: ['false'] }).default(false),
});

/** `EligibilityRow` — one non-archived `employee_service_eligibilities` row (open end = null). */
export const eligibilityRowSchema = z.strictObject({
  employee_id: z.uuid(),
  branch_id: z.uuid(),
  service_id: z.uuid(),
  home_allowed: z.boolean(),
  effective_from: wireDate,
  effective_to: wireDate.nullable(),
});

/** `EligibilityMatrix` — the assigned employees × the sold services of a branch, a cell per eligible pair. */
export const eligibilityMatrixSchema = z.strictObject({
  branch_id: z.uuid(),
  as_of: wireDate,
  employees: z.array(z.strictObject({ employee_id: z.uuid(), display_name: z.string() })),
  services: z.array(
    z.strictObject({
      service_id: z.uuid(),
      name_mm: z.string(),
      name_en: z.string().nullable(),
    }),
  ),
  cells: z.array(eligibilityRowSchema),
});

/** The P2.ELG.02 answer: the matrix as of `effective_from` and `warnings` — always `[]` here (reading 4). */
export const eligibilitySetResponseSchema = eligibilityMatrixSchema.extend({
  warnings: z.array(warningSchema),
});

/** The P2.ELG.03 answer. */
export const employeeEligibilitiesSchema = z.strictObject({ items: z.array(eligibilityRowSchema) });

export type EligibilityMatrixQuery = z.infer<typeof eligibilityMatrixQuerySchema>;
export type EligibilitySetItem = z.infer<typeof eligibilitySetItemSchema>;
export type EligibilitySetRequest = z.infer<typeof eligibilitySetRequestSchema>;
export type EmployeeEligibilitiesQuery = z.infer<typeof employeeEligibilitiesQuerySchema>;
export type EligibilityRow = z.infer<typeof eligibilityRowSchema>;
export type EligibilityMatrix = z.infer<typeof eligibilityMatrixSchema>;
export type EligibilitySetResponse = z.infer<typeof eligibilitySetResponseSchema>;
export type EmployeeEligibilities = z.infer<typeof employeeEligibilitiesSchema>;
