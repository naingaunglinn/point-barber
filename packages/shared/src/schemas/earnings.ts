import { z } from 'zod';

import { wireAmount } from './wire.js';

// add-commission-estimate task 1.2 — `GET /v1/me/earnings` (P5.CMS.02 · OpenAPI Part 5 `MyEarnings`) and the
// `earnings` object of `MyDashboard` (P8.DSH.03). Own figures only (AD-PERM-05): amounts are whole MMK as JSON
// integers (API-DATA-02). The four nullable members of `MyEarnings` are always present, null when they do not
// apply (recorded reading 2). A `month` outside `YYYY-MM` is 400 `validation` from the query schema.

const month = z.string().regex(/^[0-9]{4}-(0[1-9]|1[0-2])$/);
const rate = z.number().min(0).max(100);

/** `GET /v1/me/earnings` query; an unknown member (`employee_id`) is dropped and never read (P5-RULE-18). */
export const earningsMonthQuerySchema = z.object({ month: month.optional() });

export const myEarningsSchema = z.strictObject({
  month,
  today_sales_amount: wireAmount,
  month_sales_amount: wireAmount,
  commissionable_amount: wireAmount,
  commission_estimate_amount: wireAmount.nullable(),
  current_tier: z
    .strictObject({ from_amount: wireAmount, to_amount: wireAmount.nullable(), rate_percent: rate })
    .nullable(),
  next_tier: z
    .strictObject({ from_amount: wireAmount, rate_percent: rate, remaining_amount: wireAmount })
    .nullable(),
  no_plan: z.boolean(),
  final: z.strictObject({ commission_amount: wireAmount, entry_id: z.uuid() }).nullable(),
  note: z.literal('final_at_month_end'),
});

/** `MyDashboard.earnings` — exactly four members, no tier, no id (P8.DSH.03 · design D5). */
export const dashboardEarningsSchema = z.strictObject({
  today_sales_amount: wireAmount,
  month_sales_amount: wireAmount,
  commission_estimate_amount: wireAmount.nullable(),
  note: z.enum(['final_at_month_end', 'final', 'no_plan']),
});

export type EarningsMonthQuery = z.infer<typeof earningsMonthQuerySchema>;
export type MyEarnings = z.infer<typeof myEarningsSchema>;
export type DashboardEarnings = z.infer<typeof dashboardEarningsSchema>;
