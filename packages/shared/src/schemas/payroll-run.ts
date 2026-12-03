import { z } from 'zod';

import {
  AllocationBasis,
  CommissionResultLineKind,
  PayrollAttendanceItemType,
  PayrollLineKind,
  PayrollLineSource,
  PayrollPeriodType,
  PayrollRunStatus,
  PayrollSystemCode,
  ReceivableKind,
} from '../constants/status.js';

import { LIST_LIMIT_DEFAULT, LIST_LIMIT_MAX } from './list-query.js';
import {
  codeOf,
  employeeRefSchema,
  repeated,
  userRefSchema,
  wireAmount,
  wireDate,
  wireDateTime,
} from './wire.js';

// add-payroll-runs task 1.11 — the payroll run, P5.RUN.01 – 10 and 15 (API Part 5 §9 · OpenAPI Part 5
// `PayrollRunCreate`, `ReasonBody`, `PayrollLineCreate`, `PayrollLineUpdate`, `AttendanceItemOverride`,
// `PayrollRun`, `PayrollRunListItem`, `PayrollEntryListItem`, `PayrollEntry`, `PayrollLine`,
// `PayrollAttendanceItem`, `CommissionResult`, `Warning`). Requests are plain z.object (an unknown member
// is stripped, CG-API-03); responses are strict. Amounts are whole MMK as JSON integers (API-DATA-02).
// A blank or missing `reason` fails here as `too_small` / `invalid_type`; the controller answers 400
// `reason_required` for it, as for receivables.

export const PayrollRunLimits = {
  REASON_MAX: 1000,
  DESCRIPTION_MAX: 300,
} as const;

const reasonText = z.string().trim().min(1).max(PayrollRunLimits.REASON_MAX);
const descriptionMm = z.string().trim().min(1).max(PayrollRunLimits.DESCRIPTION_MAX);
const descriptionEn = z.string().max(PayrollRunLimits.DESCRIPTION_MAX).nullable();
const queryCode = <const T extends Record<string, number>>(set: T) =>
  z.string().regex(/^\d+$/).transform(Number).pipe(codeOf(set));

/** P5.RUN.02 body: `period_type` defaults to the setting `payroll.default_period_type` (the service). */
export const payrollRunCreateSchema = z.object({
  period_type: codeOf(PayrollPeriodType).optional(),
  period_start: wireDate,
  period_end: wireDate,
});

/** P5.RUN.15 body (`ReasonBody`). */
export const payrollRunCancelSchema = z.object({ reason: reasonText });

/** P5.RUN.01 query: `status` repeatable (none = every status), `from` / `to` filter by the period. */
export const payrollRunsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(LIST_LIMIT_MAX).default(LIST_LIMIT_DEFAULT),
  cursor: z.string().min(1).optional(),
  status: repeated(queryCode(PayrollRunStatus)).optional(),
  from: wireDate.optional(),
  to: wireDate.optional(),
});

/** P5.RUN.05 query: `sort` is `name` (default) or `-net_amount`; any other value is 400 `validation`. */
export const payrollEntriesQuerySchema = z.object({
  q: z.string().trim().min(1).optional(),
  warnings_only: z.stringbool({ truthy: ['true'], falsy: ['false'] }).optional(),
  sort: z.enum(['name', '-net_amount']).default('name'),
});

/** P5.RUN.07 body (`PayrollLineCreate`): `amount` from 1; the double-submit guard is the bumped stamp. */
export const payrollLineCreateSchema = z.object({
  category_id: z.uuid(),
  description_mm: descriptionMm,
  description_en: descriptionEn.optional(),
  amount: z.int().min(1),
  expected_updated_at: wireDateTime,
});

/** P5.RUN.08 / 09 body (`PayrollLineUpdate`): `amount` may be 0 (an override to zero). */
export const payrollLineUpdateSchema = z.object({
  amount: z.int().min(0).optional(),
  override_reason: reasonText.nullable().optional(),
  description_mm: descriptionMm.optional(),
  description_en: descriptionEn.optional(),
  expected_updated_at: wireDateTime,
});

/** P5.RUN.10 body (`AttendanceItemOverride`). */
export const payrollItemOverrideSchema = z.object({
  deduction_amount: z.int().min(0),
  override_reason: reasonText.nullable().optional(),
  expected_updated_at: wireDateTime,
});

// Responses ----------------------------------------------------------------------------------------

const percent = z.number().min(0).max(100);
const employeeSchema = employeeRefSchema.extend({
  employee_code: z.string().nullable().optional(),
});

