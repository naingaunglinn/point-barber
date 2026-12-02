import { StockCountStatus } from '@point/shared';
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
  unknownId,
  written,
} from './builders/counts.js';
import { clearShifts, scenarioOpeningStock } from './builders/stock.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-stock-counts tasks 3.1 and 3.3 — the entry and the add (P6.CNT.04 · P6.CNT.05 · P6-RULE-10 · P6-RULE-12 ·
// R2-11 · CN2 ★ · CN4 · design D4 · D6 · spec "Enter counted quantities in bulk" · "A count line's reason is an
// active adjustment reason" · "Add a product found on the shelf" · "Entries stop once the count is no longer in
// progress" · "Count text is Unicode"). Monday 05/Oct/2026 10:00 AM MMT; the opening stock B3 5 / 3 / 3, B1
// Pomade 2, B2 nothing; Ma Hnin's count of B3 starts at 10:00.
const { users, stockAdjustmentReasons, productCategories } = FIXTURE_IDS;
// A note typed with a Zawgyi keyboard (detector probability ≥ 0.95).
const ZAWGYI = 'အမွတ္ ၃၊ စမ္းသပ္လမ္း';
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
  adjustment_reason: { id: string } | null;
  note: string | null;
}
interface Count {
  id: string;
  status: number;
  category_ids: string[];
  progress: { counted: number; total: number };
  items: Line[];
  updated_at: string;
}

/** Starts a count at 10:00 and returns it; `lineOf` finds a line by product. */
async function startCount(branch: string, caller = who.hnin, body: object = {}) {
  s.clock?.set(NOW);
  const res = await c.post('/stock-counts', { branch_id: branch, ...body }, caller);
  expect(res.status).toBe(201);
  return res.body as Count;
}
const lineOf = (count: Count, product: string): Line => {
  const line = count.items.find((item) => item.product.id === product);
  if (line === undefined) throw new Error(`no line for ${product}`);
  return line;
};
const enter = (count: string, items: object[], caller = who.hnin) =>
  c.patch(`/stock-counts/${count}/items`, { items }, caller);
const add = (count: string, body: object, caller = who.hnin) =>
  c.post(`/stock-counts/${count}/items`, body, caller);
const stored = (item: string) =>
  s.prisma.stock_count_items.findUniqueOrThrow({ where: { id: item } });
const header = (id: string) => s.prisma.stock_counts.findUniqueOrThrow({ where: { id } });
const audits = (action: string, id: string) =>
  s.prisma.audit_events.findMany({ where: { action, entity_id: id } });
const problem = (res: { body: unknown }) => res.body as { code: string; context?: unknown };
const setStatus = (id: string, status: number) =>
  s.prisma.stock_counts.update({
    where: { id },
    data:
      status === StockCountStatus.POSTED
        ? { status, posted_at: at('10:30:00'), posted_by_user_id: users.E002 }
        : { status, cancelled_at: at('10:15:00') },
  });

