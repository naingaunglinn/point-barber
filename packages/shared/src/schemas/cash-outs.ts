import { z } from 'zod';

import { CashOutAccountingType, CashOutState, DailyClosingStatus } from '../constants/status.js';

import { listQuerySchema } from './list-query.js';
import { codeOf, repeated, userRefSchema, wireAmount, wireDate, wireDateTime } from './wire.js';

// add-cash-outs-returns — cash outs and cash returns, P7.CSO.01 – 06 and P7.CRT.01 – 03 (API Part 7 §3 ·
// OpenAPI Part 7 `CashOutCreate`, `CashOutUpdate`, `CashReturn`, `CashReturnCreate`, `CashOutListItem`,
// `CashOut`, `CashOutReduced`). Amounts are whole MMK as JSON integers (D-PLT-04 · CG-MONEY-02): `z.int()`
// refuses 3500.5 and "3500". A blank `edit_reason` / `reason` fails here (`too_small`) and the controller
// answers it as 400 `reason_required` (design D11).

export const CashOutLimits = {
  AMOUNT_MAX: 1_000_000_000,
  NOTE_MAX: 1_000,
  TAKER_NAME_MAX: 200,
  REASON_MAX: 1_000,
  QUERY_MAX: 200,
} as const;

const requestAmount = z.int().min(1).max(CashOutLimits.AMOUNT_MAX);
const note = z.string().max(CashOutLimits.NOTE_MAX);
/** A reason that is typed by the caller: trimmed, 1 – 1,000 characters. */
const reasonText = z.string().trim().min(1).max(CashOutLimits.REASON_MAX);

const takerFields = {
  taken_by_user_id: z.uuid().nullish(),
  taken_by_name: z.string().max(CashOutLimits.TAKER_NAME_MAX).nullish(),
  expected_return_date: wireDate.nullish(),
};

/** The receivable terms of a type 2 cash out (Part 5 `Receivables.issue` input). */
export const cashOutReceivableSchema = z.object({
  installment_amount: z.int().min(1).nullish(),
  repayment_start_date: wireDate.nullish(),
});

/**
 * P7.CSO.03 body. The members of another accounting type are refused after the reason is read
 * (`fieldsByType`, design D6), not here: the schema cannot know the type.
 */
export const cashOutCreateSchema = z.object({
  branch_id: z.uuid(),
  reason_id: z.uuid(),
  amount: requestAmount,
  note: note.nullish(),
  occurred_at: wireDateTime.optional(),
  ...takerFields,
  employee_id: z.uuid().nullish(),
  receivable: cashOutReceivableSchema.nullish(),
});

/** P7.CSO.05 body: every member optional but the reason of the edit, which has no column (audit row). */
export const cashOutUpdateSchema = z.object({
  amount: requestAmount.optional(),
  note: note.nullish(),
  occurred_at: wireDateTime.optional(),
  reason_id: z.uuid().optional(),
  ...takerFields,
  edit_reason: reasonText,
});

/** P7.CSO.06 and P7.CRT.03 body: the cancel reason lives in the row and the audit row. */
export const cashCancelSchema = z.object({ reason: reasonText });

/** P7.CRT.02 body: `branch_id` is the returning drawer, default the cash out's branch. */
export const cashReturnCreateSchema = z.object({
  branch_id: z.uuid().nullish(),
  amount: requestAmount,
  returned_at: wireDateTime.optional(),
  note: note.nullish(),
});

const bool = z.stringbool({ truthy: ['true'], falsy: ['false'] });
const codes = <const T extends Record<string, number>>(set: T) =>
  repeated(z.string().regex(/^\d+$/).transform(Number).pipe(codeOf(set)));

/** P7.CSO.01 query: repeatables, `limit` ≤ 100 (API-LIM-03), `mine`, `q`. */
export const cashOutListQuerySchema = listQuerySchema.extend({
  branch_id: repeated(z.uuid()).optional(),
  from: wireDate.optional(),
  to: wireDate.optional(),
  accounting_type: codes(CashOutAccountingType).optional(),
  reason_id: z.uuid().optional(),
  state: repeated(z.enum(CashOutState)).optional(),
  employee_id: z.uuid().optional(),
  mine: bool.optional(),
  q: z.string().trim().min(1).max(CashOutLimits.QUERY_MAX).optional(),
});

/** P7.CRT.01 query. */
export const cashReturnListQuerySchema = listQuerySchema.extend({
  branch_id: repeated(z.uuid()).optional(),
  from: wireDate.optional(),
  to: wireDate.optional(),
  cash_out_id: z.uuid().optional(),
  include_cancelled: bool.default(false),
});

