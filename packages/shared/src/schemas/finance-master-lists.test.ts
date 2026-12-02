import { describe, expect, it } from 'vitest';
import type { z } from 'zod';

import { CashOutAccountingType as Type } from '../constants/status.js';
import {
  FinanceListLimits,
  cashOutReasonCreateSchema as reasonCreate,
  cashOutReasonListQuerySchema as reasonQuery,
  cashOutReasonOrderSchema as reasonOrder,
  cashOutReasonSchema,
  cashOutReasonUpdateSchema as reasonUpdate,
  financeCategoryCreateSchema as create,
  financeCategoryListQuerySchema as listQuery,
  financeCategoryOrderSchema as order,
  financeCategoryUpdateSchema as update,
  expenseCategorySchema,
  incomeCategorySchema,
  reasonFieldsIssue,
} from './finance-master-lists.js';

// add-finance-master-lists tasks 2.1 – 2.2 — the P7.CAT / P7.COR schemas at each bound (API-ERR-03 ·
// CG-API-03 · design D6) and the scenarios they decide alone: the name and order bounds, the four type
// ⇔ field rules with the first offending member (P7-RULE-13).

/** The issues of a refused value as `<path>:<code>`. */
function fails(schema: z.ZodType, value: unknown): string[] {
  const result = schema.safeParse(value);
  if (result.success) throw new Error(`expected a failure for ${JSON.stringify(value)}`);
  return result.error.issues.map(({ code, path }) => `${path.join('.')}:${code}`);
}

const AT = '2026-10-05T10:00:00.000+06:30';
const ID = '0199b2a4-6c00-7000-8000-000000000001';
const CAT = '0199b2a4-6c00-7000-8000-000000000002';
const MAX = FinanceListLimits.SORT_ORDER_MAX;
const type3 = { accounting_type: Type.CASH_MOVEMENT };

describe('financeCategoryCreateSchema (P7.CAT.02 / 08)', () => {
  it('Scenario: a new category — names trimmed, sort_order left to the service, system_code stripped', () => {
    const body = { name_mm: ' Cleaning supplies ', name_en: 'Cleaning supplies' };
    expect(create.parse({ ...body, system_code: 1 })).toStrictEqual({
      name_mm: 'Cleaning supplies',
      name_en: 'Cleaning supplies',
    });
  });

  it('name_mm: 150 passes, 151 is too_big, blank is too_small, missing is invalid_type', () => {
    expect(create.parse({ name_mm: 'မ'.repeat(150) }).name_mm).toHaveLength(150);
    expect(fails(create, { name_mm: 'မ'.repeat(151) })).toStrictEqual(['name_mm:too_big']);
    expect(fails(create, { name_mm: '   ' })).toStrictEqual(['name_mm:too_small']);
    expect(fails(create, {})).toStrictEqual(['name_mm:invalid_type']);
  });

  it('name_en: 150 or null pass, blank is null, 151 is too_big', () => {
    expect(create.parse({ name_mm: 'x', name_en: 'P'.repeat(150) }).name_en).toHaveLength(150);
    expect(create.parse({ name_mm: 'x', name_en: null }).name_en).toBeNull();
    expect(create.parse({ name_mm: 'x', name_en: '  ' }).name_en).toBeNull();
    expect(fails(create, { name_mm: 'x', name_en: 'P'.repeat(151) })).toStrictEqual([
      'name_en:too_big',
    ]);
  });

  it('sort_order: 0 and 2,147,483,647 pass; −1, 2,147,483,648 and 1.5 are refused', () => {
    for (const sortOrder of [0, MAX])
      expect(create.parse({ name_mm: 'x', sort_order: sortOrder }).sort_order).toBe(sortOrder);
    expect(fails(create, { name_mm: 'x', sort_order: -1 })).toStrictEqual(['sort_order:too_small']);
    expect(fails(create, { name_mm: 'x', sort_order: MAX + 1 })).toStrictEqual([
      'sort_order:too_big',
    ]);
    expect(fails(create, { name_mm: 'x', sort_order: 1.5 })).toStrictEqual([
      'sort_order:invalid_type',
    ]);
  });
});

