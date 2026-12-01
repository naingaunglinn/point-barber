import { ExpenseSource, type Mmk, moneyFromWire, sumMoney } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { TransactionRunner } from '../src/common/database/transaction-runner.js';
import { DomainEvents } from '../src/common/events/domain-events.js';
import { Expenses, purchaseDescription } from '../src/modules/finance/index.js';
import { PurchaseLabelsAdapter } from '../src/modules/inventory/purchases/purchase-labels-adapter.js';
import { draftPurchase } from './builders/inventory.js';
import { NOW, productPurchaseCategory } from './builders/purchases.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-expenses-incomes task 5.1 (written with add-purchases part A — the lead's and Dev 2's agreement on point-sdd
// #40): `Expenses.createAuto` (design D9 · P7-RULE-15 · P6-RULE-08 · F-P7-05) — the 85,000 purchase at B3, two
// branches (30,000 + 55,000), a September purchase date, a second call, the bad inputs, the description with and
// without invoice or supplier, no app audit row and the event.
const { branches, products, employees, users, suppliers } = FIXTURE_IDS;
const ACTOR = { user_id: users.E001, employee_id: employees.E001 };
let s: SeededApp;
let run: <T>(work: Parameters<TransactionRunner['run']>[0]) => Promise<T>;
const mmk = (amount: number): Mmk => moneyFromWire(amount);

beforeAll(async () => {
  s = await seededApp(NOW);
  await productPurchaseCategory(s.prisma);
  const runner = s.app.get(TransactionRunner);
  run = <T>(work: Parameters<TransactionRunner['run']>[0]) => runner.run(work) as Promise<T>;
}, 60_000);
afterAll(() => s.close());

const create = (input: {
  purchase_id: string;
  branch_id: string;
  amount: Mmk;
  expense_date: string;
}) =>
  run<Awaited<ReturnType<Expenses['createAuto']>>>((tx) =>
    s.app.get(Expenses).createAuto(tx, { source: ExpenseSource.PURCHASE, actor: ACTOR, ...input }),
  );

