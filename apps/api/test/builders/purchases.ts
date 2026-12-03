import { randomUUID } from 'node:crypto';

import { ScopeType, UiLanguage } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import type { Test } from 'supertest';

import type { PrismaService } from '../../src/common/database/prisma.service.js';
import type { SeededApp } from '../helpers/seeded.js';
import { assignRole } from '../helpers/roles.js';

// add-purchases task 1.5 — the helpers of the purchase tests (design D13 · D14 · "Scenario rows"): the six people
// of the story signed in, the routes as functions, the bodies of P1, P2 and P3, the two test users "B3 poster" and
// "B3 counter", and what a refusal must leave untouched. P1 – P3 are made through the API (so the ledger and the
// expenses stay complete — `draftPurchase` of builders/inventory.ts writes rows with SQL and is kept for the reads
// of #55 / #56). Test data only.

const { branches, products, employees, suppliers } = FIXTURE_IDS;
export { branches, products, employees, suppliers };

/** Monday 05/Oct/2026 10:00 AM MMT, the scenario clock (CG-TEST-04). */
export const NOW = new Date('2026-10-05T10:00:00+06:30');

export type Caller = { readonly cookie: string };

export interface Callers {
  readonly kyawZin: Caller;
  readonly hnin: Caller;
  readonly zaw: Caller;
  readonly aung: Caller;
}

/** U Kyaw Zin (Admin), Ma Hnin (Manager B3), Ko Zaw (Manager B1), Ko Aung (Barber B3). */
export async function signInPeople(s: SeededApp): Promise<Callers> {
  // The scenarios name people in English; a name is shown in the caller's language (AD-L10N-03).
  await s.prisma.users.updateMany({
    where: { id: { in: Object.values(FIXTURE_IDS.users) } },
    data: { ui_language: UiLanguage.EN },
  });
  const [kyawZin, hnin, zaw, aung] = await Promise.all(
    (['E001', 'E002', 'E003', 'E004'] as const).map((person) => s.signIn(person)),
  );
  if (!kyawZin || !hnin || !zaw || !aung) throw new Error('sign-in failed');
  return { kyawZin, hnin, zaw, aung };
}

/** The test user "B3 poster" (`purchase.view`, `purchase.post` at B3 — Ko Min) and its sign-in. */
export async function b3Poster(s: SeededApp): Promise<Caller> {
  await assignRole(s.prisma, {
    name: 'B3 poster',
    employeeId: employees.E005,
    codes: ['purchase.view', 'purchase.post'],
    scope: ScopeType.BRANCHES,
    branchIds: [branches.B3],
  });
  return s.signIn('E005');
}

export interface PurchaseClient {
  get(path: string, caller?: Caller): Test;
  post(path: string, body: object, caller?: Caller): Test;
  patch(path: string, body: object, caller?: Caller): Test;
  put(path: string, body: object, caller?: Caller): Test;
}

/** The API under `/api/v1`, with the caller's cookie. */
export function purchaseClient(s: SeededApp): PurchaseClient {
  const as = (request: Test, caller?: Caller): Test =>
    caller === undefined ? request : request.set('Cookie', caller.cookie);
  return {
    get: (path, caller) => as(s.http.get(`/api/v1${path}`), caller),
    post: (path, body, caller) => as(s.http.post(`/api/v1${path}`).send(body), caller),
    patch: (path, body, caller) => as(s.http.patch(`/api/v1${path}`).send(body), caller),
    put: (path, body, caller) => as(s.http.put(`/api/v1${path}`).send(body), caller),
  };
}

export const line = (
  branch: string,
  product: string,
  quantity: number,
  unitCost: number,
  over: Record<string, unknown> = {},
) => ({
  branch_id: branch,
  product_id: product,
  quantity,
  unit_cost_amount: unitCost,
  ...over,
});

