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

// add-stock-counts task 2.3 — start a count (P6.CNT.02 · P6-RULE-10 · P6-RULE-16 · owner D8 · CN8 ★ · design D4 ·
// D5): the whole branch, chosen categories, the INACTIVE rule, notes at the limit, Zawgyi, the first count of B2,
// one count in progress per branch (by pre-check and by two connections) and a new start after a cancel. Monday
// 05/Oct/2026 10:00 AM MMT; the opening stock B3 5 / 3 / 3, B1 Pomade 2, B2 nothing.
let s: SeededApp;
let c: CountClient;
let who: Callers;
const { productCategories } = FIXTURE_IDS;

beforeAll(async () => {
  s = await seededApp(NOW);
  await clearShifts(s.prisma, '2026-10-05', NOW);
  await scenarioOpeningStock(s.prisma);
  c = countClient(s);
  who = await signInPeople(s);
}, 60_000);
afterAll(() => s.close());

interface Started {
  id: string;
  status: number;
  category_ids: string[];
  progress: { counted: number; total: number };
  started_by: { display_name: string };
  items: {
    product: { id: string };
    expected_quantity: number | null;
    counted_quantity: number | null;
    difference_quantity: number | null;
  }[];
}

const start = (
  branch: string,
  caller: Callers[keyof Callers],
  over: Record<string, unknown> = {},
) => c.post('/stock-counts', { branch_id: branch, ...over }, caller);
const productsOf = (body: unknown) => (body as Started).items.map((line) => line.product.id);
const stored = async (id: string) =>
  (await s.prisma.stock_count_items.findMany({ where: { stock_count_id: id } })).map((row) => [
    row.product_id,
    row.expected_quantity,
    row.counted_quantity,
  ]);
const levels = () => s.prisma.branch_stock_levels.count();
const movements = () => s.prisma.stock_movements.count();
const setStatus = (product: string, status: number) =>
  s.prisma.products.update({ where: { id: product }, data: { status } });