describe('financeCategoryUpdateSchema (P7.CAT.03 / 09)', () => {
  it('takes the members sent and nothing else; sort_order and system_code are stripped', () => {
    const body = { name_en: 'Salaries', status: 1, expected_updated_at: AT };
    expect(update.parse(body)).toStrictEqual(body);
    expect(update.parse({ sort_order: 3, system_code: 2, expected_updated_at: AT })).toStrictEqual({
      expected_updated_at: AT,
    });
  });

  it('a missing expected_updated_at is invalid_type; one without an offset invalid_format', () => {
    expect(fails(update, { name_en: 'x' })).toStrictEqual(['expected_updated_at:invalid_type']);
    expect(fails(update, { expected_updated_at: '2026-10-05T10:00:00' })).toStrictEqual([
      'expected_updated_at:invalid_format',
    ]);
  });

  it('status 0 and 1 pass, 2 is refused; the name bounds of the create apply', () => {
    for (const status of [0, 1])
      expect(update.parse({ status, expected_updated_at: AT }).status).toBe(status);
    expect(fails(update, { status: 2, expected_updated_at: AT })).toStrictEqual([
      'status:invalid_value',
    ]);
    const body = { name_mm: ' ', name_en: 'P'.repeat(151), expected_updated_at: AT };
    expect(fails(update, body)).toStrictEqual(['name_mm:too_small', 'name_en:too_big']);
  });
});

describe('financeCategoryOrderSchema and cashOutReasonOrderSchema (P7.CAT.06 / 12 · P7.COR.06)', () => {
  it('takes the ids in order; empty is too_small, a non-UUID invalid_format, missing invalid_type', () => {
    expect(order.parse({ ids: [ID] })).toStrictEqual({ ids: [ID] });
    expect(reasonOrder.parse({ ids: [ID, CAT] })).toStrictEqual({ ids: [ID, CAT] });
    expect(fails(order, { ids: [] })).toStrictEqual(['ids:too_small']);
    expect(fails(order, { ids: Array<string>(1001).fill(ID) })).toStrictEqual(['ids:too_big']);
    expect(fails(order, { ids: [ID, 'other'] })).toStrictEqual(['ids.1:invalid_format']);
    expect(fails(order, {})).toStrictEqual(['ids:invalid_type']);
  });
});

describe('financeCategoryListQuerySchema and cashOutReasonListQuerySchema (P7.CAT.01 · P7.COR.01)', () => {
  it.each([listQuery, reasonQuery])('without parameters: ACTIVE only, archived left out', (q) => {
    expect(q.parse({})).toStrictEqual({ status: [1], include_archived: false });
  });

  it.each([listQuery, reasonQuery])('status repeats; include_archived is true or false', (q) => {
    expect(q.parse({ status: '0' }).status).toStrictEqual([0]);
    expect(q.parse({ status: ['0', '1'], include_archived: 'true' })).toStrictEqual({
      status: [0, 1],
      include_archived: true,
    });
  });

  it.each([listQuery, reasonQuery])('a blank, signed or unknown status is refused', (q) => {
    for (const status of ['', '2', '-1', 'x']) expect(q.safeParse({ status }).success).toBe(false);
    expect(q.safeParse({ include_archived: 'yes' }).success).toBe(false);
  });
});

