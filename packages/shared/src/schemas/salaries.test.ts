import { describe, expect, it } from 'vitest';

import {
  allocationSharesSchema,
  payrollCategoryCreateSchema,
  payrollCategoryListQuerySchema,
  payrollCategoryUpdateSchema,
  salaryReasonBodySchema,
  reasonSchema,
  salaryEndSchema,
  salaryOverviewQuerySchema,
  salarySetSchema,
} from './salaries.js';

// add-salaries-pay-tab tasks 1.4 and 1.5 — "Amount, date and note are validated" · "A salary row is ended
// with a PATCH of effective_to" · "Manual allocation shares are written for one employee…" (API-ERR-03 ·
// CG-API-03 · API-DATA-02): the first issue of each failure names the Zod code the API answers.

const firstIssue = (result: { success: boolean; error?: { issues: { code: string }[] } }) =>
  result.success ? null : result.error?.issues[0]?.code;
const BRANCH_1 = '0194a1c0-0000-7000-8000-000000000001';
const BRANCH_2 = '0194a1c0-0000-7000-8000-000000000002';
const UPDATED_AT = '2026-10-05T10:42:00+06:30';

describe('salarySetSchema', () => {
  const set = (change: Record<string, unknown>) =>
    salarySetSchema.safeParse({
      basic_salary_amount: 300000,
      effective_from: '2026-10-16',
      ...change,
    });

  it.each([0, 300000, 9_007_199_254_740_991])('accepts the amount %s', (amount) => {
    expect(set({ basic_salary_amount: amount }).success).toBe(true);
  });

  it.each([
    [-1, 'too_small'],
    [300000.5, 'invalid_type'],
    ['300000', 'invalid_type'],
    [9_007_199_254_740_992, 'too_big'],
  ])('refuses the amount %s as %s', (amount, code) => {
    expect(firstIssue(set({ basic_salary_amount: amount }))).toBe(code);
  });

  it('refuses a date that does not exist and a missing date', () => {
    expect(set({ effective_from: '2026-02-30' }).success).toBe(false);
    expect(salarySetSchema.safeParse({ basic_salary_amount: 1 }).success).toBe(false);
  });

  it('limits the note to 1,000 characters after trimming', () => {
    expect(set({ note: 'a'.repeat(1000) }).success).toBe(true);
    expect(set({ note: `  ${'a'.repeat(1000)}  ` }).success).toBe(true);
    expect(firstIssue(set({ note: 'a'.repeat(1001) }))).toBe('too_big');
  });

  it('reads a blank note as null, keeps null, and keeps an omitted note omitted', () => {
    expect(set({ note: '   ' }).data?.note).toBeNull();
    expect(set({ note: null }).data?.note).toBeNull();
    expect(set({}).data?.note).toBeUndefined();
    expect(set({ note: ' raise ' }).data?.note).toBe('raise');
  });

  it('strips an unknown member', () => {
    expect(set({ employee_id: 'x' }).data).not.toHaveProperty('employee_id');
  });
});

describe('salaryEndSchema', () => {
  it('needs a real date', () => {
    expect(salaryEndSchema.safeParse({ effective_to: '2026-10-31' }).success).toBe(true);
    expect(salaryEndSchema.safeParse({}).success).toBe(false);
    expect(salaryEndSchema.safeParse({ effective_to: '2026-02-30' }).success).toBe(false);
  });
});

describe('reasonSchema and salaryReasonBodySchema', () => {
  it('takes 1 to 1,000 characters after trimming', () => {
    expect(reasonSchema.safeParse('a'.repeat(1000)).success).toBe(true);
    expect(firstIssue(reasonSchema.safeParse('a'.repeat(1001)))).toBe('too_big');
  });

  it('refuses a blank or missing reason at `reason`, which the route answers as reason_required', () => {
    const blank = salaryReasonBodySchema.safeParse({ reason: '   ' });
    expect(blank.success).toBe(false);
    expect(blank.error?.issues[0]).toMatchObject({ code: 'too_small', path: ['reason'] });
    expect(firstIssue(salaryReasonBodySchema.safeParse({}))).toBe('invalid_type');
  });
});

describe('payrollCategoryCreateSchema', () => {
  const create = (change: Record<string, unknown>) =>
    payrollCategoryCreateSchema.safeParse({ name_mm: 'ထမင်းစရိတ်', kind: 1, ...change });

  it('limits the name to 150 characters', () => {
    expect(create({ name_mm: 'a'.repeat(150) }).success).toBe(true);
    expect(firstIssue(create({ name_mm: 'a'.repeat(151) }))).toBe('too_big');
    expect(firstIssue(create({ name_mm: '  ' }))).toBe('too_small');
  });

  it('takes kind 1 and 2 only', () => {
    expect(create({ kind: 1 }).success).toBe(true);
    expect(create({ kind: 2 }).success).toBe(true);
    expect(create({ kind: 3 }).success).toBe(false);
  });

  it('limits sort_order to the integer range', () => {
    expect(create({ sort_order: 2_147_483_647 }).success).toBe(true);
    expect(firstIssue(create({ sort_order: 2_147_483_648 }))).toBe('too_big');
  });

  it('strips system_code and reads a blank English name as null', () => {
    const parsed = create({ system_code: 1, name_en: ' ' });
    expect(parsed.data).not.toHaveProperty('system_code');
    expect(parsed.data?.name_en).toBeNull();
  });
});

