import { z } from 'zod';

import {
  FINANCE_ATTACHMENTS_MAX,
  FINANCE_DESCRIPTION_MAX,
  FINANCE_REASON_MAX,
  MONEY_ROW_AMOUNT_MAX,
} from '../constants/limits.js';
import {
  ExpensePaidVia,
  ExpenseSource,
  ExpenseStatus,
  ManualIncomeStatus,
} from '../constants/status.js';
import { LIST_LIMIT_DEFAULT, LIST_LIMIT_MAX } from './list-query.js';
import { codeOf, repeated, userRefSchema, wireDate, wireDateTime } from './wire.js';

// The expense and manual income schemas of add-expenses-incomes (tasks 1.6 – 1.7): the request bodies and
// queries of API Part 7 P7.EXP.01 – 08 and P7.INC.01 – 08, and the DTOs of OpenAPI Part 7 `Expense`,
// `ExpenseListItem`, `ExpenseActions`, `ManualIncome`, `ManualIncomeListItem`. Requests are plain
// z.object (an unknown member is stripped — a client-sent `status`, `source` or `requested_by` has no
// effect, CG-API-03); responses are strict. A failed bound is the Zod issue name (API-ERR-03). The rules
// that need the row or the caller (cash ⇔ branch, active category, the day lock) stay in the service.

/** `amount`: whole MMK, 1 to 1,000,000,000 (OpenAPI `ExpenseCreate` / `IncomeCreate`). */
const rowAmount = z.int().min(1).max(MONEY_ROW_AMOUNT_MAX);
/** `description_mm`: at most 2,000 characters, or null (the Zawgyi check is the service's). */
const description = z.string().max(FINANCE_DESCRIPTION_MAX).nullable();
/** `attachment_ids`: at most 10 staging files (P8-RULE-03). */
const attachmentIds = z.array(z.uuid()).max(FINANCE_ATTACHMENTS_MAX);
/** `branch_id` null = company-wide (needs company scope — the guard's rule). */
const branchOrNull = z.uuid().nullable();

const queryBoolean = z.stringbool({ truthy: ['true'], falsy: ['false'] });
const statusQuery = repeated(
  z.string().regex(/^\d+$/).transform(Number).pipe(codeOf(ExpenseStatus)),
);
const pageLimit = z.coerce.number().int().min(1).max(LIST_LIMIT_MAX).default(LIST_LIMIT_DEFAULT);

/** P7.EXP.03 body. */
export const expenseCreateSchema = z.object({
  branch_id: branchOrNull,
  category_id: z.uuid(),
  amount: rowAmount,
  expense_date: wireDate,
  description_mm: description.optional(),
  paid_via: codeOf(ExpensePaidVia),
  attachment_ids: attachmentIds.optional(),
});

/** P7.EXP.04 body: every member optional except `expected_updated_at` (API-IDEM-04). */
export const expenseUpdateSchema = z.object({
  branch_id: branchOrNull.optional(),
  category_id: z.uuid().optional(),
  amount: rowAmount.optional(),
  expense_date: wireDate.optional(),
  description_mm: description.optional(),
  paid_via: codeOf(ExpensePaidVia).optional(),
  attachment_ids: attachmentIds.optional(),
  expected_updated_at: wireDateTime,
});

/**
 * P7.EXP.01 query: `branch_id`, `source`, `status` and `paid_via` repeatable; `limit` 1 – 100, default 25.
 * `q` is a plain text (the repository escapes it with `likeText`).
 */
export const expenseListQuerySchema = z.object({
  branch_id: repeated(z.uuid()).optional(),
  company_wide: queryBoolean.optional(),
  from: wireDate.optional(),
  to: wireDate.optional(),
  category_id: z.uuid().optional(),
  source: repeated(
    z.string().regex(/^\d+$/).transform(Number).pipe(codeOf(ExpenseSource)),
  ).optional(),
  status: statusQuery.optional(),
  paid_via: repeated(
    z.string().regex(/^\d+$/).transform(Number).pipe(codeOf(ExpensePaidVia)),
  ).optional(),
  include_deleted: queryBoolean.default(false),
  mine: queryBoolean.default(false),
  q: z.string().min(1).optional(),
  cursor: z.string().min(1).optional(),
  limit: pageLimit,
});

/** `ReasonBody` of P7.EXP.06 / 07 and P7.INC.06 / 07: 1 to 1,000 characters after trimming. */
export const financeReasonBodySchema = z.object({
  reason: z.string().trim().min(1).max(FINANCE_REASON_MAX),
});

/** P7.EXP.08 and P7.INC.08 body: 1 to 10 file ids. */
export const attachBodySchema = z.object({
  attachment_ids: z.array(z.uuid()).min(1).max(FINANCE_ATTACHMENTS_MAX),
});

/** P7.INC.03 body. */
export const incomeCreateSchema = z.object({
  branch_id: branchOrNull,
  category_id: z.uuid(),
  amount: rowAmount,
  income_date: wireDate,
  payment_method_id: z.uuid(),
  description_mm: description.optional(),
  attachment_ids: attachmentIds.optional(),
});

/** P7.INC.04 body. */
export const incomeUpdateSchema = z.object({
  branch_id: branchOrNull.optional(),
  category_id: z.uuid().optional(),
  amount: rowAmount.optional(),
  income_date: wireDate.optional(),
  payment_method_id: z.uuid().optional(),
  description_mm: description.optional(),
  attachment_ids: attachmentIds.optional(),
  expected_updated_at: wireDateTime,
});

