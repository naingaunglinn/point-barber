import {
  ExpensePaidVia,
  ExpenseSource,
  ExpenseStatus,
  ManualIncomeStatus,
  businessDateOf,
  type Mmk,
} from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  buildClosedDay,
  buildExpense,
  buildManualIncome,
  expenseApprover,
  expenseClerk,
  expenseDeleter,
  expenseDesk,
  expenseCategory,
  incomeCategory,
  methodId,
  payDesk,
} from './builders/finance.js';
import { draftPurchase } from './builders/inventory.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-expenses-incomes task 1.9 (CG-TEST-04 · brief "Fixture additions") — each builder inserts the rows its
// spec names and the DB Part 7 checks accept them; a row that breaks a check is refused by the database.
const { branches, employees, users, products, suppliers } = FIXTURE_IDS;
let t: SeededApp;

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T11:05:00+06:30') });
});
afterAll(async () => {
  await t.close();
});

describe('add-expenses-incomes · finance builders · buildExpense', () => {
  it('a PENDING manual row: Electricity 150,000 at B3, Bank, Ma Hnin, no decider', async () => {
    const id = await buildExpense(t.prisma, { status: ExpenseStatus.PENDING });
    const row = await t.prisma.expenses.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({
      source: ExpenseSource.MANUAL,
      status: ExpenseStatus.PENDING,
      branch_id: branches.B3,
      amount: 150_000n,
      paid_via: ExpensePaidVia.BANK,
      requested_by_user_id: users.E002,
      approved_by_user_id: null,
      approved_at: null,
      rejection_reason: null,
    });
    expect(businessDateOf(row.expense_date)).toBe('2026-10-05');
  });

  it('an APPROVED row names its decider; a REJECTED one also its reason (the rejecter is approved_by)', async () => {
    const approved = await buildExpense(t.prisma, { status: ExpenseStatus.APPROVED });
    const rejected = await buildExpense(t.prisma, {
      status: ExpenseStatus.REJECTED,
      decidedBy: users.E004,
      rejectionReason: 'Receipt missing',
    });
    const rows = await t.prisma.expenses.findMany({
      where: { id: { in: [approved, rejected] } },
      select: { id: true, approved_by_user_id: true, rejection_reason: true },
    });
    expect(Object.fromEntries(rows.map((row) => [row.id, row]))).toMatchObject({
      [approved]: { approved_by_user_id: users.E001, rejection_reason: null },
      [rejected]: { approved_by_user_id: users.E004, rejection_reason: 'Receipt missing' },
    });
  });

  it('a company-wide row and a soft-deleted row (reason and deleter together)', async () => {
    const wide = await buildExpense(t.prisma, {
      branch: null,
      amount: 200_000n,
      paidVia: ExpensePaidVia.BANK,
    });
    const gone = await buildExpense(t.prisma, { deleted: { reason: 'Entered twice' } });
    expect(
      await t.prisma.expenses.findUniqueOrThrow({
        where: { id: wide },
        select: { branch_id: true, amount: true },
      }),
    ).toStrictEqual({ branch_id: null, amount: 200_000n });
    expect(
      await t.prisma.expenses.findUniqueOrThrow({
        where: { id: gone },
        select: { deletion_reason: true, deleted_by_user_id: true },
      }),
    ).toStrictEqual({ deletion_reason: 'Entered twice', deleted_by_user_id: users.E001 });
  });

  it('a purchase row (source 4) at B3 with its purchase, no paid_via', async () => {
    const { purchaseId } = await draftPurchase(t.prisma, {
      supplier: suppliers.SHWE_HLA,
      lines: [
        { branch: branches.B3, product: products.POMADE, quantity: 1, unitCost: 85_000n as Mmk },
      ],
    });
    const id = await buildExpense(t.prisma, {
      source: ExpenseSource.PURCHASE,
      amount: 85_000n,
      purchaseId,
      description: 'Purchase INV-0042 — Shwe Hla Trading',
    });
    expect(
      await t.prisma.expenses.findUniqueOrThrow({
        where: { id },
        select: { source: true, paid_via: true, purchase_id: true, client_request_id: true },
      }),
    ).toStrictEqual({
      source: ExpenseSource.PURCHASE,
      paid_via: null,
      purchase_id: purchaseId,
      client_request_id: null,
    });
  });

  it('a deleted payroll row (source 3) may have no allocation (OPEN-40 a)', async () => {
    const id = await buildExpense(t.prisma, {
      source: ExpenseSource.PAYROLL,
      amount: 400_000n,
      date: '2026-09-30',
      deleted: { reason: 'Payroll reopened' },
    });
    expect(await t.prisma.expenses.count({ where: { id } })).toBe(1);
  });

  it.each([
    ['a manual row below 1', { amount: 0n }],
    [
      'a PENDING row that is not manual',
      { source: ExpenseSource.PURCHASE, status: ExpenseStatus.PENDING },
    ],
    ['a cash-out row with no cash out', { source: ExpenseSource.CASH_OUT }],
    ['a live payroll row with no allocation', { source: ExpenseSource.PAYROLL }],
    ['a purchase row with no purchase', { source: ExpenseSource.PURCHASE }],
    ['a company-wide purchase row', { source: ExpenseSource.PURCHASE, branch: null }],
    ['a reversal row that is positive', { source: ExpenseSource.CASH_RETURN_REVERSAL, amount: 1n }],
    ['a manual row with no paid_via', { paidVia: null }],
    ['a paid_via of 4', { paidVia: 4 as ExpensePaidVia }],
  ])('the database refuses %s', async (_, spec) => {
    await expect(buildExpense(t.prisma, spec)).rejects.toThrow();
  });
});

