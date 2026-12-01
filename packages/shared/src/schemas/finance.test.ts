import { describe, expect, it } from 'vitest';

import {
  attachBodySchema,
  expenseCreateSchema,
  expenseListQuerySchema,
  expenseUpdateSchema,
  financeReasonBodySchema,
  incomeCreateSchema,
  incomeListQuerySchema,
  incomeUpdateSchema,
} from './finance.js';

// add-expenses-incomes tasks 1.6 and 1.7 — the request schemas at each bound (OpenAPI Part 7
// `ExpenseCreate` / `IncomeCreate` / `ReasonBody`; API-ERR-03 · CG-API-03).
const B3 = '3f9a2c1e-5b7d-4e8f-9a0b-1c2d3e4f5a6b';
const CATEGORY = '7c8d9e0f-1a2b-4c3d-8e4f-5a6b7c8d9e0f';
const METHOD = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const FILE = '1b2c3d4e-5f6a-4b7c-8d9e-0f1a2b3c4d5e';
const STAMP = '2026-10-05T11:05:00+06:30';

const expense = {
  branch_id: B3,
  category_id: CATEGORY,
  amount: 150_000,
  expense_date: '2026-10-05',
  paid_via: 1,
};
const income = {
  branch_id: B3,
  category_id: CATEGORY,
  amount: 20_000,
  income_date: '2026-10-05',
  payment_method_id: METHOD,
};
const files = (n: number) => Array.from({ length: n }, () => FILE);

describe('ExpenseCreate', () => {
  it('accepts the electricity bill and a company-wide row (branch_id null)', () => {
    expect(expenseCreateSchema.safeParse(expense).success).toBe(true);
    expect(expenseCreateSchema.safeParse({ ...expense, branch_id: null }).success).toBe(true);
  });

  it.each([
    [0, false],
    [1, true],
    [1_000_000_000, true],
    [1_000_000_001, false],
    [1.5, false],
    [-5, false],
  ])('amount %s → accepted %s', (amount, ok) => {
    expect(expenseCreateSchema.safeParse({ ...expense, amount }).success).toBe(ok);
  });

  it.each([
    [0, false],
    [1, true],
    [3, true],
    [4, false],
  ])('paid_via %s → accepted %s', (paidVia, ok) => {
    expect(expenseCreateSchema.safeParse({ ...expense, paid_via: paidVia }).success).toBe(ok);
  });

  it('holds the description at 2,000 characters', () => {
    const at = { ...expense, description_mm: 'a'.repeat(2_000) };
    const over = { ...expense, description_mm: 'a'.repeat(2_001) };
    expect(expenseCreateSchema.safeParse(at).success).toBe(true);
    expect(expenseCreateSchema.safeParse(over).success).toBe(false);
    expect(expenseCreateSchema.safeParse({ ...expense, description_mm: null }).success).toBe(true);
  });

  it('holds the files at 10', () => {
    expect(expenseCreateSchema.safeParse({ ...expense, attachment_ids: files(10) }).success).toBe(
      true,
    );
    expect(expenseCreateSchema.safeParse({ ...expense, attachment_ids: files(11) }).success).toBe(
      false,
    );
  });

  it('refuses a missing required member and a bad date', () => {
    expect(expenseCreateSchema.safeParse({ ...expense, category_id: undefined }).success).toBe(
      false,
    );
    expect(expenseCreateSchema.safeParse({ ...expense, expense_date: '05/10/2026' }).success).toBe(
      false,
    );
  });

  it('strips what the server decides: status, source, requester', () => {
    const parsed = expenseCreateSchema.parse({
      ...expense,
      status: 2,
      source: 4,
      requested_by_user_id: B3,
    });
    expect(parsed).toStrictEqual(expense);
  });
});

describe('ExpenseUpdate', () => {
  it('needs expected_updated_at and nothing else', () => {
    expect(expenseUpdateSchema.safeParse({ expected_updated_at: STAMP }).success).toBe(true);
    expect(expenseUpdateSchema.safeParse({ amount: 1 }).success).toBe(false);
  });

  it('checks the members it is given at the same bounds', () => {
    const base = { expected_updated_at: STAMP };
    expect(expenseUpdateSchema.safeParse({ ...base, amount: 0 }).success).toBe(false);
    expect(expenseUpdateSchema.safeParse({ ...base, paid_via: 4 }).success).toBe(false);
    expect(expenseUpdateSchema.safeParse({ ...base, branch_id: null }).success).toBe(true);
  });
});