/** P7.CSO.02 query: no paging (the read has a ceiling instead). */
export const toBeReturnedQuerySchema = z.object({
  branch_id: repeated(z.uuid()).optional(),
  taken_by_user_id: z.uuid().optional(),
  mine: bool.optional(),
});

// Responses (OpenAPI Part 7). The presenter always sends every member, so the nullable ones are required
// here too; the contract's `required` list is a subset (parity test).

const accountingType = codeOf(CashOutAccountingType);
const state = z.enum(CashOutState);

const reasonRef = z.strictObject({
  id: z.uuid(),
  name_mm: z.string(),
  name_en: z.string().nullable(),
});

const takenBy = z.strictObject({
  user_id: z.uuid().nullable().optional(),
  display_name: z.string(),
});

const employeeRef = z.strictObject({ id: z.uuid(), display_name: z.string() });

/** `CashReturn` (P7.CRT.01 – 03). */
export const cashReturnSchema = z.strictObject({
  id: z.uuid(),
  cash_out_id: z.uuid(),
  branch_id: z.uuid(),
  amount: wireAmount,
  returned_at: wireDateTime,
  business_date: wireDate,
  received_by: userRefSchema,
  note: z.string().nullable(),
  reversal_expense_id: z.uuid().nullable(),
  cancelled_at: wireDateTime.nullable(),
  cancelled_by: userRefSchema.nullable(),
  cancel_reason: z.string().nullable(),
  created_at: wireDateTime,
});

const listMembers = {
  id: z.uuid(),
  branch_id: z.uuid(),
  reason: reasonRef,
  accounting_type: accountingType,
  amount: wireAmount,
  note: z.string().nullable(),
  occurred_at: wireDateTime,
  business_date: wireDate,
  recorded_by: userRefSchema,
  taken_by: takenBy.nullable(),
  employee: employeeRef.nullable(),
  employee_hidden: z.boolean(),
  returned_amount: wireAmount,
  outstanding_amount: wireAmount,
  state,
};

/** `CashOutListItem` (P7.CSO.01). */
export const cashOutListItemSchema = z.strictObject(listMembers);

/** `CashOut` (P7.CSO.02 – 06). */
export const cashOutSchema = z.strictObject({
  ...listMembers,
  expected_return_date: wireDate.nullable(),
  receivable_id: z.uuid().nullable(),
  expense_id: z.uuid().nullable(),
  conversion_expense_id: z.uuid().nullable(),
  age_days: z.int().nullable(),
  converted_expense_at: wireDateTime.nullable(),
  settled_at: wireDateTime.nullable(),
  cancelled_at: wireDateTime.nullable(),
  cancelled_by: userRefSchema.nullable(),
  cancel_reason: z.string().nullable(),
  returns: z.array(cashReturnSchema),
  day_status: codeOf(DailyClosingStatus),
  actions: z.strictObject({
    can_edit: z.boolean(),
    can_cancel: z.boolean(),
    can_return: z.boolean(),
  }),
  created_at: wireDateTime,
});

/** `CashOutReduced`: what a returner without view of the cash out gets (P7-RULE-11 · R2-25). */
export const cashOutReducedSchema = z.strictObject({
  id: z.uuid(),
  branch_id: z.uuid(),
  accounting_type: accountingType,
  state,
  outstanding_amount: wireAmount,
  reduced: z.literal(true),
  returns: z.array(cashReturnSchema),
});

/** P7.CSO.02 answer: the owed list and its totals. */
export const toBeReturnedSchema = z.strictObject({
  items: z.array(cashOutSchema),
  totals: z.strictObject({ outstanding_amount: wireAmount, count: z.int().min(0) }),
});

export type CashOutCreate = z.infer<typeof cashOutCreateSchema>;
export type CashOutUpdate = z.infer<typeof cashOutUpdateSchema>;
export type CashCancel = z.infer<typeof cashCancelSchema>;
export type CashReturnCreate = z.infer<typeof cashReturnCreateSchema>;
export type CashOut = z.infer<typeof cashOutSchema>;
export type CashOutListItem = z.infer<typeof cashOutListItemSchema>;
export type CashOutReduced = z.infer<typeof cashOutReducedSchema>;
export type CashReturn = z.infer<typeof cashReturnSchema>;
export type CashOutListQuery = z.infer<typeof cashOutListQuerySchema>;
export type CashReturnListQuery = z.infer<typeof cashReturnListQuerySchema>;
export type ToBeReturnedQuery = z.infer<typeof toBeReturnedQuerySchema>;
export type ToBeReturned = z.infer<typeof toBeReturnedSchema>;
