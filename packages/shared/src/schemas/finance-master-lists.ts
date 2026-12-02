import { z } from 'zod';

import { FINANCE_LISTS_MAX_ROWS } from '../constants/limits.js';
import {
  CashOutAccountingType,
  CashOutReasonStatus,
  ExpenseCategorySystemCode,
  FinanceCategoryStatus,
  ReceivableKind,
} from '../constants/status.js';
import { codeOf, repeated, wireDateTime } from './wire.js';

// add-finance-master-lists — the three Part 7 master lists: expense and income categories (P7.CAT.01 –
// 12) and cash-out reasons (P7.COR.01 – 06) (API Part 7 §4 · §5 · §14 · OpenAPI part7-finance-closing ·
// tasks 2.1 – 2.2). Request objects are plain z.object: an unknown member — `system_code` on a create
// (P7-RULE-14 "never creates a system row") — is stripped (CG-API-03). A failed bound is the Zod issue
// name (`too_small` / `too_big` / `invalid_type`, API-ERR-03).

/** DB Part 7 v1.2: `name_mm` / `name_en` varchar(150), `sort_order` integer. */
export const FinanceListLimits = {
  NAME_MAX: 150,
  SORT_ORDER_MAX: 2_147_483_647,
} as const;

/** The Myanmar name: required, 1 – 150 characters after trimming (D-DB-04). */
const nameMm = z.string().trim().min(1).max(FinanceListLimits.NAME_MAX);
const blankAsNull = (value: unknown): unknown =>
  typeof value === 'string' && value.trim() === '' ? null : value;
/** The English name: optional, at most 150 characters after trimming, or null; blank is stored as NULL. */
const nameEn = z
  .preprocess(blankAsNull, z.string().trim().max(FinanceListLimits.NAME_MAX).nullable())
  .optional();
const sortOrder = z.int().min(0).max(FinanceListLimits.SORT_ORDER_MAX);

/** `status` repeatable (`status=0&status=1`), digits only: `?status=` is a 400, never status 0. */
const digits = z.string().regex(/^\d+$/).transform(Number);
const includeArchived = z.stringbool({ truthy: ['true'], falsy: ['false'] }).default(false);

/** P7.CAT.01 / 07 query: default ACTIVE only; `include_archived` default false (a management read). */
export const financeCategoryListQuerySchema = z.object({
  status: repeated(digits.pipe(codeOf(FinanceCategoryStatus))).default([
    FinanceCategoryStatus.ACTIVE,
  ]),
  include_archived: includeArchived,
});
/** P7.COR.01 query. */
export const cashOutReasonListQuerySchema = z.object({
  status: repeated(digits.pipe(codeOf(CashOutReasonStatus))).default([CashOutReasonStatus.ACTIVE]),
  include_archived: includeArchived,
});

/** P7.CAT.02 / 08 body; `sort_order` absent = placed last; a sent `system_code` is stripped. */
export const financeCategoryCreateSchema = z.object({
  name_mm: nameMm,
  name_en: nameEn,
  sort_order: sortOrder.optional(),
});

/** P7.CAT.03 / 09 body: every member optional except `expected_updated_at` (API-IDEM-04). */
export const financeCategoryUpdateSchema = z.object({
  name_mm: nameMm.optional(),
  name_en: nameEn,
  status: codeOf(FinanceCategoryStatus).optional(),
  expected_updated_at: wireDateTime,
});

/** P7.CAT.06 / 12 and P7.COR.06 body: the ids of every non-archived row in the new order (the service checks the set). */
export const financeCategoryOrderSchema = z.object({
  ids: z.array(z.uuid()).min(1).max(FINANCE_LISTS_MAX_ROWS),
});
export const cashOutReasonOrderSchema = financeCategoryOrderSchema;

/** The members of a reason that its accounting type constrains (DB `cash_out_reasons_type_fields_chk`). */
export interface ReasonFields {
  readonly accounting_type: CashOutAccountingType;
  readonly expense_category_id?: string | null | undefined;
  readonly receivable_kind?: number | null | undefined;
}

const isSet = (value: unknown): boolean => value !== null && value !== undefined;

/**
 * Type ⇔ fields (P7-RULE-13): types 1 and 4 carry a category and no kind, type 2 a kind and no category,
 * type 3 neither. Returns the first offending member in the order `accounting_type`,
 * `expense_category_id`, `receivable_kind` (design D6), or null when the row fits. The service applies it
 * to the merged row of an update.
 */
