import { z } from 'zod';

import { REPORT_PAGE_LIMIT_DEFAULT, REPORT_PAGE_LIMIT_MAX } from './constants.js';
import { repeated, wireDate } from '../schemas/wire.js';

// The query of every report endpoint (add-reports-sales task 1.3 · OpenAPI Part 8 `/reports/*` · P8-RULE-14 ·
// reading 1: the §12 parameters only — ⑤ and ⑥ take no `compare`, ⑥ no `sort`). A request schema, so a plain
// z.object: an unknown member is stripped, never rejected (CG-API-03). A failed bound is the Zod issue name
// (API-ERR-03). `from` / `to` are MMT business dates; their defaults, the 366-date range and `to ≤ today` are
// `resolveReportPeriod`'s (a 422 or 400, not a field error).

const uuidList = repeated(z.uuid()).optional();
/** `compare=true|false` as a query string says it. */
const flag = z.enum(['true', 'false']).transform((value) => value === 'true');
const sortKey = z.string().min(1).max(64).optional();

const common = {
  from: wireDate.optional(),
  to: wireDate.optional(),
  branch_id: uuidList,
  cursor: z.string().min(1).optional(),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(REPORT_PAGE_LIMIT_MAX)
    .default(REPORT_PAGE_LIMIT_DEFAULT),
};

const lineType = repeated(
  z.coerce.number().pipe(z.union([z.literal(1), z.literal(2), z.literal(3)])),
).optional();

/** P8.RPT.02 — ① Sales summary. */
export const salesReportQuerySchema = z.object({
  ...common,
  compare: flag.optional(),
  category_id: uuidList,
  service_id: uuidList,
  product_id: uuidList,
  line_type: lineType,
  group_by: z.enum(['day', 'week', 'month', 'branch', 'category', 'service', 'product']).optional(),
  detail: z.enum(['sales']).optional(),
  sort: sortKey,
});

/** P8.RPT.03 — ② Barber performance. */
export const barberPerformanceQuerySchema = z.object({
  ...common,
  compare: flag.optional(),
  employee_id: uuidList,
  detail: z.enum(['visits']).optional(),
  sort: sortKey,
});

/** P8.RPT.04 — ③ Payments and KBZPay. */
export const paymentsReportQuerySchema = z.object({
  ...common,
  compare: flag.optional(),
  payment_method_id: uuidList,
  verified: flag.optional(),
  collected_by_employee_id: uuidList,
  detail: z.enum(['payments']).optional(),
  sort: sortKey,
});

/** P8.RPT.05 — ④ Discounts and refunds. */
export const discountsRefundsQuerySchema = z.object({
  ...common,
  compare: flag.optional(),
  discount_code_id: uuidList,
  employee_id: uuidList,
  detail: z.enum(['refunds', 'requests', 'adjustments']).optional(),
  sort: sortKey,
});

/** P8.RPT.06 — ⑤ Daily closing and cash (no `compare`; `status` 1 OPEN · 2 CLOSED). */
export const closingCashQuerySchema = z.object({
  ...common,
  status: repeated(z.coerce.number().pipe(z.union([z.literal(1), z.literal(2)]))).optional(),
  difference_state: z.enum(['balanced', 'within_tolerance', 'beyond_tolerance']).optional(),
  detail: z.enum(['days', 'cash_outs', 'outstanding']).optional(),
  sort: sortKey,
});

/** P8.RPT.07 — ⑥ Expenses and P&L (no `compare`, no `sort`). */
export const expensesPnlQuerySchema = z.object({
  ...common,
  category_id: uuidList,
  paid_via: z.coerce
    .number()
    .pipe(z.union([z.literal(1), z.literal(2), z.literal(3)]))
    .optional(),
  detail: z.enum(['expenses']).optional(),
});

// add-reports-operations task 1.3 — P8.RPT.08 – .11 (§12 / OpenAPI parameters only). Unlike ⑤ and ⑥ (which strip a
// parameter they do not take), ⑦ – ⑩ REFUSE the ones the spec names: `compare` on ⑦ ⑧ ⑩ and `sort` on ⑦ ⑧ answer 400
// `validation` (spec "Report ⑨ compares …", "Report ⑧ lists the exceptions"). `refused` accepts only an absent member.
const refused = z.never().optional();
const oneOrTwo = z.coerce
  .number()
  .pipe(z.union([z.literal(1), z.literal(2)]))
  .optional();
const movementType = repeated(
  z.coerce
    .number()
    .pipe(
      z.union([
        z.literal(1),
        z.literal(2),
        z.literal(3),
        z.literal(4),
        z.literal(5),
        z.literal(6),
        z.literal(7),
        z.literal(8),
      ]),
    ),
).optional();

/** P8.RPT.08 — ⑦ Commission & payroll (monthly; no `compare`, no `sort`). */
export const commissionPayrollQuerySchema = z.object({
  ...common,
  compare: refused,
  sort: refused,
  employee_id: uuidList,
  detail: z.enum(['by_employee_month', 'receivables']).optional(),
});

/** P8.RPT.09 — ⑧ Attendance & leave (monthly; no `compare`, no `sort`). */
export const attendanceLeaveQuerySchema = z.object({
  ...common,
  compare: refused,
  sort: refused,
  employee_id: uuidList,
  detail: z.enum(['exceptions']).optional(),
});

/** P8.RPT.10 — ⑨ Bookings & customers (`channel` 1 ONLINE · 2 STAFF; `location_type` 1 BRANCH · 2 HOME). */
export const bookingsCustomersQuerySchema = z.object({
  ...common,
  compare: flag.optional(),
  channel: oneOrTwo,
  booked_employee_id: uuidList,
  location_type: oneOrTwo,
  detail: z.enum(['bookings']).optional(),
  sort: sortKey,
});

/** P8.RPT.11 — ⑩ Stock (no `compare`; `movement_type` 1 – 8 as the stock ledger numbers them). */
export const stockReportQuerySchema = z.object({
  ...common,
  compare: refused,
  product_id: uuidList,
  category_id: uuidList,
  movement_type: movementType,
  detail: z.enum(['movements']).optional(),
  sort: sortKey,
});

/** The members every report query shares — what the shell reads before the report's own parser runs. */
export const reportCommonQuerySchema = z.object({
  ...common,
  compare: flag.optional(),
  detail: z.string().min(1).max(64).optional(),
  sort: sortKey,
});

export type ReportCommonQuery = z.infer<typeof reportCommonQuerySchema>;
export type SalesReportQuery = z.infer<typeof salesReportQuerySchema>;
export type BarberPerformanceQuery = z.infer<typeof barberPerformanceQuerySchema>;
export type PaymentsReportQuery = z.infer<typeof paymentsReportQuerySchema>;
export type DiscountsRefundsQuery = z.infer<typeof discountsRefundsQuerySchema>;
export type ClosingCashQuery = z.infer<typeof closingCashQuerySchema>;
export type ExpensesPnlQuery = z.infer<typeof expensesPnlQuerySchema>;
export type CommissionPayrollQuery = z.infer<typeof commissionPayrollQuerySchema>;
export type AttendanceLeaveQuery = z.infer<typeof attendanceLeaveQuerySchema>;
export type BookingsCustomersQuery = z.infer<typeof bookingsCustomersQuerySchema>;
export type StockReportQuery = z.infer<typeof stockReportQuerySchema>;