describe('ExpenseListQuery', () => {
  it('defaults the limit to 25 and the flags to false', () => {
    const parsed = expenseListQuerySchema.parse({});
    expect(parsed.limit).toBe(25);
    expect(parsed.include_deleted).toBe(false);
    expect(parsed.mine).toBe(false);
  });

  it.each([
    ['0', false],
    ['1', true],
    ['100', true],
    ['101', false],
  ])('limit %s → accepted %s', (limit, ok) => {
    expect(expenseListQuerySchema.safeParse({ limit }).success).toBe(ok);
  });

  it('reads repeatable members as lists', () => {
    const parsed = expenseListQuerySchema.parse({
      branch_id: [B3, CATEGORY],
      source: ['1', '4'],
      status: '1',
      paid_via: ['1', '3'],
    });
    expect(parsed.branch_id).toStrictEqual([B3, CATEGORY]);
    expect(parsed.source).toStrictEqual([1, 4]);
    expect(parsed.status).toStrictEqual([1]);
    expect(parsed.paid_via).toStrictEqual([1, 3]);
  });

  it('refuses a source of 7, a status of 0 and a blank status', () => {
    expect(expenseListQuerySchema.safeParse({ source: '7' }).success).toBe(false);
    expect(expenseListQuerySchema.safeParse({ status: '0' }).success).toBe(false);
    expect(expenseListQuerySchema.safeParse({ status: '' }).success).toBe(false);
  });
});

describe('ReasonBody and AttachBody', () => {
  it('trims the reason and holds it at 1 – 1,000 characters', () => {
    expect(financeReasonBodySchema.parse({ reason: '  Entered twice ' })).toStrictEqual({
      reason: 'Entered twice',
    });
    expect(financeReasonBodySchema.safeParse({ reason: '   ' }).success).toBe(false);
    expect(financeReasonBodySchema.safeParse({ reason: 'a'.repeat(1_000) }).success).toBe(true);
    expect(financeReasonBodySchema.safeParse({ reason: 'a'.repeat(1_001) }).success).toBe(false);
    expect(financeReasonBodySchema.safeParse({}).success).toBe(false);
  });

  it('takes 1 to 10 file ids', () => {
    expect(attachBodySchema.safeParse({ attachment_ids: [] }).success).toBe(false);
    expect(attachBodySchema.safeParse({ attachment_ids: files(1) }).success).toBe(true);
    expect(attachBodySchema.safeParse({ attachment_ids: files(10) }).success).toBe(true);
    expect(attachBodySchema.safeParse({ attachment_ids: files(11) }).success).toBe(false);
    expect(attachBodySchema.safeParse({ attachment_ids: ['nope'] }).success).toBe(false);
  });
});

describe('IncomeCreate and IncomeUpdate', () => {
  it('accepts the old chair and a company-wide row; the cash and branch rule is the service rule', () => {
    expect(incomeCreateSchema.safeParse(income).success).toBe(true);
    expect(incomeCreateSchema.safeParse({ ...income, branch_id: null }).success).toBe(true);
  });

  it.each([
    [0, false],
    [1, true],
    [1_000_000_000, true],
    [1_000_000_001, false],
  ])('amount %s → accepted %s', (amount, ok) => {
    expect(incomeCreateSchema.safeParse({ ...income, amount }).success).toBe(ok);
  });

  it('needs the method and the date; holds the description and files', () => {
    expect(incomeCreateSchema.safeParse({ ...income, payment_method_id: undefined }).success).toBe(
      false,
    );
    expect(incomeCreateSchema.safeParse({ ...income, income_date: '2026-13-01' }).success).toBe(
      false,
    );
    expect(
      incomeCreateSchema.safeParse({ ...income, description_mm: 'a'.repeat(2_001) }).success,
    ).toBe(false);
    expect(incomeCreateSchema.safeParse({ ...income, attachment_ids: files(11) }).success).toBe(
      false,
    );
  });

  it('strips the status the server decides', () => {
    expect(incomeCreateSchema.parse({ ...income, status: 2 })).toStrictEqual(income);
  });

  it('IncomeUpdate needs expected_updated_at', () => {
    expect(incomeUpdateSchema.safeParse({ expected_updated_at: STAMP }).success).toBe(true);
    expect(incomeUpdateSchema.safeParse({ amount: 5 }).success).toBe(false);
    expect(incomeUpdateSchema.safeParse({ expected_updated_at: STAMP, amount: 0 }).success).toBe(
      false,
    );
  });
});

describe('IncomeListQuery', () => {
  it('defaults and bounds the limit like the expense list', () => {
    expect(incomeListQuerySchema.parse({}).limit).toBe(25);
    expect(incomeListQuerySchema.safeParse({ limit: '101' }).success).toBe(false);
    expect(incomeListQuerySchema.safeParse({ limit: '0' }).success).toBe(false);
  });

  it('reads status and payment_method_id', () => {
    const parsed = incomeListQuerySchema.parse({ status: ['1', '2'], payment_method_id: METHOD });
    expect(parsed.status).toStrictEqual([1, 2]);
    expect(parsed.payment_method_id).toBe(METHOD);
  });
});