describe('add-stock-counts · inventory · Enter counted quantities in bulk', () => {
  it('Scenario: Two lines counted — progress 2 / 3, blind, the header stamped 10:05, one audit row', async () => {
    const count = await startCount(branches.B3);
    s.clock?.set(at('10:05:00'));
    const before = await written(s.prisma);
    const res = await enter(count.id, [
      { item_id: lineOf(count, products.POMADE).id, counted_quantity: 4 },
      { item_id: lineOf(count, products.HAIR_COLOUR_BLACK).id, counted_quantity: 3 },
    ]);
    const body = res.body as Count;
    expect(res.status).toBe(200);
    expect(body.progress).toStrictEqual({ counted: 2, total: 3 });
    expect(body.updated_at).toBe('2026-10-05T10:05:00.000+06:30');
    expect(body.items.map((line) => [line.counted_quantity, line.expected_quantity])).toStrictEqual(
      [
        [4, null],
        [3, null],
        [null, null],
      ],
    );
    expect(body.items.every((line) => line.difference_quantity === null)).toBe(true);
    expect((await stored(lineOf(count, products.POMADE).id)).expected_quantity).toBe(5);
    expect((await header(count.id)).updated_at).toStrictEqual(at('10:05:00'));
    const rows = await audits('stock_count.update_items', count.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ entity_type: 'stock_counts', branch_id: branches.B3 });
    // The entry reads nothing but lines: no level row, no movement.
    const after = await written(s.prisma);
    expect([after.movements, after.quantities]).toStrictEqual([
      before.movements,
      before.quantities,
    ]);
    expect(after.audit).toBe(before.audit + 1);

    // Uncount a line: null puts the line back to "not counted".
    const pomade = lineOf(count, products.POMADE).id;
    const uncounted = (await enter(count.id, [{ item_id: pomade, counted_quantity: null }]))
      .body as Count;
    expect(lineOf(uncounted, products.POMADE).counted_quantity).toBeNull();
    expect(uncounted.progress.counted).toBe(1);
    await cancelDirect(s.prisma, branches.B3, NOW);
  });

  it('an omitted reason and note keep the stored ones; null clears them (CN4)', async () => {
    const count = await startCount(branches.B3);
    const pomade = lineOf(count, products.POMADE).id;
    await enter(count.id, [
      {
        item_id: pomade,
        counted_quantity: 4,
        adjustment_reason_id: stockAdjustmentReasons.LOST,
        note: 'One box missing',
      },
    ]);
    // Only the quantity is sent: the reason and the note stay.
    const kept = (await enter(count.id, [{ item_id: pomade, counted_quantity: 3 }])).body as Count;
    expect(lineOf(kept, products.POMADE)).toMatchObject({
      counted_quantity: 3,
      adjustment_reason: { id: stockAdjustmentReasons.LOST },
      note: 'One box missing',
    });
    // Null clears the reason; the note stays. A blank note is stored as null.
    const cleared = (
      await enter(count.id, [{ item_id: pomade, counted_quantity: 3, adjustment_reason_id: null }])
    ).body as Count;
    expect(lineOf(cleared, products.POMADE)).toMatchObject({
      adjustment_reason: null,
      note: 'One box missing',
    });
    const blank = (await enter(count.id, [{ item_id: pomade, counted_quantity: 3, note: '  ' }]))
      .body as Count;
    expect(lineOf(blank, products.POMADE).note).toBeNull();
    await cancelDirect(s.prisma, branches.B3, NOW);
  });

  it('Scenario: Last write wins — Shampoo 3 at 10:06, then 2 from another phone at 10:07', async () => {
    const count = await startCount(branches.B3);
    const shampoo = lineOf(count, products.SHAMPOO).id;
    s.clock?.set(at('10:06:00'));
    expect((await enter(count.id, [{ item_id: shampoo, counted_quantity: 3 }])).status).toBe(200);
    s.clock?.set(at('10:07:00'));
    const res = await enter(count.id, [{ item_id: shampoo, counted_quantity: 2 }], who.kyawZin);
    expect(res.status).toBe(200);
    expect(lineOf(res.body as Count, products.SHAMPOO).counted_quantity).toBe(2);
    expect((await stored(shampoo)).counted_quantity).toBe(2);
    expect((await stored(shampoo)).updated_at).toStrictEqual(at('10:07:00'));
    await cancelDirect(s.prisma, branches.B3, NOW);
  });

  it('Scenario: Too many — 100,001 is 400 validation at items[0].counted_quantity; 100,000 and 0 are stored', async () => {
    const count = await startCount(branches.B3);
    const pomade = lineOf(count, products.POMADE).id;
    const before = await written(s.prisma);
    const over = await enter(count.id, [{ item_id: pomade, counted_quantity: 100_001 }]);
    expect(over.status).toBe(400);
    expect(over.body).toMatchObject({
      code: 'validation',
      errors: [{ field: 'items[0].counted_quantity', code: 'too_big' }],
    });
    expect(await written(s.prisma)).toStrictEqual(before);
    for (const quantity of [100_000, 0]) {
      expect(
        (await enter(count.id, [{ item_id: pomade, counted_quantity: quantity }])).status,
      ).toBe(200);
      expect((await stored(pomade)).counted_quantity).toBe(quantity);
    }
    await cancelDirect(s.prisma, branches.B3, NOW);
  });

  it('Scenario: A line of another count, or one line twice — 400 at items[n].item_id and nothing changes', async () => {
    const count = await startCount(branches.B3);
    s.clock?.set(NOW);
    const other = await startCount(branches.B1, who.zaw);
    const pomade = lineOf(count, products.POMADE).id;
    const before = await written(s.prisma);
    const foreign = await enter(count.id, [
      { item_id: pomade, counted_quantity: 4 },
      { item_id: lineOf(other, products.POMADE).id, counted_quantity: 1 },
    ]);
    expect(foreign.status).toBe(400);
    expect(foreign.body).toMatchObject({
      code: 'validation',
      errors: [{ field: 'items[1].item_id' }],
    });
    const unknown = await enter(count.id, [{ item_id: unknownId(), counted_quantity: 1 }]);
    expect(unknown.body).toMatchObject({
      code: 'validation',
      errors: [{ field: 'items[0].item_id' }],
    });
    const twice = await enter(count.id, [
      { item_id: pomade, counted_quantity: 4 },
      { item_id: pomade, counted_quantity: 5 },
    ]);
    expect(twice.status).toBe(400);
    expect(twice.body).toMatchObject({
      code: 'validation',
      errors: [{ field: 'items[1].item_id' }],
    });
    // The whole request is one transaction: the valid first item of each request was not stored either.
    expect((await stored(pomade)).counted_quantity).toBeNull();
    expect(await written(s.prisma)).toStrictEqual(before);
    await cancelDirect(s.prisma, branches.B3, NOW);
    await cancelDirect(s.prisma, branches.B1, NOW);
  });

  it('Scenario: Lost on Pomade — reason and note are stored on the line', async () => {
    const count = await startCount(branches.B3);
    const pomade = lineOf(count, products.POMADE).id;
    const res = await enter(count.id, [
      {
        item_id: pomade,
        counted_quantity: 4,
        adjustment_reason_id: stockAdjustmentReasons.LOST,
        note: 'One box missing',
      },
    ]);
    expect(res.status).toBe(200);
    expect(lineOf(res.body as Count, products.POMADE)).toMatchObject({
      counted_quantity: 4,
      adjustment_reason: { id: stockAdjustmentReasons.LOST },
      note: 'One box missing',
    });
    expect(await stored(pomade)).toMatchObject({
      adjustment_reason_id: stockAdjustmentReasons.LOST,
      note: 'One box missing',
    });
    await cancelDirect(s.prisma, branches.B3, NOW);
  });

  it('Scenario: A disabled reason is 422 reason_inactive, an unknown one 404, a stored one stays when disabled later', async () => {
    const count = await startCount(branches.B3);
    const pomade = lineOf(count, products.POMADE).id;
    await enter(count.id, [
      { item_id: pomade, counted_quantity: 4, adjustment_reason_id: stockAdjustmentReasons.LOST },
    ]);
    await s.prisma.stock_adjustment_reasons.update({
      where: { id: stockAdjustmentReasons.LOST },
      data: { status: 0 },
    });
    const before = await written(s.prisma);
    // Sent on another line: refused.
    const shampoo = lineOf(count, products.SHAMPOO).id;
    const disabled = await enter(count.id, [
      { item_id: shampoo, counted_quantity: 2, adjustment_reason_id: stockAdjustmentReasons.LOST },
    ]);
    expect([disabled.status, problem(disabled).code]).toStrictEqual([422, 'reason_inactive']);
    expect((await stored(shampoo)).counted_quantity).toBeNull();
    const unknown = await enter(count.id, [
      { item_id: shampoo, counted_quantity: 2, adjustment_reason_id: unknownId() },
    ]);
    expect([unknown.status, problem(unknown).code]).toStrictEqual([404, 'not_found']);
    expect(await written(s.prisma)).toStrictEqual(before);
    // The reason stored before it was disabled stays on its line, and an entry that does not send it is fine.
    const kept = await enter(count.id, [{ item_id: pomade, counted_quantity: 3 }]);
    expect(kept.status).toBe(200);
    expect(lineOf(kept.body as Count, products.POMADE).adjustment_reason).toMatchObject({
      id: stockAdjustmentReasons.LOST,
    });
    await s.prisma.stock_adjustment_reasons.update({
      where: { id: stockAdjustmentReasons.LOST },
      data: { status: 1 },
    });
    await cancelDirect(s.prisma, branches.B3, NOW);
  });

  it('Scenario: Zawgyi in a line note — 400 zawgyi_text at items[0].note and nothing is stored', async () => {
    const count = await startCount(branches.B3);
    const pomade = lineOf(count, products.POMADE).id;
    const before = await written(s.prisma);
    const res = await enter(count.id, [{ item_id: pomade, counted_quantity: 4, note: ZAWGYI }]);
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: 'zawgyi_text', errors: [{ field: 'items[0].note' }] });
    expect(await written(s.prisma)).toStrictEqual(before);
    await cancelDirect(s.prisma, branches.B3, NOW);
  });
});