export function reasonFieldsIssue(
  row: ReasonFields,
): 'accounting_type' | 'expense_category_id' | 'receivable_kind' | null {
  const hasCategory = isSet(row.expense_category_id);
  const hasKind = isSet(row.receivable_kind);
  switch (row.accounting_type) {
    case CashOutAccountingType.EXPENSE:
    case CashOutAccountingType.MUST_RETURN:
      if (!hasCategory) return 'expense_category_id';
      return hasKind ? 'receivable_kind' : null;
    case CashOutAccountingType.EMPLOYEE_BALANCE:
      if (hasCategory) return 'expense_category_id';
      return hasKind ? null : 'receivable_kind';
    case CashOutAccountingType.CASH_MOVEMENT:
      if (hasCategory) return 'expense_category_id';
      return hasKind ? 'receivable_kind' : null;
  }
}

const accountingType = codeOf(CashOutAccountingType);
const categoryId = z.uuid().nullish();
const receivableKind = codeOf(ReceivableKind).nullish();

/** P7.COR.02 body: the four type ⇔ field rules, the first offending member named in `errors[]`. */
export const cashOutReasonCreateSchema = z
  .object({
    name_mm: nameMm,
    name_en: nameEn,
    accounting_type: accountingType,
    expense_category_id: categoryId,
    receivable_kind: receivableKind,
    sort_order: sortOrder.optional(),
  })
  .superRefine((body, ctx) => {
    const member = reasonFieldsIssue(body);
    if (member !== null) ctx.addIssue({ code: 'custom', path: [member] });
  });

/**
 * P7.COR.03 body: every member optional except `expected_updated_at`; the merged row's type check, the
 * used-reason lock and the system reason are the service's (409 `reason_in_use` / `system_row`).
 */
export const cashOutReasonUpdateSchema = z.object({
  name_mm: nameMm.optional(),
  name_en: nameEn,
  accounting_type: accountingType.optional(),
  expense_category_id: categoryId,
  receivable_kind: receivableKind,
  status: codeOf(CashOutReasonStatus).optional(),
  expected_updated_at: wireDateTime,
});

const rowCommon = {
  id: z.uuid(),
  name_mm: z.string(),
  name_en: z.string().nullable(),
  sort_order: z.int(),
  archived_at: wireDateTime.nullable(),
  updated_at: wireDateTime,
};

/** API Part 7 §14 `ExpenseCategory`: the answer of every P7.CAT.01 – 06 item, strict. */
export const expenseCategorySchema = z.strictObject({
  ...rowCommon,
  system_code: codeOf(ExpenseCategorySystemCode).nullable(),
  is_system: z.boolean(),
  status: codeOf(FinanceCategoryStatus),
});

/** API Part 7 §14 `IncomeCategory`. */
export const incomeCategorySchema = z.strictObject({
  ...rowCommon,
  status: codeOf(FinanceCategoryStatus),
});

/** API Part 7 §14 `CashOutReason`; `used_count` is a count only — no amount, branch or person (owner CM5). */
export const cashOutReasonSchema = z.strictObject({
  ...rowCommon,
  accounting_type: accountingType,
  expense_category: z
    .strictObject({
      id: z.uuid(),
      name_mm: z.string(),
      name_en: z.string().nullable(),
      system_code: codeOf(ExpenseCategorySystemCode).nullable(),
    })
    .nullable(),
  receivable_kind: codeOf(ReceivableKind).nullable(),
  status: codeOf(CashOutReasonStatus),
  is_system: z.boolean(),
  used_count: z.int().min(0),
});

export type FinanceCategoryListQuery = z.infer<typeof financeCategoryListQuerySchema>;
export type CashOutReasonListQuery = z.infer<typeof cashOutReasonListQuerySchema>;
export type FinanceCategoryCreate = z.infer<typeof financeCategoryCreateSchema>;
export type FinanceCategoryUpdate = z.infer<typeof financeCategoryUpdateSchema>;
export type FinanceCategoryOrder = z.infer<typeof financeCategoryOrderSchema>;
export type CashOutReasonCreate = z.infer<typeof cashOutReasonCreateSchema>;
export type CashOutReasonUpdate = z.infer<typeof cashOutReasonUpdateSchema>;
export type CashOutReasonOrder = z.infer<typeof cashOutReasonOrderSchema>;
export type ExpenseCategory = z.infer<typeof expenseCategorySchema>;
export type IncomeCategory = z.infer<typeof incomeCategorySchema>;
export type CashOutReason = z.infer<typeof cashOutReasonSchema>;