/** `Warning` of Part 5: a code and its parameters (the shared Part 4 copy also has `items`). */
export const payrollWarningSchema = z.strictObject({
  code: z.string(),
  params: z.record(z.string(), z.unknown()).optional(),
});

/** `RunTotals`. */
export const payrollRunTotalsSchema = z.strictObject({
  employees: z.int().min(0),
  basic_amount: wireAmount,
  commission_amount: wireAmount,
  gross_amount: wireAmount,
  deduction_amount: wireAmount,
  net_amount: wireAmount,
});

const runStatus = codeOf(PayrollRunStatus);
const periodType = codeOf(PayrollPeriodType);

/** `PayrollRunListItem`. */
export const payrollRunListItemSchema = z.strictObject({
  id: z.uuid(),
  period_type: periodType,
  period_start: wireDate,
  period_end: wireDate,
  status: runStatus,
  totals: payrollRunTotalsSchema,
  paid_at: wireDateTime.nullable().optional(),
  reopen_count: z.int().min(0),
  updated_at: wireDateTime,
});

/** The `actions` of a run: what the caller may do now (AD-PERM-02). */
export const payrollRunActionsSchema = z.strictObject({
  calculate: z.boolean(),
  finalize: z.boolean(),
  publish: z.boolean(),
  mark_paid: z.boolean(),
  reopen: z.boolean(),
  cancel: z.boolean(),
});

/** `PayrollRun`. */
export const payrollRunSchema = z.strictObject({
  id: z.uuid(),
  period_type: periodType,
  period_start: wireDate,
  period_end: wireDate,
  status: runStatus,
  rules_snapshot: z.record(z.string(), z.unknown()).nullable().optional(),
  totals: payrollRunTotalsSchema,
  calculated_at: wireDateTime.nullable().optional(),
  calculated_by: userRefSchema.nullable().optional(),
  finalized_at: wireDateTime.nullable().optional(),
  finalized_by: userRefSchema.nullable().optional(),
  published_at: wireDateTime.nullable().optional(),
  published_by: userRefSchema.nullable().optional(),
  paid_at: wireDateTime.nullable().optional(),
  paid_by: userRefSchema.nullable().optional(),
  paid_note: z.string().nullable().optional(),
  reopen_count: z.int().min(0),
  last_reopened_at: wireDateTime.nullable().optional(),
  last_reopened_by: userRefSchema.nullable().optional(),
  last_reopen_reason: z.string().nullable().optional(),
  cancelled_at: wireDateTime.nullable().optional(),
  created_by: userRefSchema,
  warnings: z.array(payrollWarningSchema),
  actions: payrollRunActionsSchema,
  created_at: wireDateTime,
  updated_at: wireDateTime,
});

/** `PayrollEntryListItem` — one row of the review table (P5.RUN.05). */
export const payrollEntryListItemSchema = z.strictObject({
  id: z.uuid(),
  employee: employeeSchema,
  basic_salary_amount: wireAmount,
  commission_amount: wireAmount,
  other_earnings_amount: wireAmount,
  gross_amount: wireAmount,
  deduction_amount: wireAmount,
  net_amount: z.int(),
  warnings: z.array(payrollWarningSchema),
});

/** `PayrollLine`. */
export const payrollLineSchema = z.strictObject({
  id: z.uuid(),
  category: z.strictObject({
    id: z.uuid(),
    name_mm: z.string(),
    name_en: z.string().nullable().optional(),
    system_code: codeOf(PayrollSystemCode).nullable(),
  }),
  kind: codeOf(PayrollLineKind),
  source: codeOf(PayrollLineSource),
  description_mm: z.string(),
  description_en: z.string().nullable().optional(),
  amount: wireAmount,
  auto_amount: wireAmount.nullable().optional(),
  override_reason: z.string().nullable().optional(),
  override_by: userRefSchema.nullable().optional(),
  commission_result_id: z.uuid().nullable().optional(),
  employee_receivable_id: z.uuid().nullable().optional(),
  sort_order: z.int(),
  updated_at: wireDateTime,
});

/** `PayrollAttendanceItem`. */
export const payrollAttendanceItemSchema = z.strictObject({
  id: z.uuid(),
  item_date: wireDate,
  item_type: codeOf(PayrollAttendanceItemType),
  attendance_exception_id: z.uuid().nullable().optional(),
  leave_id: z.uuid().nullable().optional(),
  minutes: z.int().nullable().optional(),
  day_portion: z.literal([0.5, 1]).nullable().optional(),
  auto_deduction_amount: wireAmount,
  deduction_amount: wireAmount,
  override_reason: z.string().nullable().optional(),
  override_by: userRefSchema.nullable().optional(),
  updated_at: wireDateTime,
});