describe('add-stock-counts · inventory · Start a count of the whole branch', () => {
  it('Scenario: Ma Hnin counts Point 3.0 — three lines, blind, expected 5 / 3 / 3 stored', async () => {
    const levelsBefore = await levels();
    const movementsBefore = await movements();
    const res = await start(branches.B3, who.hnin);
    const body = res.body as Started;
    expect(res.status).toBe(201);
    expect(body).toMatchObject({
      status: 1,
      progress: { counted: 0, total: 3 },
      started_by: { display_name: 'Ma Hnin' },
      category_ids: [
        productCategories.STYLING,
        productCategories.HAIR_COLOUR,
        productCategories.HAIR_CARE,
      ],
    });
    expect(productsOf(body)).toStrictEqual([
      products.POMADE,
      products.HAIR_COLOUR_BLACK,
      products.SHAMPOO,
    ]);
    for (const line of body.items) {
      expect([
        line.expected_quantity,
        line.counted_quantity,
        line.difference_quantity,
      ]).toStrictEqual([null, null, null]);
    }
    expect(await stored(body.id)).toStrictEqual([
      [products.POMADE, 5, null],
      [products.HAIR_COLOUR_BLACK, 3, null],
      [products.SHAMPOO, 3, null],
    ]);
    expect([await levels(), await movements()]).toStrictEqual([levelsBefore, movementsBefore]);
    await cancelDirect(s.prisma, branches.B3, NOW);
  });

  it('Scenario: An active product the branch never stocked is counted from 0 (B1 keeps its one level row)', async () => {
    const levelsBefore = await levels();
    const res = await start(branches.B1, who.zaw);
    expect(res.status).toBe(201);
    expect(await stored((res.body as Started).id)).toStrictEqual([
      [products.POMADE, 2, null],
      [products.HAIR_COLOUR_BLACK, 0, null],
      [products.SHAMPOO, 0, null],
    ]);
    expect(await levels()).toBe(levelsBefore);
    expect(await s.prisma.branch_stock_levels.count({ where: { branch_id: branches.B1 } })).toBe(1);
    await cancelDirect(s.prisma, branches.B1, NOW);
  });

  it('Scenario: An inactive product with stock is counted, one without stock is not', async () => {
    await setStatus(products.HAIR_COLOUR_BLACK, 0);
    const b3 = await start(branches.B3, who.hnin);
    expect(productsOf(b3.body)).toStrictEqual([
      products.POMADE,
      products.HAIR_COLOUR_BLACK,
      products.SHAMPOO,
    ]);
    expect((b3.body as Started).items[1]?.expected_quantity).toBeNull();
    expect((await stored((b3.body as Started).id))[1]).toStrictEqual([
      products.HAIR_COLOUR_BLACK,
      3,
      null,
    ]);
    const b1 = await start(branches.B1, who.zaw);
    expect(productsOf(b1.body)).toStrictEqual([products.POMADE, products.SHAMPOO]);
    await cancelDirect(s.prisma, branches.B3, NOW);
    await cancelDirect(s.prisma, branches.B1, NOW);
    await setStatus(products.HAIR_COLOUR_BLACK, 1);
  });

  it('an archived product is never on a count', async () => {
    await s.prisma.products.update({ where: { id: products.POMADE }, data: { archived_at: NOW } });
    const res = await start(branches.B3, who.hnin);
    expect(productsOf(res.body)).toStrictEqual([products.HAIR_COLOUR_BLACK, products.SHAMPOO]);
    await cancelDirect(s.prisma, branches.B3, NOW);
    await s.prisma.products.update({ where: { id: products.POMADE }, data: { archived_at: null } });
  });

  it('Scenario: Notes at the limit — 2,000 is stored, 2,001 is 400 validation with the bound', async () => {
    const before = await written(s.prisma);
    const over = await start(branches.B3, who.hnin, { notes: 'a'.repeat(2_001) });
    expect([over.status, over.body]).toMatchObject([
      400,
      {
        code: 'validation',
        errors: [{ field: 'notes', code: 'too_big', params: { maximum: 2_000 } }],
      },
    ]);
    expect(await written(s.prisma)).toStrictEqual(before);
    const ok = await start(branches.B3, who.hnin, { notes: ` ${'a'.repeat(2_000)} ` });
    expect(ok.status).toBe(201);
    expect(
      (await s.prisma.stock_counts.findUniqueOrThrow({ where: { id: (ok.body as Started).id } }))
        .notes,
    ).toBe('a'.repeat(2_000));
    await cancelDirect(s.prisma, branches.B3, NOW);
  });

  it('blank notes are stored as null', async () => {
    const res = await start(branches.B3, who.hnin, { notes: '   ' });
    expect(
      (await s.prisma.stock_counts.findUniqueOrThrow({ where: { id: (res.body as Started).id } }))
        .notes,
    ).toBeNull();
    await cancelDirect(s.prisma, branches.B3, NOW);
  });

  it('Zawgyi notes → 400 zawgyi_text and nothing is written', async () => {
    const before = await written(s.prisma);
    const res = await start(branches.B3, who.hnin, { notes: 'ေဘာင္ခ်ာ ၁' });
    expect([res.status, res.body]).toMatchObject([
      400,
      { code: 'zawgyi_text', errors: [{ field: 'notes', code: 'zawgyi_text' }] },
    ]);
    expect(await written(s.prisma)).toStrictEqual(before);
  });

  it('an unknown branch is 404 for the Admin', async () => {
    const res = await start('0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e70', who.kyawZin);
    expect(res.status).toBe(404);
  });
});

