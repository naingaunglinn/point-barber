import { z } from 'zod';

import { PNL_BRANCH_IDS_MAX } from '../constants/limits.js';
import { PnlDrilldownPath, PnlExpenseRowKind, PnlScopeLevel } from '../constants/pnl.js';
import { ExpenseCategorySystemCode } from '../constants/status.js';
import { repeated, wireAmount, wireDate, wireDateTime } from './wire.js';

// add-pnl task 1.4 — the queries of P7.PNL.01 / 02 and the DTOs of OpenAPI Part 7 `PnlReport`, `PnlExpenseLine`,
// `PnlExpenseRow`, `PnlTrend` and `Drilldown`. Money is whole MMK as JSON integers (D-PLT-04); a member that "may be
// negative" is a plain `z.int()`. Requests are plain z.object (an unknown member is stripped, CG-API-03); responses
// are strict. A failed bound is the Zod issue name (API-ERR-03); a failed `month` is 400 `validation` on field `month`.

/** `YYYY-MM`, month 01 – 12 (OpenAPI Part 7 `month` pattern): `2026-00`, `2026-13`, `2026-1` and `2026-10-01` fail. */
const monthPattern = /^\d{4}-(0[1-9]|1[0-2])$/;
export const pnlMonthSchema = z.string().regex(monthPattern);

/** `branch_id`, repeatable: at most 50 uuids (design D7 — a defence bound); a single value is read as a list of one. */
const branchIds = repeated(z.uuid()).pipe(z.array(z.uuid()).max(PNL_BRANCH_IDS_MAX));

/** P7.PNL.01 query: `month` is required; no `branch_id` asks for the company P&L. */
export const pnlQuerySchema = z.object({
  month: pnlMonthSchema,
  branch_id: branchIds.optional(),
});

/** P7.PNL.02 query: both months are required (`to_month` − `from_month` ≤ 12 months is the service's, 422). */
export const pnlTrendQuerySchema = z.object({
  from_month: pnlMonthSchema,
  to_month: pnlMonthSchema,
  branch_id: branchIds.optional(),
});

/** `Drilldown`: the list endpoint and the filters that show the rows behind a line (P7.EXP.01 · P7.INC.01). */
export const drilldownSchema = z.strictObject({
  path: z.enum([PnlDrilldownPath.EXPENSES, PnlDrilldownPath.MANUAL_INCOMES]),
  query: z.record(z.string(), z.unknown()),
});

/** `PnlExpenseRow`: `returned` = one source 6 reversal (OPEN-25); `label` is sent null (proposal reading 10). */
export const pnlExpenseRowSchema = z.strictObject({
  kind: z.enum([PnlExpenseRowKind.THIS_MONTH, PnlExpenseRowKind.RETURNED]),
  label: z.string().nullable().optional(),
  original_date: wireDate.nullable().optional(),
  original_amount: wireAmount.nullable().optional(),
  amount: z.int(),
});

const systemCode = z
  .literal([
    ExpenseCategorySystemCode.SALARY,
    ExpenseCategorySystemCode.PRODUCT_PURCHASE,
    ExpenseCategorySystemCode.HOME_SERVICE_TRANSPORT,
  ])
  .nullable()
  .optional();

/** `PnlExpenseLine`: one expense category; SALARY is always one line (owner E6). */
export const pnlExpenseLineSchema = z.strictObject({
  category: z.strictObject({
    id: z.uuid(),
    name_mm: z.string(),
    name_en: z.string().nullable().optional(),
    system_code: systemCode,
  }),
  system_code: systemCode,
  amount: z.int(),
  salary_detail_available: z.boolean(),
  rows: z.array(pnlExpenseRowSchema),
  drilldown: drilldownSchema.nullable().optional(),
});

/** One manual-income line of `PnlReport.revenue.manual_incomes`. */
export const pnlIncomeLineSchema = z.strictObject({
  category: z.strictObject({
    id: z.uuid(),
    name_mm: z.string(),
    name_en: z.string().nullable().optional(),
  }),
  amount: wireAmount,
  drilldown: drilldownSchema.nullable().optional(),
});

/** `PnlReport.notes[]`: `params` carries the figures of the note (`{ count }`, `{ amount }`, `{ count, amount }`). */
export const pnlNoteSchema = z.strictObject({
  code: z.string(),
  params: z.record(z.string(), z.unknown()).optional(),
});

/** `PnlReport` (P7.PNL.01). */
export const pnlReportSchema = z.strictObject({
  month: pnlMonthSchema,
  from: wireDate,
  to: wireDate,
  scope: z.strictObject({
    level: z.enum([PnlScopeLevel.COMPANY, PnlScopeLevel.BRANCHES]),
    branch_ids: z.array(z.uuid()),
  }),
  revenue: z.strictObject({
    services_amount: wireAmount,
    products_amount: wireAmount,
    transport_amount: wireAmount,
    service_charge_amount: wireAmount,
    refunds_amount: z.int().max(0),
    sales_net_amount: z.int(),
    manual_incomes: z.array(pnlIncomeLineSchema),
    manual_incomes_amount: wireAmount,
    total_amount: z.int(),
  }),
  expenses: z.array(pnlExpenseLineSchema),
  expenses_total_amount: z.int(),
  net_amount: z.int(),
  notes: z.array(pnlNoteSchema),
  completeness: z.strictObject({
    days_not_closed: z.int(),
    payroll_finalized: z.boolean(),
    pending_expenses: z.int(),
    pending_incomes: z.int(),
    outstanding_must_return_amount: wireAmount,
  }),
  generated_at: wireDateTime,
});

/** `PnlTrend` (P7.PNL.02): one entry per month, ascending. */
export const pnlTrendSchema = z.strictObject({
  months: z.array(
    z.strictObject({
      month: pnlMonthSchema,
      revenue_amount: z.int(),
      expenses_amount: z.int(),
      net_amount: z.int(),
    }),
  ),
  generated_at: wireDateTime,
});

export type PnlQuery = z.infer<typeof pnlQuerySchema>;
export type PnlTrendQuery = z.infer<typeof pnlTrendQuerySchema>;
export type Drilldown = z.infer<typeof drilldownSchema>;
export type PnlExpenseRow = z.infer<typeof pnlExpenseRowSchema>;
export type PnlExpenseLine = z.infer<typeof pnlExpenseLineSchema>;
export type PnlIncomeLine = z.infer<typeof pnlIncomeLineSchema>;
export type PnlNote = z.infer<typeof pnlNoteSchema>;
export type PnlReport = z.infer<typeof pnlReportSchema>;
export type PnlTrend = z.infer<typeof pnlTrendSchema>;
