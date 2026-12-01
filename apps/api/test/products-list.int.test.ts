import { randomUUID } from 'node:crypto';

import { productListSchema } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { sentTransfer, stockLevel } from './builders/inventory.js';
import { PC, PRODUCT, resetProducts } from './helpers/product-catalogue.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-product-catalogue tasks 4.5 and 4.7 (the list part) — inventory "The products list filters, sorts and
// pages the company's products" and "A list row carries its stock at the branch asked for" (P6.PRD.01 ·
// PC7 ★ · P6-RULE-04 · PC5 ★ · design D5). The fixture products of module 190 and builder stock rows;
// Monday 05/Oct/2026, 10:00 AM MMT.
const { B1, B2, B3 } = FIXTURE_IDS.branches;
type Caller = { readonly cookie: string };
let t: SeededApp;
let kyawZin: Caller;
let hnin: Caller;
let aung: Caller;

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T10:00:00+06:30') });
  [kyawZin, hnin, aung] = await Promise.all([t.signIn('E001'), t.signIn('E002'), t.signIn('E004')]);
});
beforeEach(async () => {
  await resetProducts(t.prisma);
});
afterAll(async () => {
  await t.close();
});

const list = (query = '', caller: Caller = kyawZin) =>
  t.http.get(`/api/v1/products${query}`).set('Cookie', caller.cookie);
const names = (body: { items: { name_en: string }[] }) => body.items.map((item) => item.name_en);

