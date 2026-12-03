import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  type CountClient,
  NOW,
  type Callers,
  branches,
  countClient,
  products,
  signInPeople,
  unknownId,
} from './builders/counts.js';
import { clearShifts, scenarioOpeningStock } from './builders/stock.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-stock-counts task 4.5 (audit part) — every count action leaves one audit row (P6-RULE-15 · API-AUD-01 ·
// D-AUD-01 · design D12 · spec "Every count action leaves one audit row"): `stock_count.start` with the requested
// `category_ids` and `notes`, `stock_count.update_items` with the changed lines before and after,
// `stock_count.add_item`, `stock_count.post` and `stock_count.cancel` with its reason; each with `entity_type`
// `stock_counts`, `entity_id` the count and `branch_id` the count's branch. A refusal, a repeated post and a
// repeated cancel write none. The log is append-only, so every check reads by `entity_id`. Monday 05/Oct/2026
// 10:00 AM MMT; the opening stock B3 5 / 3 / 3.
const { users, productCategories, stockAdjustmentReasons } = FIXTURE_IDS;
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
}
interface Count {
  id: string;
  items: Line[];
}

const rowsOf = (id: string) =>
  s.prisma.audit_events.findMany({ where: { entity_id: id }, orderBy: { id: 'asc' } });
const actions = async (id: string) => (await rowsOf(id)).map((row) => row.action);