/** P1's create body: Shwe Hla Trading, "INV-0042", 05/Oct 8:30 AM, L1 B3 Hair colour black 5 × 9,000, L2 B3 Shampoo 8 × 5,000. */
export const p1Body = (over: Record<string, unknown> = {}) => ({
  supplier_id: suppliers.SHWE_HLA,
  invoice_reference: 'INV-0042',
  purchased_at: '2026-10-05T08:30:00+06:30',
  notes: 'Monthly order',
  items: [
    line(branches.B3, products.HAIR_COLOUR_BLACK, 5, 9_000),
    line(branches.B3, products.SHAMPOO, 8, 5_000),
  ],
  ...over,
});

/** P2's create body: Shwe Hla Trading, no invoice, 05/Oct 10:30 AM… three branches and a free sample (total 85,000). */
export const p2Body = (over: Record<string, unknown> = {}) => ({
  supplier_id: suppliers.SHWE_HLA,
  purchased_at: '2026-10-05T10:30:00+06:30',
  items: [
    line(branches.B1, products.POMADE, 5, 6_000),
    line(branches.B3, products.POMADE, 5, 6_000),
    line(branches.B3, products.SHAMPOO, 5, 5_000),
    line(branches.B2, products.HAIR_COLOUR_BLACK, 1, 0),
  ],
  ...over,
});

/** P3's create body: no supplier, 30/Sep 6:00 PM, B1 Pomade 3 × 6,000. */
export const p3Body = (over: Record<string, unknown> = {}) => ({
  purchased_at: '2026-09-30T18:00:00+06:30',
  items: [line(branches.B1, products.POMADE, 3, 6_000)],
  ...over,
});

/**
 * The system expense category "Product purchase" (`system_code` 2 — D-FIN-02), which a post writes into. The base
 * seed of add-finance-master-lists makes it on every start; until that change is on `main` a test makes it.
 */
export async function productPurchaseCategory(prisma: PrismaService): Promise<void> {
  const company = await prisma.companies.findFirstOrThrow({ select: { id: true } });
  const found = await prisma.expense_categories.findFirst({
    where: { company_id: company.id, system_code: 2 },
    select: { id: true },
  });
  if (found !== null) return;
  await prisma.expense_categories.create({
    data: {
      id: randomUUID(),
      company_id: company.id,
      name_mm: 'ပစ္စည်းဝယ်ယူမှု',
      name_en: 'Product purchase',
      system_code: 2,
    },
  });
}

/** Golden Comb Supplies, archived (the `archivedSupplier` builder of #45). */
export async function archivedSupplier(prisma: PrismaService): Promise<string> {
  const company = await prisma.companies.findFirstOrThrow({ select: { id: true } });
  const id = randomUUID();
  await prisma.suppliers.create({
    data: {
      id,
      company_id: company.id,
      name: 'Golden Comb Supplies',
      status: 1,
      archived_at: new Date('2026-09-20T09:00:00+06:30'),
    },
  });
  return id;
}

/** What a refusal must leave untouched: purchases, lines, expenses, movements, levels and audit rows. */
export async function written(prisma: PrismaService) {
  return {
    purchases: await prisma.purchases.count(),
    items: await prisma.purchase_items.count(),
    expenses: await prisma.expenses.count(),
    movements: await prisma.stock_movements.count(),
    audit: await prisma.audit_events.count(),
    quantities: (
      await prisma.branch_stock_levels.findMany({ select: { id: true, quantity_on_hand: true } })
    )
      .map((row) => `${row.id}:${row.quantity_on_hand}`)
      .sort(),
  };
}

/** The on-hand quantity of a product at a branch (0 without a level row). */
export async function onHand(
  prisma: PrismaService,
  branchId: string,
  productId: string,
): Promise<number> {
  const row = await prisma.branch_stock_levels.findFirst({
    where: { branch_id: branchId, product_id: productId },
    select: { quantity_on_hand: true },
  });
  return row?.quantity_on_hand ?? 0;
}
