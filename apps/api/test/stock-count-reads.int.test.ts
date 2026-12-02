import { FIXTURE_IDS } from '@point/shared/testing';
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
} from './builders/counts.js';
import { clearShifts, scenarioOpeningStock } from './builders/stock.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-stock-counts task 2.5 — the reads (P6.CNT.01 · P6.CNT.03 · Part 6 §14 · API-DATA-05 · design D10 · CN3 ★ ·
// spec "The counter does not see the system quantity while counting" and "Read one count and list the counts"):
// the detail is blind while IN_PROGRESS and full after a post or a cancel, `category_ids` come in category order,
// `progress` counts the entered lines, and the list filters, pages and stays inside the caller's branches. Monday
// 05/Oct/2026 10:00 AM MMT; Ma Hnin's count at B3 has Pomade 4 and Hair colour black 3 entered (the entry route
// is a later part, so the lines are written with SQL as the entry would).
let s: SeededApp;
let c: CountClient;
let who: Callers;
let count = '';
let openingB3 = '';
const { productCategories, users } = FIXTURE_IDS;

beforeAll(async () => {
  s = await seededApp(NOW);
  await clearShifts(s.prisma, '2026-10-05', NOW);
  await scenarioOpeningStock(s.prisma);
  openingB3 = (await s.prisma.stock_counts.findFirstOrThrow({ where: { branch_id: branches.B3 } }))
    .id;
  c = countClient(s);
  who = await signInPeople(s);
  const res = await c.post('/stock-counts', { branch_id: branches.B3 }, who.hnin);
  count = (res.body as { id: string }).id;
  for (const [product, counted] of [
    [products.POMADE, 4],
    [products.HAIR_COLOUR_BLACK, 3],
  ] as const) {
    await s.prisma.stock_count_items.updateMany({
      where: { stock_count_id: count, product_id: product },
      data: { counted_quantity: counted, updated_at: new Date('2026-10-05T10:05:00+06:30') },
    });
  }
  await s.prisma.stock_counts.update({
    where: { id: count },
    data: { updated_at: new Date('2026-10-05T10:05:00+06:30') },
  });
}, 60_000);
afterAll(() => s.close());

interface Line {
  product: { id: string };
  counted_quantity: number | null;
  expected_quantity: number | null;
  difference_quantity: number | null;
}
interface Detail {
  status: number;
  category_ids: string[];
  progress: { counted: number; total: number };
  items: Line[];
  updated_at: string;
  posted_at: string | null;
  posted_by: { user_id: string; display_name: string } | null;
  cancelled_at: string | null;
}
interface Page {
  items: {
    id: string;
    status: number;
    progress: { counted: number; total: number };
    different_count: number | null;
    started_by: { display_name: string };
  }[];
  next_cursor: string | null;
  total: number;
}
const detail = async (id: string, caller = who.hnin) =>
  (await c.get(`/stock-counts/${id}`, caller)).body as Detail;
const page = async (query: string, caller = who.hnin) => {
  const res = await c.get(`/stock-counts${query}`, caller);
  expect(res.status).toBe(200);
  return res.body as Page;
};

describe('add-stock-counts · inventory · The counter does not see the system quantity while counting', () => {
  it('Scenario: Blind while counting — Pomade shows counted 4 and no expected or difference', async () => {
    const body = await detail(count);
    const pomade = body.items.find((line) => line.product.id === products.POMADE);
    expect(pomade).toMatchObject({
      counted_quantity: 4,
      expected_quantity: null,
      difference_quantity: null,
    });
    for (const line of body.items) {
      expect([line.expected_quantity, line.difference_quantity]).toStrictEqual([null, null]);
    }
  });

  it('a barber with only stock.usage reads the same blind count', async () => {
    const body = await detail(count, who.aung);
    expect(body.items.map((line) => line.expected_quantity)).toStrictEqual([null, null, null]);
  });

  it('the detail carries category_ids in category order, progress and the edit stamp', async () => {
    const body = await detail(count);
    expect(body.category_ids).toStrictEqual([
      productCategories.STYLING,
      productCategories.HAIR_COLOUR,
      productCategories.HAIR_CARE,
    ]);
    expect(body.progress).toStrictEqual({ counted: 2, total: 3 });
    expect(body.updated_at).toBe('2026-10-05T10:05:00.000+06:30');
    expect(body.items.map((line) => line.product.id)).toStrictEqual([
      products.POMADE,
      products.HAIR_COLOUR_BLACK,
      products.SHAMPOO,
    ]);
  });
});