describe('add-product-catalogue · inventory · The products list', () => {
  it('Scenario: the default list — Pomade, Hair colour black, Shampoo in category order, total 3, no stock', async () => {
    const res = await list();
    expect(res.status).toBe(200);
    const page = productListSchema.parse(res.body);
    expect(names(res.body)).toStrictEqual(['Pomade', 'Hair colour black', 'Shampoo']);
    expect(page.total).toBe(3);
    expect(page.next_cursor).toBeNull();
    expect(page.items.map((item) => item.stock)).toStrictEqual([null, null, null]);
    expect(page.items[0]).toMatchObject({
      sku: 'PMD-001',
      is_sellable: true,
      sell_price_amount: 12000,
      default_low_stock_threshold: 3,
      status: 1,
      archived_at: null,
    });
  });

  it('Scenario: search by SKU in any case; on name_en; on name_mm; a % in the text is not a wildcard', async () => {
    expect(names((await list('?q=hc-blk')).body)).toStrictEqual(['Hair colour black']);
    expect(names((await list('?q=HAIR%20COLOUR')).body)).toStrictEqual(['Hair colour black']);
    expect(names((await list(`?q=${encodeURIComponent('ပိုမိတ်')}`)).body)).toStrictEqual([
      'Pomade',
    ]);
    const percent = await list('?q=%25');
    expect(percent.status).toBe(200);
    expect(percent.body.items).toStrictEqual([]);
    expect((await list('?q=%20%20')).body.total).toBe(3);
  });

  it('Scenario: shop-use products only (sellable=false); sold ones (sellable=true); one category', async () => {
    expect(names((await list('?sellable=false')).body)).toStrictEqual([
      'Hair colour black',
      'Shampoo',
    ]);
    expect(names((await list('?sellable=true')).body)).toStrictEqual(['Pomade']);
    expect(names((await list(`?category_id=${PC.HAIR_CARE}`)).body)).toStrictEqual(['Shampoo']);
  });

  it('status=0 lists the switched-off product; include_archived adds the archived one', async () => {
    await t.prisma.products.update({ where: { id: PRODUCT.SHAMPOO }, data: { status: 0 } });
    expect(names((await list()).body)).toStrictEqual(['Pomade', 'Hair colour black']);
    expect(names((await list('?status=0')).body)).toStrictEqual(['Shampoo']);
    expect(names((await list('?status=0&status=1')).body)).toHaveLength(3);
    await t.prisma.products.update({
      where: { id: PRODUCT.HAIR_COLOUR_BLACK },
      data: { archived_at: new Date('2026-10-01T00:00:00Z') },
    });
    expect(names((await list()).body)).toStrictEqual(['Pomade']);
    const withArchived = await list('?include_archived=true');
    expect(names(withArchived.body)).toStrictEqual(['Pomade', 'Hair colour black']);
    expect(withArchived.body.items[1]).toMatchObject({ archived_at: expect.any(String) });
  });

  it('Scenario: each sort — name in Myanmar order, -updated_at newest first, category by category position', async () => {
    await t.prisma.products.update({
      where: { id: PRODUCT.HAIR_COLOUR_BLACK },
      data: { updated_at: new Date('2026-10-05T09:10:00+06:30') },
    });
    await t.prisma.products.update({
      where: { id: PRODUCT.SHAMPOO },
      data: { updated_at: new Date('2026-10-05T09:20:00+06:30') },
    });
    expect(names((await list('?sort=name')).body)).toStrictEqual([
      'Shampoo',
      'Hair colour black',
      'Pomade',
    ]);
    expect(names((await list('?sort=-updated_at')).body)).toStrictEqual([
      'Shampoo',
      'Hair colour black',
      'Pomade',
    ]);
    expect(names((await list('?sort=category')).body)).toStrictEqual([
      'Pomade',
      'Hair colour black',
      'Shampoo',
    ]);
    expect((await list('?sort=price')).status).toBe(400);
  });

  it('Scenario: limit 1 and 100 answer 200; 101 and 0 answer 400 validation on limit', async () => {
    expect((await list('?limit=1')).status).toBe(200);
    expect((await list('?limit=100')).status).toBe(200);
    for (const limit of [101, 0]) {
      const res = await list(`?limit=${limit}`);
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ code: 'validation', errors: [{ field: 'limit' }] });
    }
  });

  it('Scenario: paging — limit=2 gives Pomade and Hair colour black, then Shampoo with next_cursor null', async () => {
    const first = await list('?limit=2');
    expect(names(first.body)).toStrictEqual(['Pomade', 'Hair colour black']);
    expect(first.body.next_cursor).toEqual(expect.any(String));
    expect(first.body.total).toBe(3);
    const second = await list(`?limit=2&cursor=${first.body.next_cursor}`);
    expect(names(second.body)).toStrictEqual(['Shampoo']);
    expect(second.body.next_cursor).toBeNull();
  });

  it('paging one by one follows every sort without a repeat or a skip; a bad cursor is 400', async () => {
    await t.prisma.products.update({
      where: { id: PRODUCT.SHAMPOO },
      data: { updated_at: new Date('2026-10-05T09:20:00+06:30') },
    });
    for (const sort of ['category', 'name', '-updated_at']) {
      const all = names((await list(`?sort=${sort}&limit=100`)).body);
      const walked: string[] = [];
      let cursor: string | null = null;
      do {
        const res: { body: { items: { name_en: string }[]; next_cursor: string | null } } =
          await list(`?sort=${sort}&limit=1${cursor === null ? '' : `&cursor=${cursor}`}`);
        walked.push(...names(res.body));
        cursor = res.body.next_cursor;
      } while (cursor !== null);
      expect(walked, sort).toStrictEqual(all);
    }
    const bad = await list('?cursor=not-a-cursor');
    expect(bad.status).toBe(400);
    expect(bad.body).toMatchObject({ errors: [{ field: 'cursor' }] });
  });
});