describe('payrollCategoryUpdateSchema', () => {
  const update = (change: Record<string, unknown>) =>
    payrollCategoryUpdateSchema.safeParse({ expected_updated_at: UPDATED_AT, ...change });

  it('requires expected_updated_at', () => {
    expect(update({}).success).toBe(true);
    expect(payrollCategoryUpdateSchema.safeParse({ name_mm: 'x' }).success).toBe(false);
  });

  it('checks the same bounds and takes status 0 and 1', () => {
    expect(update({ name_mm: 'a'.repeat(150) }).success).toBe(true);
    expect(firstIssue(update({ name_mm: 'a'.repeat(151) }))).toBe('too_big');
    expect(update({ sort_order: 2_147_483_647 }).success).toBe(true);
    expect(firstIssue(update({ sort_order: 2_147_483_648 }))).toBe('too_big');
    expect(update({ status: 0 }).success).toBe(true);
    expect(update({ status: 2 }).success).toBe(false);
  });

  it('strips kind and system_code', () => {
    expect(update({ kind: 2, system_code: 3 }).data).toStrictEqual({
      expected_updated_at: UPDATED_AT,
    });
  });
});

describe('allocationSharesSchema (D5)', () => {
  const shares = (list: unknown) => allocationSharesSchema.safeParse({ shares: list });
  const entry = (branchId: string, percent: number) => ({ branch_id: branchId, percent });

  it('accepts decimals of at most two places', () => {
    expect(shares([entry(BRANCH_1, 33.33), entry(BRANCH_2, 66.67)]).success).toBe(true);
    expect(shares([entry(BRANCH_1, 100)]).success).toBe(true);
    expect(shares([entry(BRANCH_1, 0.01)]).success).toBe(true);
  });

  it.each([
    [33.333, 'not_multiple_of'],
    [0.30000000000000004, 'not_multiple_of'],
    [0, 'too_small'],
    [100.01, 'too_big'],
  ])('refuses the percent %s as %s', (percent, code) => {
    expect(firstIssue(shares([entry(BRANCH_1, percent)]))).toBe(code);
  });

  it('refuses a repeated branch at the second entry', () => {
    const result = shares([entry(BRANCH_1, 50), entry(BRANCH_1, 50)]);
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toStrictEqual(['shares', 1, 'branch_id']);
  });

  it('refuses an empty list, accepts null, and needs the member', () => {
    expect(firstIssue(shares([]))).toBe('too_small');
    expect(shares(null).data).toStrictEqual({ shares: null });
    expect(allocationSharesSchema.safeParse({}).success).toBe(false);
  });
});

describe('salaryOverviewQuerySchema', () => {
  it('defaults to the ACTIVE employees and reads repeated statuses', () => {
    expect(salaryOverviewQuerySchema.parse({}).employee_status).toStrictEqual([1]);
    expect(
      salaryOverviewQuerySchema.parse({ employee_status: ['0', '3'] }).employee_status,
    ).toStrictEqual([0, 3]);
    expect(salaryOverviewQuerySchema.parse({ employee_status: '2' }).employee_status).toStrictEqual(
      [2],
    );
  });

  it('takes the statuses 0 to 3 only', () => {
    expect(salaryOverviewQuerySchema.safeParse({ employee_status: '4' }).success).toBe(false);
    expect(salaryOverviewQuerySchema.safeParse({ employee_status: '' }).success).toBe(false);
  });

  it('limits q to 100 characters and checks active_on', () => {
    expect(salaryOverviewQuerySchema.safeParse({ q: 'a'.repeat(100) }).success).toBe(true);
    expect(salaryOverviewQuerySchema.safeParse({ q: 'a'.repeat(101) }).success).toBe(false);
    expect(salaryOverviewQuerySchema.safeParse({ active_on: '2026-10-20' }).success).toBe(true);
    expect(salaryOverviewQuerySchema.safeParse({ active_on: '2026-13-01' }).success).toBe(false);
  });
});

describe('payrollCategoryListQuerySchema (P5.CAT.01)', () => {
  const query = payrollCategoryListQuerySchema;

  it('defaults to ACTIVE only and no archived rows', () => {
    expect(query.parse({})).toStrictEqual({ status: [1], include_archived: false });
  });

  it('reads kind 1 or 2, a repeated status and include_archived', () => {
    expect(query.parse({ kind: '1' }).kind).toBe(1);
    expect(query.parse({ status: ['0', '1'] }).status).toStrictEqual([0, 1]);
    expect(query.parse({ status: '0' }).status).toStrictEqual([0]);
    expect(query.parse({ include_archived: 'true' }).include_archived).toBe(true);
  });

  it('refuses a status or kind outside the sets, and a blank one', () => {
    expect(query.safeParse({ status: '2' }).success).toBe(false);
    expect(query.safeParse({ status: '' }).success).toBe(false);
    expect(query.safeParse({ kind: '3' }).success).toBe(false);
    expect(query.safeParse({ include_archived: 'yes' }).success).toBe(false);
  });
});