/** `CommissionLine`: an EARN or REVERSAL line of a commission result. */
export const commissionLineSchema = z.strictObject({
  id: z.uuid(),
  kind: codeOf(CommissionResultLineKind),
  sale_item_id: z.uuid().nullable().optional(),
  refund_item_id: z.uuid().nullable().optional(),
  original_line_id: z.uuid().nullable().optional(),
  branch_id: z.uuid(),
  base_amount: z.int(),
  rate_percent: percent,
  commission_amount: z.int(),
  label: z.string(),
});

/** `CommissionResult`: one assignment's tiers and lines. */
export const commissionResultSchema = z.strictObject({
  id: z.uuid(),
  assignment_id: z.uuid(),
  branch_id: z.uuid().nullable().optional(),
  commissionable_amount: wireAmount,
  commission_amount: wireAmount,
  effective_rate_percent: percent,
  tier_breakdown: z.array(
    z.strictObject({
      tier_order: z.int(),
      from_amount: wireAmount,
      to_amount: wireAmount.nullable().optional(),
      rate_percent: percent,
      base_amount: wireAmount,
      commission_amount: wireAmount,
    }),
  ),
  lines: z.array(commissionLineSchema),
});

/** `PayrollEntry`: the entry detail (P5.RUN.06). */
export const payrollEntrySchema = z.strictObject({
  id: z.uuid(),
  run_id: z.uuid(),
  run_status: runStatus,
  employee: employeeSchema,
  basic_salary_amount: wireAmount,
  gross_amount: wireAmount,
  deduction_amount: wireAmount,
  net_amount: z.int(),
  late_count: z.int().optional(),
  late_minutes: z.int().optional(),
  absent_days: z.number().optional(),
  unpaid_leave_days: z.number().optional(),
  scheduled_days: z.number().optional(),
  lines: z.array(payrollLineSchema),
  attendance_items: z.array(payrollAttendanceItemSchema),
  commission: z.array(commissionResultSchema),
  receivables: z.array(
    z.strictObject({
      receivable_id: z.uuid(),
      kind: codeOf(ReceivableKind),
      line_id: z.uuid().nullable().optional(),
      balance_before_amount: wireAmount,
      deducted_amount: wireAmount,
      balance_after_amount: wireAmount,
    }),
  ),
  allocation: z.strictObject({
    snapshot: z.boolean(),
    basis: codeOf(AllocationBasis).optional(),
    rows: z.array(
      z.strictObject({
        branch_id: z.uuid(),
        ratio: z.number().min(0).max(1),
        allocated_gross_amount: wireAmount,
      }),
    ),
  }),
  warnings: z.array(payrollWarningSchema),
  explanations: z.array(z.string()).optional(),
  note: z.string().nullable().optional(),
  updated_at: wireDateTime,
});

export type PayrollRunCreate = z.infer<typeof payrollRunCreateSchema>;
export type PayrollRunCancel = z.infer<typeof payrollRunCancelSchema>;
export type PayrollRunsQuery = z.infer<typeof payrollRunsQuerySchema>;
export type PayrollEntriesQuery = z.infer<typeof payrollEntriesQuerySchema>;
export type PayrollLineCreate = z.infer<typeof payrollLineCreateSchema>;
export type PayrollLineUpdate = z.infer<typeof payrollLineUpdateSchema>;
export type PayrollItemOverride = z.infer<typeof payrollItemOverrideSchema>;
export type PayrollWarning = z.infer<typeof payrollWarningSchema>;
export type PayrollRunTotals = z.infer<typeof payrollRunTotalsSchema>;
export type PayrollRunListItem = z.infer<typeof payrollRunListItemSchema>;
export type PayrollRunActions = z.infer<typeof payrollRunActionsSchema>;
export type PayrollRun = z.infer<typeof payrollRunSchema>;
export type PayrollEntryListItem = z.infer<typeof payrollEntryListItemSchema>;
export type PayrollLine = z.infer<typeof payrollLineSchema>;
export type PayrollAttendanceItem = z.infer<typeof payrollAttendanceItemSchema>;
export type CommissionLine = z.infer<typeof commissionLineSchema>;
export type CommissionResult = z.infer<typeof commissionResultSchema>;
export type PayrollEntry = z.infer<typeof payrollEntrySchema>;
