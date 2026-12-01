import { randomUUID } from 'node:crypto';

import { AuditSource, FinanceCategoryStatus } from '@point/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/common/database/prisma.service.js';
import { CodeTables } from '../src/modules/platform/index.js';
import { type FreshDatabase, freshDatabase } from './helpers/databases.js';
import { type TestApp, startTestApp } from './helpers/test-app.js';

// add-finance-master-lists task 1.7 — finance-closing specs "The three system expense categories exist in
// every environment" and "A fresh company starts with the eleven cash-out reasons and their categories"
// (D-FIN-02 · D-FIN-08 · F-P7-01 · P7-RULE-13 · design D3): the base-seed steps 50 and 60 of
// sync.code_tables on a fresh database, a restart, a rename and the same-name cases. No fixture module
// runs here. The scenarios that read `cash_out_reasons.system_code` (④ stored with code 1; the code 1
// row removed and put back) wait for task 1.10, the migration of DB Part 7 v1.3.
let db: FreshDatabase;
let t: TestApp;
let prisma: PrismaService;

beforeEach(async () => {
  db = await freshDatabase();
  t = await startTestApp({ databaseUrl: db.url });
  prisma = t.app.get(PrismaService);
});
afterEach(async () => {
  await t.close();
  await db.drop();
});

/** One run of the base seed — what every API start does (`sync.code_tables`). */
const start = () => t.app.get(CodeTables).runAll();
const ACTIVE = FinanceCategoryStatus.ACTIVE;

const expenseCategories = async () =>
  (
    await prisma.expense_categories.findMany({
      orderBy: [{ sort_order: 'asc' }, { name_mm: 'asc' }],
    })
  ).map((c) => [c.name_en, c.system_code, c.sort_order, c.status]);
const incomeCategories = async () =>
  (
    await prisma.income_categories.findMany({
      orderBy: [{ sort_order: 'asc' }, { name_mm: 'asc' }],
    })
  ).map((c) => [c.name_en, c.sort_order, c.status]);
const reasons = () => prisma.cash_out_reasons.findMany({ orderBy: { sort_order: 'asc' } });
const created = (action: string) => prisma.audit_events.findMany({ where: { action } });

/** Back to a company with the system rows only: what a company that kept its own lists looks like. */
async function clearLists() {
  // hard-delete: CG-TEST-09 — sets up the database as an older build left it
  await prisma.cash_out_reasons.deleteMany();
  // hard-delete: CG-TEST-09 — sets up the database as an older build left it
  await prisma.expense_categories.deleteMany({ where: { system_code: null } });
  // hard-delete: CG-TEST-09 — sets up the database as an older build left it
  await prisma.income_categories.deleteMany();
}

describe('add-finance-master-lists · finance · The three system expense categories exist in every environment', () => {
  it('Scenario: A fresh database — the three system rows first, ACTIVE', async () => {
    await start();
    const rows = await expenseCategories();
    expect(rows.slice(0, 3)).toStrictEqual([
      ['Salary', 1, 1, ACTIVE],
      ['Product purchase', 2, 2, ACTIVE],
      ['Home-service transport', 3, 3, ACTIVE],
    ]);
  });

  it('Scenario: A restart adds nothing — the same rows, no new audit row', async () => {
    await start();
    const before = await prisma.expense_categories.findMany({ orderBy: { id: 'asc' } });
    const audit = await prisma.audit_events.count();
    await start();
    expect(await prisma.expense_categories.findMany({ orderBy: { id: 'asc' } })).toStrictEqual(
      before,
    );
    expect(await prisma.audit_events.count()).toBe(audit);
  });

  it('Scenario: A missing system row is put back at the end — "Salary" at sort_order 8', async () => {
    await start();
    // hard-delete: CG-TEST-09 — sets up the database as an older build left it
    await prisma.expense_categories.deleteMany({ where: { system_code: 1 } });
    await start();
    const salary = await prisma.expense_categories.findFirstOrThrow({ where: { system_code: 1 } });
    // Six rows remain after the delete (code 2, code 3 and the four starters), the highest at 7.
    expect(salary).toMatchObject({ name_mm: 'Salary', sort_order: 8, status: ACTIVE });
    expect(await created('finance_category.create')).toHaveLength(10);
  });

  it('Scenario: A renamed system row is kept — no second code 1 row', async () => {
    await start();
    await prisma.expense_categories.updateMany({
      where: { system_code: 1 },
      data: { name_mm: 'Salaries' },
    });
    await start();
    expect(await prisma.expense_categories.count({ where: { system_code: 1 } })).toBe(1);
    expect(
      (await prisma.expense_categories.findFirstOrThrow({ where: { system_code: 1 } })).name_mm,
    ).toBe('Salaries');
  });
});