describe('add-stock-counts · inventory · Entries stop once the count is no longer in progress', () => {
  it.each([
    ['POSTED', StockCountStatus.POSTED],
    ['CANCELLED', StockCountStatus.CANCELLED],
  ])(
    'Scenario: entry and add on a %s count — 409 invalid_transition with the status',
    async (_, status) => {
      const count = await startCount(branches.B3);
      await setStatus(count.id, status);
      const before = await written(s.prisma);
      const entry = await enter(count.id, [
        { item_id: lineOf(count, products.POMADE).id, counted_quantity: 3 },
      ]);
      expect([entry.status, problem(entry)]).toMatchObject([
        409,
        { code: 'invalid_transition', context: { status } },
      ]);
      const added = await add(count.id, { product_id: products.POMADE });
      expect([added.status, problem(added)]).toMatchObject([
        409,
        { code: 'invalid_transition', context: { status } },
      ]);
      expect(await written(s.prisma)).toStrictEqual(before);
      await s.prisma.stock_counts.update({
        where: { id: count.id },
        data: {
          status: StockCountStatus.CANCELLED,
          cancelled_at: NOW,
          posted_at: null,
          posted_by_user_id: null,
        },
      });
    },
  );
});

describe('add-stock-counts · inventory · Add a product found on the shelf', () => {
  it('Scenario: Pomade on a Hair care count — expected 5 stored and shown null, categories Styling + Hair care', async () => {
    const count = await startCount(branches.B3, who.hnin, {
      category_ids: [productCategories.HAIR_CARE],
    });
    expect(count.items.map((line) => line.product.id)).toStrictEqual([products.SHAMPOO]);
    s.clock?.set(at('10:08:00'));
    const levels = await s.prisma.branch_stock_levels.count();
    const res = await add(count.id, { product_id: products.POMADE, counted_quantity: 5 });
    const body = res.body as Count;
    expect(res.status).toBe(200);
    expect(body.items.map((line) => line.product.id)).toStrictEqual([
      products.POMADE,
      products.SHAMPOO,
    ]);
    expect(body.progress).toStrictEqual({ counted: 1, total: 2 });
    expect(body.category_ids).toStrictEqual([
      productCategories.STYLING,
      productCategories.HAIR_CARE,
    ]);
    expect(body.updated_at).toBe('2026-10-05T10:08:00.000+06:30');
    const line = lineOf(body, products.POMADE);
    expect([line.expected_quantity, line.difference_quantity, line.counted_quantity]).toStrictEqual(
      [null, null, 5],
    );
    expect((await stored(line.id)).expected_quantity).toBe(5);
    expect(await s.prisma.branch_stock_levels.count()).toBe(levels);
    const rows = await audits('stock_count.add_item', count.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ entity_type: 'stock_counts', branch_id: branches.B3 });
    await cancelDirect(s.prisma, branches.B3, NOW);
  });

  it('a product without a level row is added with expected 0; an INACTIVE one is accepted with its stock', async () => {
    const count = await startCount(branches.B1, who.zaw, {
      category_ids: [productCategories.HAIR_CARE],
    });
    const first = await add(count.id, { product_id: products.HAIR_COLOUR_BLACK }, who.zaw);
    expect(first.status).toBe(200);
    const line = lineOf(first.body as Count, products.HAIR_COLOUR_BLACK);
    expect(line.counted_quantity).toBeNull();
    expect((await stored(line.id)).expected_quantity).toBe(0);
    expect(await s.prisma.branch_stock_levels.count({ where: { branch_id: branches.B1 } })).toBe(1);
    await cancelDirect(s.prisma, branches.B1, NOW);

    await s.prisma.products.update({
      where: { id: products.HAIR_COLOUR_BLACK },
      data: { status: 0 },
    });
    const b3 = await startCount(branches.B3, who.hnin, {
      category_ids: [productCategories.HAIR_CARE],
    });
    const inactive = await add(b3.id, {
      product_id: products.HAIR_COLOUR_BLACK,
      counted_quantity: 3,
    });
    expect(inactive.status).toBe(200);
    expect(
      (await stored(lineOf(inactive.body as Count, products.HAIR_COLOUR_BLACK).id))
        .expected_quantity,
    ).toBe(3);
    await s.prisma.products.update({
      where: { id: products.HAIR_COLOUR_BLACK },
      data: { status: 1 },
    });
    await cancelDirect(s.prisma, branches.B3, NOW);
  });

  it('Scenario: Already on the count — 409 already_in_count, also from two connections at once', async () => {
    const count = await startCount(branches.B3, who.hnin, {
      category_ids: [productCategories.HAIR_CARE],
    });
    const before = await written(s.prisma);
    const again = await add(count.id, { product_id: products.SHAMPOO });
    expect([again.status, problem(again).code]).toStrictEqual([409, 'already_in_count']);
    expect(await written(s.prisma)).toStrictEqual(before);

    const [one, two] = await Promise.all([
      add(count.id, { product_id: products.POMADE }, who.hnin),
      add(count.id, { product_id: products.POMADE }, who.kyawZin),
    ]);
    expect([one.status, two.status].sort()).toStrictEqual([200, 409]);
    expect([one, two].map((res) => res.status === 409 && problem(res).code)).toContain(
      'already_in_count',
    );
    expect(
      await s.prisma.stock_count_items.count({
        where: { stock_count_id: count.id, product_id: products.POMADE },
      }),
    ).toBe(1);
    await cancelDirect(s.prisma, branches.B3, NOW);
  });

  it('Scenario: An archived product is 422 product_archived; an unknown product is 404; counted_quantity is bounded', async () => {
    const count = await startCount(branches.B3, who.hnin, {
      category_ids: [productCategories.HAIR_CARE],
    });
    await s.prisma.products.update({ where: { id: products.POMADE }, data: { archived_at: NOW } });
    const before = await written(s.prisma);
    const archived = await add(count.id, { product_id: products.POMADE });
    expect([archived.status, problem(archived).code]).toStrictEqual([422, 'product_archived']);
    await s.prisma.products.update({ where: { id: products.POMADE }, data: { archived_at: null } });
    const unknown = await add(count.id, { product_id: unknownId() });
    expect([unknown.status, problem(unknown).code]).toStrictEqual([404, 'not_found']);
    const big = await add(count.id, { product_id: products.POMADE, counted_quantity: 100_001 });
    expect(big.body).toMatchObject({ code: 'validation', errors: [{ field: 'counted_quantity' }] });
    expect(await written(s.prisma)).toStrictEqual(before);
    await cancelDirect(s.prisma, branches.B3, NOW);
  });
});