describe('add-expenses-incomes · finance · Expenses.createAuto (P7-RULE-15)', () => {
  it('the 85,000 purchase at B3: an APPROVED source-4 row in the "Product purchase" category, described from the labels', async () => {
    const { purchaseId } = await draftPurchase(s.prisma, {
      supplier: suppliers.SHWE_HLA,
      lines: [
        { branch: branches.B3, product: products.SHAMPOO, quantity: 8, unitCost: mmk(5_000) },
      ],
    });
    await s.prisma.purchases.update({
      where: { id: purchaseId },
      data: { invoice_reference: 'INV-0042' },
    });
    const row = await create({
      purchase_id: purchaseId,
      branch_id: branches.B3,
      amount: mmk(85_000),
      expense_date: '2026-10-05',
    });
    expect(row).toMatchObject({
      source: 4,
      status: 2,
      amount: 85_000n,
      branch_id: branches.B3,
      purchase_id: purchaseId,
      description_mm: 'Purchase INV-0042 — Shwe Hla Trading',
      paid_via: null,
      requested_by_user_id: ACTOR.user_id,
      approved_by_user_id: ACTOR.user_id,
      deleted_at: null,
    });
    const category = await s.prisma.expense_categories.findUniqueOrThrow({
      where: { id: row.category_id },
    });
    expect(category.system_code).toBe(2);
    expect(row.expense_date.getTime()).toBe(new Date('2026-10-05T00:00:00Z').getTime());
    expect(row.approved_at?.getTime()).toBe(NOW.getTime());
  });

  it('two branches make two rows of 30,000 and 55,000; a September date stays in September', async () => {
    const { purchaseId } = await draftPurchase(s.prisma, {
      lines: [
        { branch: branches.B1, product: products.POMADE, quantity: 5, unitCost: mmk(6_000) },
        { branch: branches.B3, product: products.POMADE, quantity: 5, unitCost: mmk(6_000) },
      ],
    });
    const b1 = await create({
      purchase_id: purchaseId,
      branch_id: branches.B1,
      amount: mmk(30_000),
      expense_date: '2026-09-30',
    });
    const b3 = await create({
      purchase_id: purchaseId,
      branch_id: branches.B3,
      amount: mmk(55_000),
      expense_date: '2026-09-30',
    });
    expect([sumMoney([b1.amount as Mmk, b3.amount as Mmk]), b1.id === b3.id]).toStrictEqual([
      85_000n,
      false,
    ]);
    expect(b1.expense_date.getTime()).toBe(new Date('2026-09-30T00:00:00Z').getTime());
    expect(b1.description_mm).toBe('Purchase');
  });

  it('a second call for the same purchase and branch returns the live row and inserts nothing', async () => {
    const { purchaseId } = await draftPurchase(s.prisma, {
      lines: [{ branch: branches.B1, product: products.POMADE, quantity: 3, unitCost: mmk(6_000) }],
    });
    const first = await create({
      purchase_id: purchaseId,
      branch_id: branches.B1,
      amount: mmk(18_000),
      expense_date: '2026-10-05',
    });
    const second = await create({
      purchase_id: purchaseId,
      branch_id: branches.B1,
      amount: mmk(18_000),
      expense_date: '2026-10-05',
    });
    expect(second.id).toBe(first.id);
    expect(await s.prisma.expenses.count({ where: { purchase_id: purchaseId } })).toBe(1);
  });

  it('bad inputs are programming errors: a zero or negative amount and a date that is not YYYY-MM-DD throw before any write', async () => {
    const { purchaseId } = await draftPurchase(s.prisma, {
      lines: [{ branch: branches.B2, product: products.POMADE, quantity: 1, unitCost: mmk(0) }],
    });
    const before = await s.prisma.expenses.count();
    for (const amount of [mmk(0), mmk(-1)]) {
      await expect(
        create({
          purchase_id: purchaseId,
          branch_id: branches.B2,
          amount,
          expense_date: '2026-10-05',
        }),
      ).rejects.toThrow(/above 0/);
    }
    await expect(
      create({
        purchase_id: purchaseId,
        branch_id: branches.B2,
        amount: mmk(5),
        expense_date: '05/Oct/2026',
      }),
    ).rejects.toThrow(/YYYY-MM-DD/);
    expect(await s.prisma.expenses.count()).toBe(before);
  });

  it('writes no application audit row (the trigger row records the insert) and collects expense.updated for the branch room', async () => {
    const events: { payload: Record<string, unknown>; rooms?: readonly string[] }[] = [];
    s.app.get(DomainEvents).on('expense.updated', (event) => {
      events.push({
        payload: event.payload,
        ...(event.rooms === undefined ? {} : { rooms: event.rooms }),
      });
    });
    const { purchaseId } = await draftPurchase(s.prisma, {
      lines: [{ branch: branches.B3, product: products.POMADE, quantity: 2, unitCost: mmk(6_000) }],
    });
    const appRows = () =>
      s.prisma.audit_events.count({ where: { source: 1, entity_type: 'expenses' } });
    const before = await appRows();
    const row = await create({
      purchase_id: purchaseId,
      branch_id: branches.B3,
      amount: mmk(12_000),
      expense_date: '2026-10-05',
    });
    expect(await appRows()).toBe(before);
    await waitFor(() => events.length > 0);
    expect(events).toStrictEqual([
      {
        payload: {
          expense_id: row.id,
          branch_id: branches.B3,
          status: 2,
          source: 4,
          change: 'created',
        },
        rooms: [`branch:${branches.B3}`],
      },
    ]);
    // Ids and status only: no amount, no description.
    expect(JSON.stringify(events)).not.toContain('12000');
  });

  it('the description: invoice and supplier, either, or neither', () => {
    expect(
      purchaseDescription({ invoice_reference: 'INV-0042', supplier_name: 'Shwe Hla Trading' }),
    ).toBe('Purchase INV-0042 — Shwe Hla Trading');
    expect(
      purchaseDescription({ invoice_reference: null, supplier_name: 'Shwe Hla Trading' }),
    ).toBe('Purchase — Shwe Hla Trading');
    expect(purchaseDescription({ invoice_reference: 'INV-0042', supplier_name: null })).toBe(
      'Purchase INV-0042',
    );
    expect(purchaseDescription({ invoice_reference: null, supplier_name: null })).toBe('Purchase');
  });

  it('the labels of the inventory adapter feed the description (the port is registered at start)', async () => {
    const { purchaseId } = await draftPurchase(s.prisma, {
      supplier: suppliers.SHWE_HLA,
      lines: [{ branch: branches.B1, product: products.POMADE, quantity: 1, unitCost: mmk(1) }],
    });
    const labels = await run<{ invoice_reference: string | null; supplier_name: string | null }>(
      (tx) => s.app.get(PurchaseLabelsAdapter).describe(tx, purchaseId),
    );
    expect(labels).toStrictEqual({ invoice_reference: null, supplier_name: 'Shwe Hla Trading' });
  });
});

/** Domain events run as background tasks after the commit; poll the flag for at most one second. */
async function waitFor(done: () => boolean): Promise<void> {
  for (let tries = 0; tries < 100 && !done(); tries += 1) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}
