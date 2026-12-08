import { z } from 'zod';

import { EmployeeStatus } from '../constants/status.js';
import { codeOf, repeated, wireAmount, wireDate, wireDateTime } from './wire.js';

// add-salaries-pay-tab — the request schemas of P5.EPY.03 – 06 and P5.CAT.02 / 03 (API Part 5 §5 · §6 ·
// OpenAPI Part 5 `SalaryCreate`, `SalaryEnd`, `ReasonBody`, `AllocationSharesRequest`,
// `PayrollCategoryCreate`, `PayrollCategoryUpdate`). Request objects are plain z.object: an unknown member
// is stripped (CG-API-03). A failed bound is the Zod issue name (`too_small` / `too_big` /
// `invalid_type`, API-ERR-03). Pay data is private (P5-RULE-01): nothing here is ever logged.

export const SalaryLimits = {
  NOTE_MAX: 1_000,
  REASON_MAX: 1_000,
  NAME_MAX: 150,
  SORT_ORDER_MIN: -2_147_483_648,
  SORT_ORDER_MAX: 2_147_483_647,
  Q_MAX: 100,
} as const;

/** A note: trimmed, at most 1,000 characters; a blank note is null (the write keeps `undefined` apart). */
const noteText = z
  .string()
  .trim()
  .max(SalaryLimits.NOTE_MAX)
  .transform((value) => (value === '' ? null : value));

/**
 * P5.EPY.03 body: `basic_salary_amount` is a whole-MMK JSON integer from 0 to 9,007,199,254,740,991
 * (0 passes; `-1` is `too_small`, `300000.5` and `"300000"` are `invalid_type`, 9007199254740992 is
 * `too_big`); `effective_from` a real calendar date. `note` omitted keeps the stored note, `null` or a
 * blank clears it.
 */
export const salarySetSchema = z.object({
  basic_salary_amount: wireAmount,
  effective_from: wireDate,
  note: noteText.nullish(),
});

/** The end of a salary row (SA1 = C): a PATCH of `effective_to`. */
export const salaryEndSchema = z.object({ effective_to: wireDate });

/**
 * A free-text reason: trimmed, 1 – 1,000 characters. A blank or missing one fails here (`too_small` /
 * `invalid_type` at `reason`); the withdraw route answers that as 400 `reason_required` (API-DATA-11).
 */
export const reasonSchema = z.string().trim().min(1).max(SalaryLimits.REASON_MAX);

/** OpenAPI `ReasonBody` — P5.EPY.04 (withdraw). */
export const salaryReasonBodySchema = z.object({ reason: reasonSchema });

const nameMm = z.string().trim().min(1).max(SalaryLimits.NAME_MAX);
/** The English name: optional, at most 150 characters after trimming; a blank one is stored as null. */
const nameEn = z
  .string()
  .trim()
  .max(SalaryLimits.NAME_MAX)
  .transform((value) => (value === '' ? null : value))
  .nullish();
const sortOrder = z.int().min(SalaryLimits.SORT_ORDER_MIN).max(SalaryLimits.SORT_ORDER_MAX);

/** P5.CAT.02 body (`kind` 1 EARNING · 2 DEDUCTION); `sort_order` absent = placed last (the service). */
export const payrollCategoryCreateSchema = z.object({
  name_mm: nameMm,
  name_en: nameEn,
  kind: z.literal([1, 2]),
  sort_order: sortOrder.optional(),
});

/**
 * P5.CAT.03 body: every member optional except `expected_updated_at` (API-IDEM-04); `kind` and
 * `system_code` are not members, so they are stripped. `status` 0 INACTIVE · 1 ACTIVE.
 */
export const payrollCategoryUpdateSchema = z.object({
  name_mm: nameMm.optional(),
  name_en: nameEn,
  status: z.literal([0, 1]).optional(),
  sort_order: sortOrder.optional(),
  expected_updated_at: wireDateTime,
});

/**
 * P5.CAT.01 query: `kind` 1 or 2, `status` repeatable 0 or 1 (default ACTIVE only; digits only, so a blank
 * is a 400), `include_archived` default false.
 */
