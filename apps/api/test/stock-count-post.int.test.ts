import { StockCountStatus, businessDateOf } from '@point/shared';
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
  written,
} from './builders/counts.js';
import { clearShifts, scenarioOpeningStock } from './builders/stock.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-stock-counts task 4.1 — the post (P6.CNT.07 · P6-RULE-10 · P6-RULE-02 · P6-RULE-16 · F-P6-07 · R2-19 · owner
// D9 · design D4 · D8 · spec "A count is posted only when every line is counted" · "Posting writes one COUNT_ADJUST
// per difference" · "The first count of a branch is its opening balance"). Money-adjacent, so the rules were
// written before the code: the movement is counted − expected with no reason and no note, `occurred_at` is the post
// time, the level moves by exactly that and below zero is a warning, never a refusal. Monday 05/Oct/2026 10:00 AM
// MMT; the opening stock B3 Pomade 5, Hair colour black 3, Shampoo 3; B1 Pomade 2; B2 nothing. The scenarios run
// in order on one database, so each starts from what the one before left.
const { users, stockAdjustmentReasons } = FIXTURE_IDS;
const at = (time: string) => new Date(`2026-10-05T${time}+06:30`);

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
  counted_quantity: number | null;
  expected_quantity: number | null;
  difference_quantity: number | null;
}
interface Count {
  id: string;
  status: number;
  progress: { counted: number; total: number };
  items: Line[];
  posted_at: string | null;
  posted_by: { user_id: string } | null;
  updated_at: string;
  warnings?: { code: string; params: Record<string, number | string> }[];
}

/** Starts a count of the branch at 10:00 and enters the quantities (by product) at 10:20. */
async function counted(
  branch: string,
  entered: Record<string, number>,
  caller = who.hnin,
): Promise<Count> {
  s.clock?.set(NOW);
  const started = await c.post('/stock-counts', { branch_id: branch }, caller);
  expect(started.status).toBe(201);
  const count = started.body as Count;
  s.clock?.set(at('10:20:00'));
  const items = count.items.flatMap((line) => {
    const quantity = entered[line.product.id];
    return quantity === undefined ? [] : [{ item_id: line.id, counted_quantity: quantity }];
  });
  if (items.length > 0) {
    expect((await c.patch(`/stock-counts/${count.id}/items`, { items }, caller)).status).toBe(200);
  }
  return count;
}
const post = (id: string, caller = who.hnin, body: object = {}) =>
  c.post(`/stock-counts/${id}/post`, body, caller);
const movementsOf = (countId: string) =>
  s.prisma.stock_movements.findMany({
    where: { stock_count_items: { stock_count_id: countId } },
    orderBy: { id: 'asc' },
  });
const quantity = async (branch: string, product: string) =>
  (
    await s.prisma.branch_stock_levels.findFirstOrThrow({
      where: { branch_id: branch, product_id: product },
    })
  ).quantity_on_hand;
const problem = (res: { body: unknown }) => res.body as { code: string; context?: unknown };

describe('add-stock-counts · inventory · A count is posted only when every line is counted', () => {
  it('Scenario: One line left — 422 count_incomplete with the number of uncounted lines, nothing written', async () => {
    const count = await counted(branches.B3, { [products.POMADE]: 5, [products.SHAMPOO]: 3 });
    const before = await written(s.prisma);
    s.clock?.set(at('10:30:00'));
    const res = await post(count.id);
    expect([res.status, problem(res)]).toMatchObject([
      422,
      { code: 'count_incomplete', context: { uncounted: 1 } },
    ]);
    expect(await written(s.prisma)).toStrictEqual(before);
    expect(
      (await s.prisma.stock_counts.findUniqueOrThrow({ where: { id: count.id } })).status,
    ).toBe(StockCountStatus.IN_PROGRESS);
    // With nothing entered at all, every line is uncounted.
    await cancelDirect(s.prisma, branches.B3, NOW);
    const none = await counted(branches.B3, {});
    const all = await post(none.id);
    expect(problem(all)).toMatchObject({ code: 'count_incomplete', context: { uncounted: 3 } });
    await cancelDirect(s.prisma, branches.B3, NOW);
  });
});