/** P7.INC.01 query (no `source`, `paid_via` or `q`; `payment_method_id` instead). */
export const incomeListQuerySchema = z.object({
  branch_id: repeated(z.uuid()).optional(),
  company_wide: queryBoolean.optional(),
  from: wireDate.optional(),
  to: wireDate.optional(),
  category_id: z.uuid().optional(),
  payment_method_id: z.uuid().optional(),
  status: statusQuery.optional(),
  include_deleted: queryBoolean.default(false),
  mine: queryBoolean.default(false),
  cursor: z.string().min(1).optional(),
  limit: pageLimit,
});

/** `actions` of an `Expense` and of a `ManualIncome` (OpenAPI `ExpenseActions`; AD-PERM-02). */
export const expenseActionsSchema = z.strictObject({
  can_edit: z.boolean(),
  can_approve: z.boolean(),
  can_delete: z.boolean(),
  can_attach: z.boolean(),
});
export const incomeActionsSchema = expenseActionsSchema;

const expenseCategoryRef = z.strictObject({
  id: z.uuid(),
  name_mm: z.string(),
  name_en: z.string().nullable().optional(),
  system_code: z.literal([1, 2, 3]).nullable().optional(),
});
const incomeCategoryRef = z.strictObject({
  id: z.uuid(),
  name_mm: z.string(),
  name_en: z.string().nullable().optional(),
});
const paymentMethodRef = z.strictObject({
  id: z.uuid(),
  code: z.string(),
  name_mm: z.string(),
  name_en: z.string().nullable().optional(),
  is_cash: z.boolean(),
  requires_verification: z.boolean().optional(),
});
const attachmentRef = z.strictObject({
  id: z.uuid(),
  file_name: z.string(),
  mime_type: z.string(),
  size_bytes: z.int(),
  created_at: wireDateTime,
});
const originalExpense = z.strictObject({
  id: z.uuid(),
  expense_date: wireDate,
  amount: z.int().min(0),
  cash_out_date: wireDate.nullable().optional(),
});

/** `ExpenseListItem`. `amount` is negative for a source 6 row. */
export const expenseListItemSchema = z.strictObject({
  id: z.uuid(),
  branch_id: z.uuid().nullable(),
  company_wide: z.boolean(),
  category: expenseCategoryRef,
  source: codeOf(ExpenseSource),
  amount: z.int(),
  expense_date: wireDate,
  description_mm: z.string().nullable().optional(),
  paid_via: codeOf(ExpensePaidVia).nullable().optional(),
  status: codeOf(ExpenseStatus),
  requested_by: userRefSchema,
  deleted_at: wireDateTime.nullable().optional(),
  attachment_count: z.int(),
});

/** `Expense`: the list item plus the decision, deletion, links, files and actions. */
export const expenseSchema = expenseListItemSchema.omit({ attachment_count: true }).extend({
  approved_by: userRefSchema.nullable().optional(),
  approved_at: wireDateTime.nullable().optional(),
  rejection_reason: z.string().nullable().optional(),
  deleted_by: userRefSchema.nullable().optional(),
  deletion_reason: z.string().nullable().optional(),
  links: z.strictObject({
    cash_out_id: z.uuid().nullable(),
    purchase_id: z.uuid().nullable(),
    payroll_run_id: z.uuid().nullable(),
    cash_return_id: z.uuid().nullable(),
    original_expense: originalExpense.nullable(),
  }),
  attachments: z.array(attachmentRef),
  actions: expenseActionsSchema,
  created_at: wireDateTime,
  updated_at: wireDateTime,
});

/** `ManualIncomeListItem`. */
export const manualIncomeListItemSchema = z.strictObject({
  id: z.uuid(),
  branch_id: z.uuid().nullable(),
  company_wide: z.boolean(),
  category: incomeCategoryRef,
  amount: z.int().min(0),
  income_date: wireDate,
  payment_method: paymentMethodRef,
  in_drawer: z.boolean(),
  status: codeOf(ManualIncomeStatus),
  requested_by: userRefSchema,
  deleted_at: wireDateTime.nullable().optional(),
  attachment_count: z.int(),
});

/** `ManualIncome`. */
export const manualIncomeSchema = manualIncomeListItemSchema
  .omit({ attachment_count: true })
  .extend({
    description_mm: z.string().nullable().optional(),
    approved_by: userRefSchema.nullable().optional(),
    approved_at: wireDateTime.nullable().optional(),
    rejection_reason: z.string().nullable().optional(),
    deleted_by: userRefSchema.nullable().optional(),
    deletion_reason: z.string().nullable().optional(),
    attachments: z.array(attachmentRef),
    actions: incomeActionsSchema,
    created_at: wireDateTime,
    updated_at: wireDateTime,
  });

export type ExpenseCreate = z.infer<typeof expenseCreateSchema>;
export type ExpenseUpdate = z.infer<typeof expenseUpdateSchema>;
export type ExpenseListQuery = z.infer<typeof expenseListQuerySchema>;
export type FinanceReasonBody = z.infer<typeof financeReasonBodySchema>;
export type AttachBody = z.infer<typeof attachBodySchema>;
export type IncomeCreate = z.infer<typeof incomeCreateSchema>;
export type IncomeUpdate = z.infer<typeof incomeUpdateSchema>;
export type IncomeListQuery = z.infer<typeof incomeListQuerySchema>;
export type ExpenseActions = z.infer<typeof expenseActionsSchema>;
export type IncomeActions = z.infer<typeof incomeActionsSchema>;
export type ExpenseListItem = z.infer<typeof expenseListItemSchema>;
export type Expense = z.infer<typeof expenseSchema>;
export type ManualIncomeListItem = z.infer<typeof manualIncomeListItemSchema>;
export type ManualIncome = z.infer<typeof manualIncomeSchema>;