describe('add-stock-counts · inventory · Start a count of chosen categories', () => {
  it('Scenario: Hair care only — one line, Shampoo, with its category', async () => {
    const res = await start(branches.B3, who.hnin, { category_ids: [productCategories.HAIR_CARE] });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      progress: { counted: 0, total: 1 },
      category_ids: [productCategories.HAIR_CARE],
    });
    expect(productsOf(res.body)).toStrictEqual([products.SHAMPOO]);
    const audit = await s.prisma.audit_events.findFirstOrThrow({
      where: { entity_id: (res.body as Started).id, action: 'stock_count.start' },
    });
    expect([audit.branch_id, audit.entity_type]).toStrictEqual([branches.B3, 'stock_counts']);
    expect(audit.after_data).toMatchObject({
      branch_id: branches.B3,
      category_ids: [productCategories.HAIR_CARE],
      line_count: 1,
    });
    await cancelDirect(s.prisma, branches.B3, NOW);
  });

  it('a repeated category id counts once; an empty list is the whole branch', async () => {
    const twice = await start(branches.B3, who.hnin, {
      category_ids: [productCategories.HAIR_CARE, productCategories.HAIR_CARE],
    });
    expect(productsOf(twice.body)).toStrictEqual([products.SHAMPOO]);
    await cancelDirect(s.prisma, branches.B3, NOW);
    const none = await start(branches.B3, who.hnin, { category_ids: [] });
    expect((none.body as Started).progress.total).toBe(3);
    await cancelDirect(s.prisma, branches.B3, NOW);
  });

  it('Scenario: Nothing to count — 422 nothing_to_count and no count at B1', async () => {
    await setStatus(products.HAIR_COLOUR_BLACK, 0);
    const before = await written(s.prisma);
    const res = await start(branches.B1, who.zaw, {
      category_ids: [productCategories.HAIR_COLOUR],
    });
    expect([res.status, (res.body as { code: string }).code]).toStrictEqual([
      422,
      'nothing_to_count',
    ]);
    expect(
      await s.prisma.stock_counts.count({ where: { branch_id: branches.B1, status: 1 } }),
    ).toBe(0);
    expect(await written(s.prisma)).toStrictEqual(before);
    await setStatus(products.HAIR_COLOUR_BLACK, 1);
  });

  it('Scenario: An unknown category — 404 not_found and no count is started', async () => {
    const before = await written(s.prisma);
    const res = await start(branches.B3, who.hnin, {
      category_ids: [productCategories.HAIR_CARE, '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e70'],
    });
    expect([res.status, (res.body as { code: string }).code]).toStrictEqual([404, 'not_found']);
    expect(await written(s.prisma)).toStrictEqual(before);
  });
});

describe('add-stock-counts · inventory · The first count of a branch is its opening balance', () => {
  it('Scenario: Point 2.0 — U Kyaw Zin starts a count whose three lines expect 0, with no level row and no movement', async () => {
    const levelsBefore = await levels();
    const movementsBefore = await movements();
    const res = await start(branches.B2, who.kyawZin);
    expect(res.status).toBe(201);
    expect(await stored((res.body as Started).id)).toStrictEqual([
      [products.POMADE, 0, null],
      [products.HAIR_COLOUR_BLACK, 0, null],
      [products.SHAMPOO, 0, null],
    ]);
    expect([await levels(), await movements()]).toStrictEqual([levelsBefore, movementsBefore]);
    await cancelDirect(s.prisma, branches.B2, NOW);
  });
});

describe('add-stock-counts · inventory · One count in progress per branch', () => {
  it('Scenario: A second count at Point 3.0 — 409 count_in_progress with the first count’s id, nothing written', async () => {
    const first = await start(branches.B3, who.hnin);
    const before = await written(s.prisma);
    const second = await start(branches.B3, who.kyawZin);
    expect([second.status, second.body]).toMatchObject([
      409,
      { code: 'count_in_progress', context: { count_id: (first.body as Started).id } },
    ]);
    expect(await written(s.prisma)).toStrictEqual(before);
  });

  it('Scenario: After a cancel — the same branch starts again with 201', async () => {
    await cancelDirect(s.prisma, branches.B3, NOW);
    expect((await start(branches.B3, who.hnin)).status).toBe(201);
    await cancelDirect(s.prisma, branches.B3, NOW);
  });

  it('Scenario: Two phones start at once — one 201, one 409 naming the winner, one IN_PROGRESS count', async () => {
    const answers = await Promise.all([
      start(branches.B3, who.hnin),
      start(branches.B3, who.kyawZin),
    ]);
    const statuses = answers.map((res) => res.status).sort();
    expect(statuses).toStrictEqual([201, 409]);
    const winner = answers.find((res) => res.status === 201);
    const loser = answers.find((res) => res.status === 409);
    expect(loser?.body).toMatchObject({
      code: 'count_in_progress',
      context: { count_id: (winner?.body as Started).id },
    });
    expect(
      await s.prisma.stock_counts.count({ where: { branch_id: branches.B3, status: 1 } }),
    ).toBe(1);
    // Only the winner's lines were written.
    expect(
      await s.prisma.stock_count_items.count({
        where: { stock_count_id: (winner?.body as Started).id },
      }),
    ).toBe(3);
    expect(
      await s.prisma.stock_count_items.count({
        where: { stock_counts: { branch_id: branches.B3, status: 1 } },
      }),
    ).toBe(3);
    await cancelDirect(s.prisma, branches.B3, NOW);
  });
});