export const payrollCategoryListQuerySchema = z.object({
  kind: z
    .string()
    .regex(/^\d+$/)
    .transform(Number)
    .pipe(z.literal([1, 2]))
    .optional(),
  status: repeated(
    z
      .string()
      .regex(/^\d+$/)
      .transform(Number)
      .pipe(z.literal([0, 1])),
  ).default([1]),
  include_archived: z.stringbool({ truthy: ['true'], falsy: ['false'] }).default(false),
});

/** OpenAPI Part 5 `PayrollCategory` — `updated_at` carries milliseconds (the `expected_updated_at` token). */
export interface PayrollCategory {
  readonly id: string;
  readonly name_mm: string;
  readonly name_en: string | null;
  readonly kind: number;
  readonly system_code: number | null;
  readonly sort_order: number;
  readonly status: number;
  readonly archived_at: string | null;
  readonly updated_at: string;
}

/**
 * One share: a decimal percent above 0 and at most 100 with at most 2 decimals (D5 — 33.33 passes,
 * 33.333 is `not_multiple_of`, 0 is `too_small`, 100.01 is `too_big`). The sum is checked as decimal
 * hundredths by the service, never as a float sum.
 */
export const sharePercentSchema = z
  .number()
  .gt(0)
  .max(100)
  .superRefine((value, ctx) => {
    // The shortest decimal text of the JSON number (never `1e-7`): a float tolerance would let
    // 0.30000000000000004 through `multipleOf`.
    if (!/^\d+(\.\d{1,2})?$/.test(String(value))) {
      ctx.addIssue({ code: 'not_multiple_of', divisor: 0.01, origin: 'number', input: value });
    }
  });

/**
 * P5.EPY.05 body: a list with at least one branch, each branch once, or `null` (removes the entry). A
 * repeated branch is a `custom` issue at that entry's `branch_id`.
 */
export const allocationSharesSchema = z.object({
  shares: z
    .array(z.object({ branch_id: z.uuid(), percent: sharePercentSchema }))
    .min(1)
    .superRefine((shares, ctx) => {
      const seen = new Set<string>();
      shares.forEach((share, index) => {
        if (seen.has(share.branch_id)) {
          ctx.addIssue({
            code: 'custom',
            message: 'duplicate_branch',
            path: [index, 'branch_id'],
          });
        }
        seen.add(share.branch_id);
      });
    })
    .nullable(),
});

/**
 * P5.EPY.06 query: `active_on` a date (default today — the service), `employee_status` repeatable with
 * 0 – 3 (default ACTIVE only; digits only, so a blank is a 400), `q` at most 100 characters.
 */
export const salaryOverviewQuerySchema = z.object({
  active_on: wireDate.optional(),
  q: z.string().trim().max(SalaryLimits.Q_MAX).optional(),
  employee_status: repeated(
    z.string().regex(/^\d+$/).transform(Number).pipe(codeOf(EmployeeStatus)),
  ).default([EmployeeStatus.ACTIVE]),
});

export type SalarySet = z.infer<typeof salarySetSchema>;
export type SalaryEnd = z.infer<typeof salaryEndSchema>;
export type SalaryReasonBody = z.infer<typeof salaryReasonBodySchema>;
export type PayrollCategoryListQuery = z.infer<typeof payrollCategoryListQuerySchema>;
export type PayrollCategoryCreate = z.infer<typeof payrollCategoryCreateSchema>;
export type PayrollCategoryUpdate = z.infer<typeof payrollCategoryUpdateSchema>;
export type AllocationSharesRequest = z.infer<typeof allocationSharesSchema>;
export type SalaryOverviewQuery = z.infer<typeof salaryOverviewQuerySchema>;

/**
 * API Part 5 `Salary` (P5.EPY.02 – 04): `basic_salary_amount` whole MMK as a JSON integer, dates
 * `YYYY-MM-DD`, `current` = today is inside the row, `locked` = the row starts on or before the end of the
 * last frozen period; timestamps are Myanmar time with milliseconds.
 */
export interface Salary {
  readonly id: string;
  readonly employee_id: string;
  readonly basic_salary_amount: number;
  readonly effective_from: string;
  readonly effective_to: string | null;
  readonly set_by: { readonly user_id: string; readonly display_name: string };
  readonly note: string | null;
  readonly current: boolean;
  readonly locked: boolean;
  readonly created_at: string;
  readonly updated_at: string;
}