describe('add-product-catalogue · inventory · A list row carries its stock', () => {
  const stockOf = (body: { items: { name_en: string; stock: unknown }[] }, name: string) =>
    body.items.find((item) => item.name_en === name)?.stock;

  it('Scenario: Pomade at B3 at its threshold is low (3 ≤ 3); a branch without a row is 0 and low', async () => {
    await stockLevel(t.prisma, { branch: B3, product: PRODUCT.POMADE, quantity: 3 });
    const res = await list(`?branch_id=${B3}`, hnin);
    expect(res.status).toBe(200);
    productListSchema.parse(res.body);
    expect(stockOf(res.body, 'Pomade')).toStrictEqual({
      branch_id: B3,
      quantity_on_hand: 3,
      low_stock_threshold: null,
      effective_threshold: 3,
      state: 'low',
      incoming_quantity: 0,
      outgoing_in_transit_quantity: 0,
    });
    expect(stockOf(res.body, 'Shampoo')).toMatchObject({
      quantity_on_hand: 0,
      effective_threshold: 2,
      state: 'low',
    });
  });

  it('a quantity above the threshold is ok; a branch override replaces the product default', async () => {
    await stockLevel(t.prisma, { branch: B3, product: PRODUCT.POMADE, quantity: 4 });
    await stockLevel(t.prisma, {
      branch: B3,
      product: PRODUCT.HAIR_COLOUR_BLACK,
      quantity: 4,
      threshold: 5,
    });
    const res = await list(`?branch_id=${B3}`, hnin);
    expect(stockOf(res.body, 'Pomade')).toMatchObject({ state: 'ok', effective_threshold: 3 });
    expect(stockOf(res.body, 'Hair colour black')).toMatchObject({
      low_stock_threshold: 5,
      effective_threshold: 5,
      state: 'low',
    });
  });

  it('Scenario: negative stock — B1 holds -1 Pomade and U Kyaw Zin sees negative', async () => {
    await stockLevel(t.prisma, { branch: B1, product: PRODUCT.POMADE, quantity: -1 });
    const res = await list(`?branch_id=${B1}`);
    expect(stockOf(res.body, 'Pomade')).toMatchObject({ quantity_on_hand: -1, state: 'negative' });
  });

  it('the SENT transfer B1 → B3 of 2 Pomade is outgoing at B1 and incoming at B3', async () => {
    await sentTransfer(t.prisma, {
      from: B1,
      to: B3,
      items: [{ product: PRODUCT.POMADE, quantity: 2 }],
    });
    expect(stockOf((await list(`?branch_id=${B1}`)).body, 'Pomade')).toMatchObject({
      incoming_quantity: 0,
      outgoing_in_transit_quantity: 2,
    });
    expect(stockOf((await list(`?branch_id=${B3}`)).body, 'Pomade')).toMatchObject({
      incoming_quantity: 2,
      outgoing_in_transit_quantity: 0,
    });
    expect(stockOf((await list(`?branch_id=${B2}`)).body, 'Pomade')).toMatchObject({
      incoming_quantity: 0,
      outgoing_in_transit_quantity: 0,
    });
  });

  it('Scenario: a branch outside the scope — Ma Hnin asks for B1: 200 and every stock null; no branch_id: null; an unknown branch: null', async () => {
    await stockLevel(t.prisma, { branch: B1, product: PRODUCT.POMADE, quantity: 7 });
    const outside = await list(`?branch_id=${B1}`, hnin);
    expect(outside.status).toBe(200);
    expect(outside.body.items.map((item: { stock: unknown }) => item.stock)).toStrictEqual([
      null,
      null,
      null,
    ]);
    expect(
      (await list('', hnin)).body.items.map((item: { stock: unknown }) => item.stock),
    ).toStrictEqual([null, null, null]);
    const unknown = await list(`?branch_id=${randomUUID()}`);
    expect(unknown.status).toBe(200);
    expect(unknown.body.items.map((item: { stock: unknown }) => item.stock)).toStrictEqual([
      null,
      null,
      null,
    ]);
  });

  it('a barber has no product list — 403 forbidden with product.view', async () => {
    const res = await list('', aung);
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ code: 'forbidden', context: { required: 'product.view' } });
  });
});