describe('reasonFieldsIssue and cashOutReasonCreateSchema (P7.COR.02 · P7-RULE-13)', () => {
  const base = { name_mm: 'ရေဖိုး', name_en: 'Water bill' };

  it('Scenario: a reason of each type — 1 and 4 with a category, 2 with a kind, 3 bare', () => {
    expect(reasonCreate.parse({ ...base, accounting_type: 1, expense_category_id: CAT })).toEqual({
      ...base,
      accounting_type: 1,
      expense_category_id: CAT,
    });
    expect(
      reasonCreate.safeParse({ ...base, accounting_type: 2, receivable_kind: 2 }).success,
    ).toBe(true);
    expect(reasonCreate.safeParse({ ...base, ...type3 }).success).toBe(true);
    expect(
      reasonCreate.safeParse({ ...base, accounting_type: 4, expense_category_id: CAT }).success,
    ).toBe(true);
    expect(
      reasonCreate.safeParse({ ...base, ...type3, sort_order: 12, receivable_kind: null }).success,
    ).toBe(true);
  });

  it('Scenario: fields that do not fit the type — the first offending member', () => {
    const first = (body: object) => fails(reasonCreate, { ...base, ...body });
    expect(first({ accounting_type: 2 })).toStrictEqual(['receivable_kind:custom']);
    expect(first({ ...type3, expense_category_id: CAT })).toStrictEqual([
      'expense_category_id:custom',
    ]);
    expect(first({ accounting_type: 1 })).toStrictEqual(['expense_category_id:custom']);
    expect(
      first({ accounting_type: 4, expense_category_id: CAT, receivable_kind: 1 }),
    ).toStrictEqual(['receivable_kind:custom']);
    expect(first({ accounting_type: 5 })).toStrictEqual(['accounting_type:invalid_value']);
    expect(first({ ...type3, receivable_kind: 1 })).toStrictEqual(['receivable_kind:custom']);
    expect(first({ accounting_type: 2, receivable_kind: 3 })).toStrictEqual([
      'receivable_kind:invalid_value',
    ]);
  });

  it('a type 2 row with a category names expense_category_id before receivable_kind', () => {
    const row = { accounting_type: Type.EMPLOYEE_BALANCE, expense_category_id: CAT };
    expect(reasonFieldsIssue(row)).toBe('expense_category_id');
    expect(reasonFieldsIssue({ ...row, expense_category_id: null, receivable_kind: 1 })).toBeNull();
  });

  it('the name and order bounds are the category ones; sort_order is optional', () => {
    expect(fails(reasonCreate, { ...type3, name_mm: 'မ'.repeat(151) })).toStrictEqual([
      'name_mm:too_big',
    ]);
    expect(fails(reasonCreate, { ...type3, name_mm: ' ' })).toStrictEqual(['name_mm:too_small']);
    expect(fails(reasonCreate, { ...base, ...type3, name_en: 'P'.repeat(151) })).toStrictEqual([
      'name_en:too_big',
    ]);
    for (const place of [0, MAX])
      expect(reasonCreate.parse({ ...base, ...type3, sort_order: place }).sort_order).toBe(place);
    expect(fails(reasonCreate, { ...base, ...type3, sort_order: -1 })).toStrictEqual([
      'sort_order:too_small',
    ]);
    expect(fails(reasonCreate, { ...base, ...type3, sort_order: MAX + 1 })).toStrictEqual([
      'sort_order:too_big',
    ]);
  });
});

describe('cashOutReasonUpdateSchema (P7.COR.03)', () => {
  it('takes the members sent; the type check of the merged row is the service’s', () => {
    const body = { accounting_type: 3, expected_updated_at: AT };
    expect(reasonUpdate.parse(body)).toStrictEqual(body);
    const withNulls = { expense_category_id: null, receivable_kind: null, expected_updated_at: AT };
    expect(reasonUpdate.parse(withNulls)).toStrictEqual(withNulls);
  });

  it('refuses a missing stamp, an unknown type or status, a non-UUID category', () => {
    expect(fails(reasonUpdate, { name_en: 'x' })).toStrictEqual([
      'expected_updated_at:invalid_type',
    ]);
    expect(
      fails(reasonUpdate, {
        accounting_type: 5,
        status: 2,
        receivable_kind: 3,
        expense_category_id: 'x',
        expected_updated_at: AT,
      }),
    ).toStrictEqual([
      'accounting_type:invalid_value',
      'expense_category_id:invalid_format',
      'receivable_kind:invalid_value',
      'status:invalid_value',
    ]);
  });
});

describe('the DTO schemas (API Part 7 §14)', () => {
  const row = { id: ID, name_mm: 'a', name_en: null, sort_order: 1, archived_at: null };

  it('ExpenseCategory and IncomeCategory are strict, with the millisecond updated_at', () => {
    const expense = { ...row, system_code: 3, is_system: true, status: 1, updated_at: AT };
    expect(expenseCategorySchema.parse(expense)).toStrictEqual(expense);
    expect(expenseCategorySchema.safeParse({ ...expense, system_code: 4 }).success).toBe(false);
    const income = { ...row, status: 0, updated_at: AT };
    expect(incomeCategorySchema.parse(income)).toStrictEqual(income);
    expect(incomeCategorySchema.safeParse({ ...income, is_system: false }).success).toBe(false);
  });

  it('CashOutReason carries the category object, is_system and a count only', () => {
    const item = {
      ...row,
      accounting_type: 1,
      expense_category: { id: CAT, name_mm: 'b', name_en: 'Staff meals', system_code: null },
      receivable_kind: null,
      status: 1,
      is_system: false,
      used_count: 3,
      updated_at: AT,
    };
    expect(cashOutReasonSchema.parse(item)).toStrictEqual(item);
    expect(cashOutReasonSchema.safeParse({ ...item, amount: 5 }).success).toBe(false);
    expect(cashOutReasonSchema.safeParse({ ...item, used_count: -1 }).success).toBe(false);
    expect(
      cashOutReasonSchema.parse({ ...item, expense_category: null, accounting_type: 3 }),
    ).toMatchObject({ expense_category: null });
  });
});