describe('add-finance-master-lists · finance · A fresh company starts with the eleven cash-out reasons and their categories', () => {
  it('Scenario: A fresh database — 3 + 4 expense and 2 income categories, 11 reasons, 20 SYSTEM_JOB audit rows', async () => {
    await start();
    expect(await expenseCategories()).toStrictEqual([
      ['Salary', 1, 1, ACTIVE],
      ['Product purchase', 2, 2, ACTIVE],
      ['Home-service transport', 3, 3, ACTIVE],
      ['Staff meals', null, 4, ACTIVE],
      ['Electricity', null, 5, ACTIVE],
      ['Supplies & services (non-stock)', null, 6, ACTIVE],
      ['Unreturned withdrawals', null, 7, ACTIVE],
    ]);
    expect(await incomeCategories()).toStrictEqual([
      ['Sale of old equipment', 1, ACTIVE],
      ['Other income', 2, ACTIVE],
    ]);
    const rows = await reasons();
    expect(rows.map((r) => [r.sort_order, r.name_en, r.accounting_type])).toStrictEqual([
      [1, 'Staff meal', 1],
      [2, 'Electricity', 1],
      [3, 'Supplier — non-stock bills', 1],
      [4, 'Home-service transport', 1],
      [5, 'Salary advance', 2],
      [6, 'Staff loan', 2],
      [7, 'Bank deposit', 3],
      [8, 'Temporary withdrawal — to be returned (owner / staff)', 4],
      [9, 'Takings to owner / bank', 3],
      [10, 'Stock purchase payment — recorded in Stock', 3],
      [11, 'Salary payment — recorded in Payroll', 3],
    ]);

    const audit = [
      ...(await created('finance_category.create')),
      ...(await created('cash_out_reason.create')),
    ];
    expect(audit).toHaveLength(20);
    expect(audit.every((e) => e.source === AuditSource.SYSTEM_JOB && e.branch_id === null)).toBe(
      true,
    );
    expect(await created('cash_out_reason.create')).toHaveLength(11);
  });

  it('Scenario: The reasons point at their categories and kinds', async () => {
    await start();
    const categories = new Map(
      (await prisma.expense_categories.findMany()).map((c) => [c.id, c.name_en]),
    );
    const byName = new Map((await reasons()).map((r) => [r.name_en, r]));
    const category = (name: string) => categories.get(byName.get(name)?.expense_category_id ?? '');
    expect(category('Staff meal')).toBe('Staff meals');
    expect(category('Electricity')).toBe('Electricity');
    expect(category('Supplier — non-stock bills')).toBe('Supplies & services (non-stock)');
    expect(category('Home-service transport')).toBe('Home-service transport');
    expect(category('Temporary withdrawal — to be returned (owner / staff)')).toBe(
      'Unreturned withdrawals',
    );
    expect(byName.get('Salary advance')).toMatchObject({
      expense_category_id: null,
      receivable_kind: 1,
    });
    expect(byName.get('Staff loan')?.receivable_kind).toBe(2);
    expect(byName.get('Bank deposit')).toMatchObject({
      expense_category_id: null,
      receivable_kind: null,
    });
    expect(byName.get('Home-service transport')?.name_mm).toBe('Home service ကားခ');
  });

  it('Scenario: A restart and a rename change nothing — ② renamed, restart, still 11 / 7 / 2', async () => {
    await start();
    await prisma.cash_out_reasons.updateMany({
      where: { sort_order: 2 },
      data: { name_mm: 'မီးဖိုး (ရန်ကုန်)' },
    });
    const audit = await prisma.audit_events.count();
    await start();
    expect(await prisma.cash_out_reasons.count()).toBe(11);
    expect(await prisma.expense_categories.count()).toBe(7);
    expect(await prisma.income_categories.count()).toBe(2);
    expect((await reasons())[1]?.name_mm).toBe('မီးဖိုး (ရန်ကုန်)');
    expect(await prisma.audit_events.count()).toBe(audit);
  });

  it('Scenario: A company that already has a reason is left alone — only the system rows', async () => {
    await start();
    await clearLists();
    const company = await prisma.companies.findFirstOrThrow();
    await prisma.cash_out_reasons.create({
      data: { id: randomUUID(), company_id: company.id, name_mm: 'Cleaning', accounting_type: 3 },
    });
    await start();
    expect(await prisma.cash_out_reasons.count()).toBe(1);
    expect(await expenseCategories()).toHaveLength(3);
    expect(await incomeCategories()).toStrictEqual([]);
  });

  it('Scenario: An existing ACTIVE "Electricity" is reused — the others take the places after it', async () => {
    await start();
    await clearLists();
    const company = await prisma.companies.findFirstOrThrow();
    const existing = await prisma.expense_categories.create({
      data: {
        id: randomUUID(),
        company_id: company.id,
        name_mm: 'Electricity',
        name_en: 'Electricity (own)',
        sort_order: 9,
      },
    });
    await start();
    const electricity = await prisma.expense_categories.findMany({
      where: { name_mm: 'Electricity' },
    });
    expect(electricity.map((c) => c.id)).toStrictEqual([existing.id]);
    const added = await prisma.expense_categories.findMany({
      where: { system_code: null, id: { not: existing.id } },
      orderBy: { sort_order: 'asc' },
    });
    expect(added.map((c) => [c.name_en, c.sort_order])).toStrictEqual([
      ['Staff meals', 10],
      ['Supplies & services (non-stock)', 11],
      ['Unreturned withdrawals', 12],
    ]);
    const reason = await prisma.cash_out_reasons.findFirstOrThrow({ where: { sort_order: 2 } });
    expect(reason.expense_category_id).toBe(existing.id);
  });

  it('Scenario: An INACTIVE "Electricity" — the start fails and nothing is written', async () => {
    await start();
    await clearLists();
    const company = await prisma.companies.findFirstOrThrow();
    await prisma.expense_categories.create({
      data: {
        id: randomUUID(),
        company_id: company.id,
        name_mm: 'Electricity',
        sort_order: 9,
        status: FinanceCategoryStatus.INACTIVE,
      },
    });
    const audit = await prisma.audit_events.count();
    await expect(start()).rejects.toThrow(/"Electricity".*inactive/);
    expect(await prisma.cash_out_reasons.count()).toBe(0);
    expect(await prisma.expense_categories.count({ where: { system_code: null } })).toBe(1);
    expect(await prisma.income_categories.count()).toBe(0);
    expect(await prisma.audit_events.count()).toBe(audit);
  });
});
