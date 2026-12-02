import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  type CountClient,
  NOW,
  type Callers,
  branches,
  cancelDirect,
  countClient,
  products,
  signInPeople,
  written,
} from './builders/counts.js';
import { clearShifts, scenarioOpeningStock } from './builders/stock.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-stock-counts task 3.5 — the review (P6.CNT.06 · P6-RULE-10 · owner D8 · F-P6-03 · CN1 ★ · design D7 · spec
// "Review the differences before posting"): the filters, the summary arithmetic over every line whatever the
// filter, the cost members that stay null, the reach (a barber 403, another branch's manager 404) and a read that
// writes nothing. Monday 05/Oct/2026 10:00 AM MMT; the opening stock B3 Pomade 5, Hair colour black 3, Shampoo 3.
let s: SeededApp;
let c: CountClient;
let who: Callers;

beforeAll(async () => {
  s = await seededApp(NOW);
  await clearShifts(s.prisma, '2026-10-05', NOW);
  await scenarioOpeningStock(s.prisma);
  c = countClient(s);
  who = await signInPeople(s);
}, 60_000);
afterAll(() => s.close());

interface Line {
  id: string;
  product: { id: string };
}
interface ReviewItem {
  item_id: string;
  product: { id: string };
  expected_quantity: number;
  counted_quantity: number | null;
  difference_quantity: number | null;
  last_unit_cost_amount: number | null;
}
interface Review {
  count_id: string;
  status: number;
  items: ReviewItem[];
  summary: Record<string, number | null>;
}

/** A fresh count at B3 with the given counted quantities entered through the API. */
async function countWith(entered: Record<string, number>): Promise<string> {
  const started = await c.post('/stock-counts', { branch_id: branches.B3 }, who.hnin);
  expect(started.status).toBe(201);
  const { id, items } = started.body as { id: string; items: Line[] };
  const lines = items.flatMap((line) => {
    const quantity = entered[line.product.id];
    return quantity === undefined ? [] : [{ item_id: line.id, counted_quantity: quantity }];
  });
  if (lines.length > 0) {
    expect((await c.patch(`/stock-counts/${id}/items`, { items: lines }, who.hnin)).status).toBe(
      200,
    );
  }
  return id;
}
const review = (id: string, query = '', caller = who.hnin) =>
  c.get(`/stock-counts/${id}/review${query}`, caller);

describe('add-stock-counts · inventory · Review the differences before posting', () => {
  it('Scenario: One short — filter=different holds Pomade only, the summary counts all three lines', async () => {
    const id = await countWith({
      [products.POMADE]: 4,
      [products.HAIR_COLOUR_BLACK]: 3,
      [products.SHAMPOO]: 3,
    });
    const before = await written(s.prisma);
    const res = await review(id, '?filter=different');
    const body = res.body as Review;
    expect(res.status).toBe(200);
    expect(body).toMatchObject({ count_id: id, status: 1 });
    expect(body.items).toHaveLength(1);
    expect(body.items[0]).toMatchObject({
      product: { id: products.POMADE },
      expected_quantity: 5,
      counted_quantity: 4,
      difference_quantity: -1,
      last_unit_cost_amount: null,
    });
    expect(body.summary).toStrictEqual({
      total: 3,
      counted: 3,
      uncounted: 0,
      different: 1,
      short_quantity: 1,
      over_quantity: 0,
      approx_cost_amount: null,
    });
    // A read: no row of any kind is written.
    expect(await written(s.prisma)).toStrictEqual(before);
    await cancelDirect(s.prisma, branches.B3, NOW);
  });

  it('Scenario: Short and over — Pomade 4 and Shampoo 4 entered, Hair colour black not', async () => {
    const id = await countWith({ [products.POMADE]: 4, [products.SHAMPOO]: 4 });
    const all = (await review(id)).body as Review;
    expect(
      all.items.map((item) => [
        item.product.id,
        item.expected_quantity,
        item.counted_quantity,
        item.difference_quantity,
      ]),
    ).toStrictEqual([
      [products.POMADE, 5, 4, -1],
      [products.HAIR_COLOUR_BLACK, 3, null, null],
      [products.SHAMPOO, 3, 4, 1],
    ]);
    expect(all.items.every((item) => item.last_unit_cost_amount === null)).toBe(true);
    expect(all.summary).toStrictEqual({
      total: 3,
      counted: 2,
      uncounted: 1,
      different: 2,
      short_quantity: 1,
      over_quantity: 1,
      approx_cost_amount: null,
    });
    // `filter=all` is the default, and the summary ignores the filter.
    expect(((await review(id, '?filter=all')).body as Review).items).toHaveLength(3);
    const different = (await review(id, '?filter=different')).body as Review;
    expect(different.items.map((item) => item.product.id)).toStrictEqual([
      products.POMADE,
      products.SHAMPOO,
    ]);
    expect(different.summary).toStrictEqual(all.summary);
    await cancelDirect(s.prisma, branches.B3, NOW);
  });

  it('Scenario: What is left — filter=uncounted holds Hair colour black with expected 3 and counted null', async () => {
    const id = await countWith({ [products.POMADE]: 5, [products.SHAMPOO]: 3 });
    const res = await review(id, '?filter=uncounted');
    const body = res.body as Review;
    expect(res.status).toBe(200);
    expect(body.items).toHaveLength(1);
    expect(body.items[0]).toMatchObject({
      product: { id: products.HAIR_COLOUR_BLACK },
      expected_quantity: 3,
      counted_quantity: null,
      difference_quantity: null,
    });
    expect(body.summary).toMatchObject({
      uncounted: 1,
      different: 0,
      short_quantity: 0,
      over_quantity: 0,
    });
    // A counted line that matches is in `all` and `uncounted` excludes it; `different` is empty.
    expect(((await review(id, '?filter=different')).body as Review).items).toStrictEqual([]);
    await cancelDirect(s.prisma, branches.B3, NOW);
  });

  it('a filter that is none of the three is 400 validation; a cancelled count reviews the same figures', async () => {
    const id = await countWith({ [products.POMADE]: 4 });
    const bad = await review(id, '?filter=everything');
    expect([bad.status, (bad.body as { code: string }).code]).toStrictEqual([400, 'validation']);
    const live = (await review(id)).body as Review;
    await s.prisma.stock_counts.update({
      where: { id },
      data: { status: 0, cancelled_at: NOW, updated_at: NOW },
    });
    const done = (await review(id)).body as Review;
    expect(done).toMatchObject({ status: 0 });
    expect(done.items).toStrictEqual(live.items);
    expect(done.summary).toStrictEqual(live.summary);
  });

  it('Scenario: A barber has no review (403 forbidden, stock.count) and another branch’s manager gets 404', async () => {
    const id = await countWith({});
    const barber = await review(id, '', who.aung);
    expect([barber.status, barber.body]).toMatchObject([
      403,
      { code: 'forbidden', context: { required: 'stock.count' } },
    ]);
    const other = await review(id, '', who.zaw);
    expect([other.status, (other.body as { code: string }).code]).toStrictEqual([404, 'not_found']);
    expect((await review(id, '', who.kyawZin)).status).toBe(200);
    await cancelDirect(s.prisma, branches.B3, NOW);
  });
});