describe('add-stock-counts · inventory · Posting writes one COUNT_ADJUST per difference', () => {
  it('Scenario: Pomade one short — one movement of −1 with no reason and no note, level 4, the reason read from the line', async () => {
    const count = await counted(branches.B3, {
      [products.POMADE]: 4,
      [products.HAIR_COLOUR_BLACK]: 3,
      [products.SHAMPOO]: 3,
    });
    const pomade = count.items.find((line) => line.product.id === products.POMADE);
    await c.patch(
      `/stock-counts/${count.id}/items`,
      {
        items: [
          {
            item_id: pomade?.id,
            counted_quantity: 4,
            adjustment_reason_id: stockAdjustmentReasons.LOST,
            note: 'One box missing',
          },
        ],
      },
      who.hnin,
    );
    s.clock?.set(at('10:30:00'));
    const res = await post(count.id);
    const body = res.body as Count;
    expect(res.status).toBe(200);
    expect(body).toMatchObject({
      status: 2,
      posted_at: '2026-10-05T10:30:00.000+06:30',
      posted_by: { user_id: users.E002 },
      warnings: [],
    });
    // The answer is full: no longer blind.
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
    const written_ = await movementsOf(count.id);
    expect(written_).toHaveLength(1);
    expect(written_[0]).toMatchObject({
      branch_id: branches.B3,
      product_id: products.POMADE,
      movement_type: 7,
      quantity_delta: -1,
      stock_count_item_id: pomade?.id,
      adjustment_reason_id: null,
      note: null,
      recorded_by_user_id: users.E002,
      occurred_at: at('10:30:00'),
    });
    expect(written_.map((row) => businessDateOf(row.business_date))).toStrictEqual(['2026-10-05']);
    expect(await quantity(branches.B3, products.POMADE)).toBe(4);
    // The line keeps its reason and note; the movement list shows the reason read from the line.
    const list = await c.get(
      `/stock-movements?branch_id=${branches.B3}&product_id=${products.POMADE}&type=7`,
      who.kyawZin,
    );
    expect(list.status).toBe(200);
    // Newest first: this count's COUNT_ADJUST, then the opening count's +5 (balance 5, no reason).
    expect((list.body as { items: object[] }).items).toMatchObject([
      {
        quantity_delta: -1,
        balance_after: 4,
        adjustment_reason: { id: stockAdjustmentReasons.LOST },
      },
      { quantity_delta: 5, balance_after: 5, adjustment_reason: null },
    ]);
    // The post answered with the stored header too.
    const header = await s.prisma.stock_counts.findUniqueOrThrow({ where: { id: count.id } });
    expect([header.status, header.posted_by_user_id, header.posted_at]).toStrictEqual([
      2,
      users.E002,
      at('10:30:00'),
    ]);
  });

  it('Scenario: Nothing differs — 200 posted and no movement is written', async () => {
    // B3 now holds Pomade 4, Hair colour black 3, Shampoo 3.
    const count = await counted(branches.B3, {
      [products.POMADE]: 4,
      [products.HAIR_COLOUR_BLACK]: 3,
      [products.SHAMPOO]: 3,
    });
    const before = await s.prisma.stock_movements.count();
    s.clock?.set(at('10:35:00'));
    const res = await post(count.id);
    expect([res.status, (res.body as Count).status, (res.body as Count).warnings]).toStrictEqual([
      200,
      2,
      [],
    ]);
    expect(await s.prisma.stock_movements.count()).toBe(before);
    expect(await movementsOf(count.id)).toHaveLength(0);
  });

  it('Scenario: One over — Shampoo +1 (4 − 3) and B3 Shampoo is 4', async () => {
    const count = await counted(branches.B3, {
      [products.POMADE]: 4,
      [products.HAIR_COLOUR_BLACK]: 3,
      [products.SHAMPOO]: 4,
    });
    s.clock?.set(at('10:40:00'));
    expect((await post(count.id)).status).toBe(200);
    const written_ = await movementsOf(count.id);
    expect(written_.map((row) => [row.product_id, row.quantity_delta])).toStrictEqual([
      [products.SHAMPOO, 1],
    ]);
    expect(await quantity(branches.B3, products.SHAMPOO)).toBe(4);
  });
});