describe('add-stock-counts · inventory · Read one count and list the counts', () => {
  it('Scenario: The list at Point 3.0 — the 05/Oct count first, then the opening count with different_count 3', async () => {
    const body = await page(`?branch_id=${branches.B3}`);
    expect(body.total).toBe(2);
    expect(body.next_cursor).toBeNull();
    expect(
      body.items.map((row) => [row.id, row.status, row.progress, row.different_count]),
    ).toStrictEqual([
      [count, 1, { counted: 2, total: 3 }, null],
      [openingB3, 2, { counted: 3, total: 3 }, 3],
    ]);
    expect(body.items[0]?.started_by.display_name).toBe('Ma Hnin');
    expect(body.items[1]?.started_by.display_name).toBe('U Kyaw Zin');
  });

  it('Scenario: In progress only', async () => {
    const body = await page('?status=1');
    expect(body.items.map((row) => row.id)).toStrictEqual([count]);
    expect(body.total).toBe(1);
  });

  it('status is repeatable and 0 – 2 only', async () => {
    expect((await page('?status=1&status=2')).total).toBe(2);
    expect((await page('?status=0')).total).toBe(0);
    expect((await c.get('/stock-counts?status=3', who.hnin)).status).toBe(400);
  });

  it('from / to are the MMT date of started_at; to before from is 400 end_before_start', async () => {
    expect((await page('?from=2026-10-05&to=2026-10-05')).items.map((row) => row.id)).toStrictEqual(
      [count],
    );
    expect((await page('?from=2026-10-01&to=2026-10-01')).items.map((row) => row.id)).toStrictEqual(
      [openingB3],
    );
    expect((await page('?from=2026-10-02&to=2026-10-04')).total).toBe(0);
    const bad = await c.get('/stock-counts?from=2026-10-05&to=2026-10-04', who.hnin);
    expect([bad.status, bad.body]).toMatchObject([
      400,
      { code: 'validation', errors: [{ field: 'to', code: 'end_before_start' }] },
    ]);
  });

  it('pages with limit=1: the cursor continues, the total stays 2, the last page has no cursor', async () => {
    const first = await page('?limit=1');
    expect(first.items.map((row) => row.id)).toStrictEqual([count]);
    expect(first.total).toBe(2);
    expect(first.next_cursor).not.toBeNull();
    const second = await page(`?limit=1&cursor=${first.next_cursor ?? ''}`);
    expect(second.items.map((row) => row.id)).toStrictEqual([openingB3]);
    expect(second.next_cursor).toBeNull();
    expect((await c.get('/stock-counts?limit=0', who.hnin)).status).toBe(400);
    expect((await c.get('/stock-counts?cursor=oops', who.hnin)).status).toBe(400);
  });

  it('Scenario: Another branch’s counts stay hidden — Ko Zaw lists only B1’s opening count', async () => {
    const body = await page('', who.zaw);
    expect(body.total).toBe(1);
    expect(body.items.map((row) => [row.status, row.different_count])).toStrictEqual([[2, 1]]);
    expect(body.items.map((row) => row.id)).not.toContain(count);
    // A branch outside the scope answers an empty page, never an error.
    const hidden = await page(`?branch_id=${branches.B3}`, who.zaw);
    expect([hidden.items, hidden.total]).toStrictEqual([[], 0]);
  });

  it('the Admin sees every branch and a barber the counts of his own', async () => {
    expect((await page('', who.kyawZin)).total).toBe(3);
    expect((await page('', who.aung)).total).toBe(2);
  });

  it('Scenario: Visible after posting — Pomade 4 of expected 5 shows difference −1', async () => {
    const at = new Date('2026-10-05T10:30:00+06:30');
    await s.prisma.stock_count_items.updateMany({
      where: { stock_count_id: count, product_id: products.SHAMPOO },
      data: { counted_quantity: 3 },
    });
    await s.prisma.stock_counts.update({
      where: { id: count },
      data: { status: 2, posted_at: at, posted_by_user_id: users.E002, updated_at: at },
    });
    const body = await detail(count);
    expect(body.status).toBe(2);
    expect(
      body.items.map((line) => [
        line.expected_quantity,
        line.counted_quantity,
        line.difference_quantity,
      ]),
    ).toStrictEqual([
      [5, 4, -1],
      [3, 3, 0],
      [3, 3, 0],
    ]);
    expect(body.posted_at).toBe('2026-10-05T10:30:00.000+06:30');
    expect(body.posted_by).toStrictEqual({ user_id: users.E002, display_name: 'Ma Hnin' });
    expect((await page(`?branch_id=${branches.B3}&status=2`)).items[0]?.different_count).toBe(1);
  });

  it('a cancelled count is no longer blind and carries cancelled_at', async () => {
    const res = await c.post('/stock-counts', { branch_id: branches.B3 }, who.hnin);
    expect(res.status).toBe(201);
    const cancelled = (res.body as { id: string }).id;
    await cancelDirect(s.prisma, branches.B3, new Date('2026-10-05T10:15:00+06:30'));
    const body = await detail(cancelled);
    expect(body.status).toBe(0);
    expect(body.cancelled_at).toBe('2026-10-05T10:15:00.000+06:30');
    expect(body.items.map((line) => line.expected_quantity)).toStrictEqual([5, 3, 3]);
    const row = (await page('?status=0')).items[0];
    expect([row?.status, row?.different_count]).toStrictEqual([0, null]);
  });
});
