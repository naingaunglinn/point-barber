import { ScopeType } from '@point/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  type Callers,
  NOW,
  type PurchaseClient,
  branches,
  employees,
  p1Body,
  productPurchaseCategory,
  products,
  purchaseClient,
  signInPeople,
} from './builders/purchases.js';
import { clearShifts, scenarioOpeningStock } from './builders/stock.js';
import { assignRole } from './helpers/roles.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-purchases tasks 6.1 / 6.2 (part D) — spec "The count review shows the cost of the differences to purchase
// viewers" (P6.CNT.06 · P6-RULE-10 · F-P6-03 · owner CN-R1 = A · PU8 ★ · design D9): P1 posted by U Kyaw Zin (Hair
// colour black 5 × 9,000 and Shampoo 8 × 5,000 at B3), a B3 count with Hair colour black counted 7 against 8 and
// Shampoo 12 against 11. Ma Hnin (`purchase.view` at B3) sees 9,000 and 5,000 and the approximate cost 14,000
// (1 × 9,000 + 1 × 5,000); a counter without a purchase code sees null everywhere; a line with no known cost is left
// out of the sum, and no known cost at all gives null. Whole MMK. Monday 05/Oct/2026, 10:00 AM MMT.

let s: SeededApp;
let c: PurchaseClient;
let who: Callers;
let counter: { readonly cookie: string };
/** The B3 count of the second scenario, left open for the counter's read in the third. */
let reviewedCount = '';

interface Item {
  product: { id: string };
  counted_quantity: number | null;
  difference_quantity: number | null;
  last_unit_cost_amount: number | null;
}
interface Review {
  items: Item[];
  summary: { approx_cost_amount: number | null; short_quantity: number; over_quantity: number };
}

beforeAll(async () => {
  s = await seededApp(NOW);
  await clearShifts(s.prisma, '2026-10-05', NOW);
  await scenarioOpeningStock(s.prisma);
  await productPurchaseCategory(s.prisma);
  c = purchaseClient(s);
  who = await signInPeople(s);
  // The B3 counter: counts and sees stock at B3, holds no purchase code (the spec's "test user holding only
  // `stock.view` and `stock.count`").
  await assignRole(s.prisma, {
    name: 'B3 counter',
    employeeId: employees.E005,
    codes: ['stock.view', 'stock.count'],
    scope: ScopeType.BRANCHES,
    branchIds: [branches.B3],
  });
  counter = await s.signIn('E005');
}, 60_000);
afterAll(() => s.close());

const at = (instant: string) => s.clock?.set(new Date(instant));

/** P1 made by Ma Hnin and posted by the Admin: B3 Hair colour black 8 (3 + 5), Shampoo 11 (3 + 8). */
async function postP1(): Promise<void> {
  at('2026-10-05T09:00:00+06:30');
  const p1 = (await c.post('/purchases', p1Body(), who.hnin)).body as {
    id: string;
    updated_at: string;
  };
  at('2026-10-05T10:00:00+06:30');
  const posted = await c.post(
    `/purchases/${p1.id}/post`,
    { expected_total_amount: 85_000, expected_updated_at: p1.updated_at },
    who.kyawZin,
  );
  expect(posted.status).toBe(200);
}

/** A fresh B3 count with the given counted quantities, entered by Ma Hnin through the API. */
async function countWith(entered: Record<string, number>): Promise<string> {
  const started = await c.post('/stock-counts', { branch_id: branches.B3 }, who.hnin);
  expect(started.status).toBe(201);
  const { id, items } = started.body as {
    id: string;
    items: { id: string; product: { id: string } }[];
  };
  const lines = items.flatMap((line) => {
    const quantity = entered[line.product.id];
    return quantity === undefined ? [] : [{ item_id: line.id, counted_quantity: quantity }];
  });
  expect((await c.patch(`/stock-counts/${id}/items`, { items: lines }, who.hnin)).status).toBe(200);
  return id;
}
const review = (id: string, caller: { readonly cookie: string }) =>
  c.get(`/stock-counts/${id}/review`, caller);
const costOf = (body: Review, product: string) =>
  body.items.find((item) => item.product.id === product)?.last_unit_cost_amount;

describe('add-purchases · inventory · The count review shows the cost of the differences', () => {
  it('Scenario: no purchase posted yet — no cost on any line and no approximate cost', async () => {
    const id = await countWith({ [products.HAIR_COLOUR_BLACK]: 2, [products.SHAMPOO]: 3 });
    const res = await review(id, who.hnin);
    expect(res.status).toBe(200);
    const body = res.body as Review;
    expect(body.items.map((item) => item.last_unit_cost_amount)).toStrictEqual(
      body.items.map(() => null),
    );
    expect(body.summary.approx_cost_amount).toBeNull();
    expect((await c.post(`/stock-counts/${id}/cancel`, {}, who.hnin)).status).toBe(200);
  });

  it('Scenario: Ma Hnin reviews a B3 count after P1 — 9,000 and 5,000, approximately 14,000', async () => {
    await postP1();
    const id = await countWith({ [products.HAIR_COLOUR_BLACK]: 7, [products.SHAMPOO]: 12 });
    const res = await review(id, who.hnin);
    expect(res.status).toBe(200);
    const body = res.body as Review;
    expect(costOf(body, products.HAIR_COLOUR_BLACK)).toBe(9_000);
    expect(costOf(body, products.SHAMPOO)).toBe(5_000);
    // Pomade has no purchase line anywhere: no cost, and it is not counted either.
    expect(costOf(body, products.POMADE)).toBeNull();
    expect(body.summary.approx_cost_amount).toBe(14_000);
    // The summary covers every line whatever the filter: filtering to one product keeps the sum.
    const filtered = await c.get(`/stock-counts/${id}/review?filter=different`, who.hnin);
    expect((filtered.body as Review).summary.approx_cost_amount).toBe(14_000);
    reviewedCount = id;
  });

  it('Scenario: a counter without a purchase code — every cost and the approximate cost are null', async () => {
    const res = await review(reviewedCount, counter);
    expect(res.status).toBe(200);
    const body = res.body as Review;
    expect(body.items.map((item) => item.last_unit_cost_amount)).toStrictEqual(
      body.items.map(() => null),
    );
    expect(body.summary.approx_cost_amount).toBeNull();
    // The differences themselves are still shown to him.
    expect(body.summary).toMatchObject({ short_quantity: 1, over_quantity: 1 });
  });

  it('Scenario: a line with no known cost is left out of the sum; no known cost at all gives null', async () => {
    // One count in progress per branch: the one of the scenarios above is cancelled first.
    expect((await c.post(`/stock-counts/${reviewedCount}/cancel`, {}, who.hnin)).status).toBe(200);
    // Pomade (no cost) counted 4 against 5: the 1 short is left out, the sum stays 14,000.
    const withPomade = await countWith({
      [products.HAIR_COLOUR_BLACK]: 7,
      [products.SHAMPOO]: 12,
      [products.POMADE]: 4,
    });
    const mixed = (await review(withPomade, who.hnin)).body as Review;
    expect(mixed.summary.approx_cost_amount).toBe(14_000);
    expect((await c.post(`/stock-counts/${withPomade}/cancel`, {}, who.hnin)).status).toBe(200);
    // Only Pomade counted: no line with a known cost is counted — null, not 0.
    const pomadeOnly = await countWith({ [products.POMADE]: 4 });
    const none = (await review(pomadeOnly, who.hnin)).body as Review;
    expect(none.summary.approx_cost_amount).toBeNull();
  });
});