describe('add-stock-counts · inventory · Every count action leaves one audit row', () => {
  it('Scenario: The start row keeps the scope — a Hair care count at B3 holds the requested category_ids and notes', async () => {
    const res = await c.post(
      '/stock-counts',
      {
        branch_id: branches.B3,
        category_ids: [productCategories.HAIR_CARE, productCategories.HAIR_CARE],
        notes: 'Quarter end',
      },
      who.hnin,
    );
    expect(res.status).toBe(201);
    const count = res.body as Count;
    const rows = await rowsOf(count.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      action: 'stock_count.start',
      entity_type: 'stock_counts',
      entity_id: count.id,
      branch_id: branches.B3,
      actor_user_id: users.E002,
      after_data: {
        branch_id: branches.B3,
        category_ids: [productCategories.HAIR_CARE],
        notes: 'Quarter end',
        line_count: 1,
      },
    });
    expect(
      (await c.post(`/stock-counts/${count.id}/cancel`, { reason: 'Test' }, who.hnin)).status,
    ).toBe(200);
  });

  it('one row per entry (the changed lines before and after), add, post and cancel; none on a refusal or a repeat', async () => {
    s.clock?.set(NOW);
    const started = await c.post('/stock-counts', { branch_id: branches.B3 }, who.hnin);
    const count = started.body as Count;
    const line = (product: string) => {
      const found = count.items.find((item) => item.product.id === product);
      if (found === undefined) throw new Error('no line');
      return found.id;
    };
    expect(await actions(count.id)).toStrictEqual(['stock_count.start']);

    // Refusals before any write: an unknown line (400), a disabled reason is covered in the entry tests.
    const refused = await c.patch(
      `/stock-counts/${count.id}/items`,
      { items: [{ item_id: unknownId(), counted_quantity: 1 }] },
      who.hnin,
    );
    expect(refused.status).toBe(400);
    const barber = await c.post(`/stock-counts/${count.id}/cancel`, { reason: 'No' }, who.aung);
    expect(barber.status).toBe(403);
    expect(await actions(count.id)).toStrictEqual(['stock_count.start']);

    s.clock?.set(at('10:05:00'));
    const entry = await c.patch(
      `/stock-counts/${count.id}/items`,
      {
        items: [
          {
            item_id: line(products.POMADE),
            counted_quantity: 4,
            adjustment_reason_id: stockAdjustmentReasons.LOST,
            note: 'One box missing',
          },
          { item_id: line(products.HAIR_COLOUR_BLACK), counted_quantity: 3 },
          { item_id: line(products.SHAMPOO), counted_quantity: 3 },
        ],
      },
      who.hnin,
    );
    expect(entry.status).toBe(200);
    // Entering the same values again changes no line: the row is still written (one per entry), with no lines in it.
    s.clock?.set(at('10:06:00'));
    const repeat = await c.patch(
      `/stock-counts/${count.id}/items`,
      { items: [{ item_id: line(products.HAIR_COLOUR_BLACK), counted_quantity: 3 }] },
      who.hnin,
    );
    expect(repeat.status).toBe(200);
    expect(await actions(count.id)).toStrictEqual([
      'stock_count.start',
      'stock_count.update_items',
      'stock_count.update_items',
    ]);
    const updates = (await rowsOf(count.id)).filter(
      (row) => row.action === 'stock_count.update_items',
    );
    expect(updates[0]).toMatchObject({
      entity_type: 'stock_counts',
      branch_id: branches.B3,
      before_data: {
        items: expect.arrayContaining([
          {
            item_id: line(products.POMADE),
            counted_quantity: null,
            adjustment_reason_id: null,
            note: null,
          },
        ]) as unknown,
      },
      after_data: {
        items: expect.arrayContaining([
          {
            item_id: line(products.POMADE),
            counted_quantity: 4,
            adjustment_reason_id: stockAdjustmentReasons.LOST,
            note: 'One box missing',
          },
        ]) as unknown,
      },
    });
    expect(updates[1]?.after_data).toStrictEqual({ items: [] });

    s.clock?.set(at('10:30:00'));
    const posted = await c.post(`/stock-counts/${count.id}/post`, {}, who.hnin);
    expect(posted.status).toBe(200);
    const afterPost = (await actions(count.id)).length;
    const postRows = (await rowsOf(count.id)).filter((row) => row.action === 'stock_count.post');
    expect(postRows).toHaveLength(1);
    expect(postRows[0]).toMatchObject({
      entity_type: 'stock_counts',
      branch_id: branches.B3,
      actor_user_id: users.E002,
      after_data: { different: 1, short_quantity: 1, over_quantity: 0 },
    });
    const movementIds = (postRows[0]?.after_data as { movement_ids: string[] }).movement_ids;
    expect(movementIds).toHaveLength(1);
    expect(
      (await s.prisma.stock_movements.findUniqueOrThrow({ where: { id: movementIds[0] } }))
        .quantity_delta,
    ).toBe(-1);

    // A repeated post, and a refused cancel of a POSTED count: no new row.
    expect((await c.post(`/stock-counts/${count.id}/post`, {}, who.hnin)).status).toBe(200);
    expect(
      (await c.post(`/stock-counts/${count.id}/cancel`, { reason: 'Late' }, who.hnin)).status,
    ).toBe(409);
    expect((await actions(count.id)).length).toBe(afterPost);
  });

  it('one add row, one cancel row with its reason; a repeated cancel and a blank reason write none', async () => {
    s.clock?.set(NOW);
    const started = await c.post(
      '/stock-counts',
      { branch_id: branches.B3, category_ids: [productCategories.HAIR_CARE] },
      who.hnin,
    );
    const count = started.body as Count;
    s.clock?.set(at('10:08:00'));
    const added = await c.post(
      `/stock-counts/${count.id}/items`,
      { product_id: products.POMADE, counted_quantity: 5 },
      who.hnin,
    );
    expect(added.status).toBe(200);
    const addRows = (await rowsOf(count.id)).filter((row) => row.action === 'stock_count.add_item');
    expect(addRows).toHaveLength(1);
    expect(addRows[0]).toMatchObject({
      entity_type: 'stock_counts',
      branch_id: branches.B3,
      before_data: null,
      after_data: { product_id: products.POMADE, expected_quantity: 4, counted_quantity: 5 },
    });
    // A refused add (already on the count) writes no row.
    expect(
      (await c.post(`/stock-counts/${count.id}/items`, { product_id: products.POMADE }, who.hnin))
        .status,
    ).toBe(409);

    s.clock?.set(at('10:15:00'));
    expect(
      (await c.post(`/stock-counts/${count.id}/cancel`, { reason: '  ' }, who.hnin)).status,
    ).toBe(400);
    expect(
      (await c.post(`/stock-counts/${count.id}/cancel`, { reason: 'Started by mistake' }, who.hnin))
        .status,
    ).toBe(200);
    expect(
      (await c.post(`/stock-counts/${count.id}/cancel`, { reason: 'Again' }, who.hnin)).status,
    ).toBe(200);
    const cancelRows = (await rowsOf(count.id)).filter(
      (row) => row.action === 'stock_count.cancel',
    );
    expect(cancelRows).toHaveLength(1);
    expect(cancelRows[0]).toMatchObject({
      reason: 'Started by mistake',
      entity_type: 'stock_counts',
      branch_id: branches.B3,
      actor_user_id: users.E002,
    });
    expect(await actions(count.id)).toStrictEqual([
      'stock_count.start',
      'stock_count.add_item',
      'stock_count.cancel',
    ]);
  });
});