describe('add-expenses-incomes · finance builders · buildManualIncome', () => {
  it('a PENDING cash income: Sale of old equipment 20,000 at B3', async () => {
    const id = await buildManualIncome(t.prisma, { description: 'Sale of old equipment' });
    const row = await t.prisma.manual_incomes.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({
      status: ManualIncomeStatus.PENDING,
      branch_id: branches.B3,
      amount: 20_000n,
      payment_method_id: await methodId(t.prisma, 'CASH'),
      approved_by_user_id: null,
    });
    expect(businessDateOf(row.income_date)).toBe('2026-10-05');
  });

  it('an APPROVED and a REJECTED row, a company-wide KBZPay row and a deleted row', async () => {
    const approved = await buildManualIncome(t.prisma, {
      status: ManualIncomeStatus.APPROVED,
      amount: 5_000n,
    });
    const rejected = await buildManualIncome(t.prisma, {
      status: ManualIncomeStatus.REJECTED,
      amount: 7_000n,
    });
    await buildManualIncome(t.prisma, {
      branch: null,
      amount: 50_000n,
      paymentMethod: await methodId(t.prisma, 'KBZPAY'),
    });
    await buildManualIncome(t.prisma, { amount: 3_000n, deleted: { reason: 'Entered twice' } });
    const rows = await t.prisma.manual_incomes.findMany({
      where: { id: { in: [approved, rejected] } },
      select: { id: true, status: true, approved_by_user_id: true, rejection_reason: true },
    });
    expect(Object.fromEntries(rows.map((row) => [row.id, row]))).toMatchObject({
      [approved]: { status: 2, approved_by_user_id: users.E001, rejection_reason: null },
      [rejected]: {
        status: 3,
        approved_by_user_id: users.E001,
        rejection_reason: 'Receipt missing',
      },
    });
  });

  it('the database refuses an amount of 0 and a deleted row with no reason', async () => {
    await expect(buildManualIncome(t.prisma, { amount: 0n })).rejects.toThrow();
    await expect(buildManualIncome(t.prisma, { deleted: { reason: '   ' } })).rejects.toThrow();
  });

  it('keeps its categories: one row per name', async () => {
    expect(await incomeCategory(t.prisma)).toBe(await incomeCategory(t.prisma));
    expect(await expenseCategory(t.prisma, { name: 'Rent' })).toBe(
      await expenseCategory(t.prisma, { name: 'Rent' }),
    );
  });
});

describe('add-expenses-incomes · finance builders · buildClosedDay', () => {
  it('B3 on 04/Oct CLOSED by Ma Hnin at 9:05 PM', async () => {
    const id = await buildClosedDay(t.prisma);
    const row = await t.prisma.daily_closings.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({
      branch_id: branches.B3,
      status: 2,
      closed_by_user_id: users.E002,
    });
    expect(businessDateOf(row.business_date)).toBe('2026-10-04');
    expect(row.closed_at?.toISOString()).toBe('2026-10-04T14:35:00.000Z');
  });

  it('a second row for the same branch and day is refused', async () => {
    await expect(buildClosedDay(t.prisma)).rejects.toThrow();
  });
});

describe('add-expenses-incomes · finance builders · test roles', () => {
  const grants = async (employeeId: string) => {
    const rows = await t.prisma.employee_roles.findMany({
      where: { employee_id: employeeId },
      select: {
        scope_type: true,
        roles: {
          select: {
            name_en: true,
            role_permissions: { select: { permissions: { select: { code: true } } } },
          },
        },
      },
    });
    return rows.map((row) => ({
      name: row.roles.name_en?.replace(/ [0-9a-f]{6}$/, ''),
      scope: row.scope_type,
      codes: row.roles.role_permissions.map((rp) => rp.permissions.code).sort(),
    }));
  };

  it('"Expense approver" holds the view and approve codes of both ledgers at B3', async () => {
    await expenseApprover(t.prisma, employees.E004);
    expect(await grants(employees.E004)).toContainEqual({
      name: 'Expense approver',
      scope: 2,
      codes: ['expense.approve', 'expense.view', 'income.approve', 'income.view'],
    });
  });

  it('"Expense clerk" holds the two create codes', async () => {
    await expenseClerk(t.prisma, employees.E005);
    expect(await grants(employees.E005)).toContainEqual({
      name: 'Expense clerk',
      scope: 2,
      codes: ['expense.create', 'income.create'],
    });
  });

  it('"Expense desk" holds the ten codes at company scope; "Expense deleter" one at B3', async () => {
    await expenseDesk(t.prisma, employees.E006);
    await expenseDeleter(t.prisma, employees.E007);
    const desk = (await grants(employees.E006)).find((row) => row.name === 'Expense desk');
    expect(desk?.codes).toHaveLength(10);
    expect(desk?.scope).toBe(1);
    expect(await grants(employees.E007)).toContainEqual({
      name: 'Expense deleter',
      scope: 2,
      codes: ['expense.delete'],
    });
  });

  it('"Pay desk" holds expense.create and payroll.view at company scope', async () => {
    await payDesk(t.prisma, employees.E003);
    expect(
      (await grants(employees.E003)).find((row) => row.name === 'Pay desk')?.codes,
    ).toStrictEqual(['expense.create', 'payroll.view']);
  });
});
