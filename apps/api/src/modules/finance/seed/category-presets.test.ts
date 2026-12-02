import { ExpenseCategorySystemCode as Code, FinanceCategoryStatus } from '@point/shared';
import { describe, expect, it } from 'vitest';

import {
  EXPENSE_STARTERS,
  INCOME_STARTERS,
  planStarterCategories,
  planSystemCategories,
} from './category-presets.js';

// add-finance-master-lists task 1.6 — the seed planners of design D3, written before the seed steps:
// spec "The three system expense categories exist in every environment" and "A fresh company starts with
// the eleven cash-out reasons and their categories" (D-FIN-02 · D-FIN-08 · F-P7-01 · P7-RULE-13).
// The state is what the repositories read; the writes: finance-seed.int.test.ts.

describe('planSystemCategories', () => {
  it('a fresh company → the three system rows with sort_order 1 – 3, all ACTIVE', () => {
    const rows = planSystemCategories({ present: [], lastSortOrder: 0 });
    expect(rows.map((r) => [r.name_mm, r.name_en, r.system_code, r.sort_order])).toStrictEqual([
      ['Salary', 'Salary', Code.SALARY, 1],
      ['Product purchase', 'Product purchase', Code.PRODUCT_PURCHASE, 2],
      ['Home-service transport', 'Home-service transport', Code.HOME_SERVICE_TRANSPORT, 3],
    ]);
    expect(rows.every((r) => r.status === FinanceCategoryStatus.ACTIVE)).toBe(true);
  });

  it('Scenario: a missing system row is put back at the end — 7 rows, none with code 1 → sort_order 8', () => {
    const rows = planSystemCategories({ present: [2, 3], lastSortOrder: 7 });
    expect(rows.map((r) => [r.name_mm, r.system_code, r.sort_order])).toStrictEqual([
      ['Salary', Code.SALARY, 8],
    ]);
  });

  it('two missing rows take the next two places in code order', () => {
    const rows = planSystemCategories({ present: [Code.PRODUCT_PURCHASE], lastSortOrder: 4 });
    expect(rows.map((r) => [r.system_code, r.sort_order])).toStrictEqual([
      [Code.SALARY, 5],
      [Code.HOME_SERVICE_TRANSPORT, 6],
    ]);
  });

  it('all three present (renamed or not) → nothing', () => {
    expect(planSystemCategories({ present: [1, 2, 3], lastSortOrder: 9 })).toStrictEqual([]);
  });
});

describe('planStarterCategories', () => {
  const existing = (name_mm: string, extra: { status?: number; system_code?: number } = {}) => ({
    id: `id-${name_mm}`,
    name_mm,
    status: extra.status ?? FinanceCategoryStatus.ACTIVE,
    system_code: extra.system_code ?? null,
  });

  it('no row → the 4 custom expense categories after the 3 system ones (4 – 7)', () => {
    const plan = planStarterCategories(EXPENSE_STARTERS, [], 3);
    expect(plan.inserts.map((r) => [r.key, r.name_mm, r.sort_order])).toStrictEqual([
      ['STAFF_MEALS', 'Staff meals', 4],
      ['ELECTRICITY', 'Electricity', 5],
      ['SUPPLIES_SERVICES', 'Supplies & services (non-stock)', 6],
      ['UNRETURNED_WITHDRAWALS', 'Unreturned withdrawals', 7],
    ]);
    expect(plan.reused).toStrictEqual({});
  });

  it('no row → the 2 income categories with sort_order 1 and 2', () => {
    const plan = planStarterCategories(INCOME_STARTERS, [], 0);
    expect(plan.inserts.map((r) => [r.key, r.name_en, r.sort_order])).toStrictEqual([
      ['OLD_EQUIPMENT', 'Sale of old equipment', 1],
      ['OTHER_INCOME', 'Other income', 2],
    ]);
  });

  it('an existing ACTIVE "Electricity" with no system_code is reused; the others take the next places', () => {
    const plan = planStarterCategories(EXPENSE_STARTERS, [existing('Electricity')], 9);
    expect(plan.reused).toStrictEqual({ ELECTRICITY: 'id-Electricity' });
    expect(plan.inserts.map((r) => [r.key, r.sort_order])).toStrictEqual([
      ['STAFF_MEALS', 10],
      ['SUPPLIES_SERVICES', 11],
      ['UNRETURNED_WITHDRAWALS', 12],
    ]);
  });

  it('an existing ACTIVE income category is reused too', () => {
    const plan = planStarterCategories(INCOME_STARTERS, [existing('အခြား')], 5);
    expect(plan.reused).toStrictEqual({ OTHER_INCOME: 'id-အခြား' });
    expect(plan.inserts.map((r) => [r.key, r.sort_order])).toStrictEqual([['OLD_EQUIPMENT', 6]]);
  });

  it('an INACTIVE same-name row → the planner throws, naming it, and plans nothing', () => {
    const inactive = existing('Electricity', { status: FinanceCategoryStatus.INACTIVE });
    expect(() => planStarterCategories(EXPENSE_STARTERS, [inactive], 3)).toThrow(
      /"Electricity".*inactive/,
    );
  });

  it('a system row with the same name → the planner throws', () => {
    const system = existing('Staff meals', { system_code: Code.SALARY });
    expect(() => planStarterCategories(EXPENSE_STARTERS, [system], 3)).toThrow(
      /"Staff meals".*system row/,
    );
  });
});