describe('add-stock-counts · inventory · The first count of a branch is its opening balance', () => {
  it('Scenario: Point 2.0 goes live — COUNT_ADJUST from 0, level rows created, low_stock for Shampoo 2', async () => {
    expect(await s.prisma.branch_stock_levels.count({ where: { branch_id: branches.B2 } })).toBe(0);
    s.clock?.set(NOW);
    const started = await c.post('/stock-counts', { branch_id: branches.B2 }, who.kyawZin);
    const count = started.body as Count;
    expect(count.items).toHaveLength(3);
    s.clock?.set(at('10:50:00'));
    const entered: Record<string, number> = {
      [products.POMADE]: 4,
      [products.HAIR_COLOUR_BLACK]: 0,
      [products.SHAMPOO]: 2,
    };
    await c.patch(
      `/stock-counts/${count.id}/items`,
      {
        items: count.items.map((line) => ({
          item_id: line.id,
          counted_quantity: entered[line.product.id],
        })),
      },
      who.kyawZin,
    );
    s.clock?.set(at('11:00:00'));
    const res = await post(count.id, who.kyawZin);
    const body = res.body as Count;
    expect(res.status).toBe(200);
    expect(body.warnings).toStrictEqual([
      {
        code: 'low_stock',
        params: {
          branch_id: branches.B2,
          product_id: products.SHAMPOO,
          quantity_on_hand: 2,
          threshold: 2,
        },
      },
    ]);
    const written_ = await movementsOf(count.id);
    expect(written_.map((row) => row.movement_type)).toStrictEqual([7, 7]);
    expect(
      Object.fromEntries(written_.map((row) => [row.product_id, row.quantity_delta])),
    ).toStrictEqual({
      [products.POMADE]: 4,
      [products.SHAMPOO]: 2,
    });
    expect(written_.every((row) => row.occurred_at.getTime() === at('11:00:00').getTime())).toBe(
      true,
    );
    // Pomade 4 and Shampoo 2 have level rows now; Hair colour black counted 0 from 0 has none.
    expect(await quantity(branches.B2, products.POMADE)).toBe(4);
    expect(await quantity(branches.B2, products.SHAMPOO)).toBe(2);
    expect(
      await s.prisma.branch_stock_levels.count({
        where: { branch_id: branches.B2, product_id: products.HAIR_COLOUR_BLACK },
      }),
    ).toBe(0);
  });

  it('a count that takes a level below zero still posts, with the negative_stock warning (P6-RULE-03)', async () => {
    // The level is lowered with SQL after the start, as a usage would (the real usage race is in stock-count-concurrency).
    s.clock?.set(NOW);
    const started = await c.post('/stock-counts', { branch_id: branches.B3 }, who.hnin);
    const count = started.body as Count;
    await s.prisma.branch_stock_levels.updateMany({
      where: { branch_id: branches.B3, product_id: products.HAIR_COLOUR_BLACK },
      data: { quantity_on_hand: 0 },
    });
    s.clock?.set(at('10:20:00'));
    await c.patch(
      `/stock-counts/${count.id}/items`,
      {
        items: count.items.map((line) => ({
          item_id: line.id,
          counted_quantity: line.product.id === products.HAIR_COLOUR_BLACK ? 1 : 0,
        })),
      },
      who.hnin,
    );
    s.clock?.set(at('10:30:00'));
    const res = await post(count.id);
    const body = res.body as Count;
    expect(res.status).toBe(200);
    // Hair colour black: snapshot 3, counted 1 → −2 on a level of 0 → −2.
    expect(await quantity(branches.B3, products.HAIR_COLOUR_BLACK)).toBe(-2);
    expect(body.warnings).toContainEqual({
      code: 'negative_stock',
      params: {
        branch_id: branches.B3,
        product_id: products.HAIR_COLOUR_BLACK,
        quantity_on_hand: -2,
      },
    });
  });
});
