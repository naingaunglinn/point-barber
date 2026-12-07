import { randomUUID } from 'node:crypto';

import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/common/database/prisma.service.js';
import { ProductPicker } from '../src/modules/inventory/stock/product-picker.js';
import { clearShifts, scenarioOpeningStock } from './builders/stock.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';
import { statementsOf } from './helpers/statements.js';

// add-stock-levels-usage task 4.5 — spec "The product picker answers each form with the right products and
// their stock" and "The usage list puts the barber's recent products and shop-use first; an exact SKU comes
// first" (P6.PRD.02 · P6-RULE-06 / 11 · PC3 ★ of #55 · design D8). Monday 05/Oct/2026 10:00 AM MMT; opening stock
// B3 Pomade 5, Hair colour black 3, Shampoo 3; B1 Pomade 2. Categories in order: Styling (Pomade), Hair colour,
// Hair care (Shampoo); Pomade is sold, the other two are shop use.
const { branches, products, users, productCategories } = FIXTURE_IDS;
const NOW = new Date('2026-10-05T10:00:00+06:30');

let s: SeededApp;
let prisma: PrismaService;
let aung: { cookie: string };
let hnin: { cookie: string };
let kyawZin: { cookie: string };

beforeAll(async () => {
  s = await seededApp(NOW);
  prisma = s.prisma;
  await clearShifts(prisma, '2026-10-05', NOW);
  await scenarioOpeningStock(prisma);
  [aung, hnin, kyawZin] = await Promise.all([s.signIn('E004'), s.signIn('E002'), s.signIn('E001')]);
}, 60_000);
afterAll(() => s.close());

const pick = (caller: { cookie: string }, query: string) =>
  s.http.get(`/api/v1/products/picker?${query}`).set('Cookie', caller.cookie);
const names = (body: { items: { name_en: string }[] }) => body.items.map((item) => item.name_en);
const setProduct = (id: string, data: { status?: number; archived_at?: Date | null }) =>
  prisma.products.update({ where: { id }, data });
const setCategory = (id: string, data: { status?: number; archived_at?: Date | null }) =>
  prisma.product_categories.update({ where: { id }, data });

describe('add-stock-levels-usage · inventory · The product picker answers each form with the right products', () => {
  it('Scenario: The POS asks for products to sell — Pomade only, with its stock and state', async () => {
    const res = await pick(aung, `branch_id=${branches.B3}&purpose=sale`);
    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(1);
    expect(res.body.items[0]).toMatchObject({
      id: products.POMADE,
      sku: 'PMD-001',
      is_sellable: true,
      sell_price_amount: 12_000,
      status: 1,
      quantity_on_hand: 5,
      state: 'ok',
      recent: false,
    });
  });

  it('Scenario: Only the sale picker carries the sell price (add-product-lines D14 — "12,000 Ks · 5 in stock")', async () => {
    for (const purpose of ['usage', 'purchase', 'transfer', 'adjust', 'count']) {
      const res = await pick(hnin, `branch_id=${branches.B3}&purpose=${purpose}`);
      expect(res.status, purpose).toBe(200);
      for (const item of res.body.items)
        expect(item, purpose).not.toHaveProperty('sell_price_amount');
    }
    const sale = await pick(aung, `branch_id=${branches.B3}&purpose=sale`);
    expect(
      sale.body.items.map((i: { sell_price_amount: number }) => i.sell_price_amount),
    ).toStrictEqual([12_000]);
  });

  it('Scenario: A branch with no row answers 0 and the state against the product default', async () => {
    const res = await pick(kyawZin, `branch_id=${branches.B2}&purpose=purchase`);
    expect(names(res.body)).toStrictEqual(['Pomade', 'Hair colour black', 'Shampoo']);
    expect(
      res.body.items.map((i: { quantity_on_hand: number }) => i.quantity_on_hand),
    ).toStrictEqual([0, 0, 0]);
    expect(res.body.items.every((i: { state: string }) => i.state === 'low')).toBe(true);
  });

  it('Scenario: An inactive product with stock — listed for adjust, not for usage; with no stock, neither', async () => {
    await setProduct(products.HAIR_COLOUR_BLACK, { status: 0 });
    const adjust = await pick(hnin, `branch_id=${branches.B3}&purpose=adjust`);
    expect(names(adjust.body)).toContain('Hair colour black');
    expect(
      adjust.body.items.find((i: { name_en: string }) => i.name_en === 'Hair colour black').status,
    ).toBe(0);
    for (const purpose of ['transfer', 'count']) {
      expect(
        names((await pick(hnin, `branch_id=${branches.B3}&purpose=${purpose}`)).body),
      ).toContain('Hair colour black');
    }
    for (const purpose of ['usage', 'sale', 'purchase']) {
      expect(
        names((await pick(hnin, `branch_id=${branches.B3}&purpose=${purpose}`)).body),
      ).not.toContain('Hair colour black');
    }
    expect(
      names((await pick(kyawZin, `branch_id=${branches.B2}&purpose=adjust`)).body),
    ).not.toContain('Hair colour black');
    await setProduct(products.HAIR_COLOUR_BLACK, { status: 1 });
  });

  it('Scenario: An archived product is never listed', async () => {
    await setProduct(products.SHAMPOO, { archived_at: NOW });
    expect(names((await pick(hnin, `branch_id=${branches.B3}&purpose=adjust`)).body)).not.toContain(
      'Shampoo',
    );
    await setProduct(products.SHAMPOO, { archived_at: null });
  });

  it('Scenario: A branch outside the read scope — 200 with items []', async () => {
    const res = await pick(aung, `branch_id=${branches.B1}&purpose=usage`);
    expect(res.status).toBe(200);
    expect(res.body).toStrictEqual({ items: [] });
  });

  it('Scenario: A product of an inactive or an archived category is left out', async () => {
    await setCategory(productCategories.HAIR_CARE, { status: 0 });
    expect(names((await pick(aung, `branch_id=${branches.B3}&purpose=usage`)).body)).not.toContain(
      'Shampoo',
    );
    await setCategory(productCategories.HAIR_CARE, { status: 1, archived_at: NOW });
    expect(names((await pick(aung, `branch_id=${branches.B3}&purpose=adjust`)).body)).not.toContain(
      'Shampoo',
    );
    await setCategory(productCategories.HAIR_CARE, { archived_at: null });
  });

  it('Scenario: The category filter and the search text narrow the list', async () => {
    const byCategory = await pick(
      aung,
      `branch_id=${branches.B3}&purpose=usage&category_id=${productCategories.HAIR_COLOUR}`,
    );
    expect(names(byCategory.body)).toStrictEqual(['Hair colour black']);
    expect(
      names((await pick(aung, `branch_id=${branches.B3}&purpose=usage&q=shamp`)).body),
    ).toStrictEqual(['Shampoo']);
    expect(
      (await pick(aung, `branch_id=${branches.B3}&purpose=usage&q=%25`)).body.items,
    ).toStrictEqual([]);
  });

  it('Scenario: branch_id or purpose missing, a bad purpose, limit 0 and 201 — 400 validation', async () => {
    for (const query of [
      'purpose=usage',
      `branch_id=${branches.B3}`,
      `branch_id=${branches.B3}&purpose=other`,
      `branch_id=${branches.B3}&purpose=usage&limit=201`,
      `branch_id=${branches.B3}&purpose=usage&limit=0`,
    ]) {
      const res = await pick(aung, query);
      expect(res.status, query).toBe(400);
      expect(res.body.code).toBe('validation');
    }
    const one = await pick(aung, `branch_id=${branches.B3}&purpose=usage&limit=1`);
    expect(one.body.items).toHaveLength(1);
  });
});

describe('add-stock-levels-usage · inventory · The usage list puts the barber’s recent products and shop-use first', () => {
  it('Scenario: Shop use first — Hair colour black, Shampoo, Pomade, none recent', async () => {
    const res = await pick(aung, `branch_id=${branches.B3}&purpose=usage`);
    expect(names(res.body)).toStrictEqual(['Hair colour black', 'Shampoo', 'Pomade']);
    expect(res.body.items.map((i: { recent: boolean }) => i.recent)).toStrictEqual([
      false,
      false,
      false,
    ]);
  });

  it('Scenario: Recent on top — after "Used up" of Pomade at 9:30 AM: Pomade (recent), then the shop-use products', async () => {
    await prisma.stock_movements.create({
      data: {
        id: randomUUID(),
        branch_id: branches.B3,
        product_id: products.POMADE,
        movement_type: 6,
        quantity_delta: -1,
        occurred_at: new Date('2026-10-05T09:30:00+06:30'),
        business_date: new Date('2026-10-05T00:00:00Z'),
        recorded_by_user_id: users.E004,
      },
    });
    const res = await pick(aung, `branch_id=${branches.B3}&purpose=usage`);
    expect(names(res.body)).toStrictEqual(['Pomade', 'Hair colour black', 'Shampoo']);
    expect(res.body.items.map((i: { recent: boolean }) => i.recent)).toStrictEqual([
      true,
      false,
      false,
    ]);
    // Another barber's usage, another branch's and another purpose do not count.
    const manager = await pick(hnin, `branch_id=${branches.B3}&purpose=usage`);
    expect(names(manager.body)).toStrictEqual(['Hair colour black', 'Shampoo', 'Pomade']);
    const sale = await pick(aung, `branch_id=${branches.B3}&purpose=adjust`);
    expect(sale.body.items.every((i: { recent: boolean }) => !i.recent)).toBe(true);
  });

  it('Scenario: A scanned SKU — PMD-001 is first, for every purpose, ahead of a longer SKU that sorts earlier', async () => {
    await prisma.products.create({
      data: {
        id: randomUUID(),
        company_id: (await prisma.companies.findFirstOrThrow({ select: { id: true } })).id,
        category_id: productCategories.STYLING,
        name_mm: 'ဂျယ်လ်',
        name_en: 'Gel',
        sku: 'PMD-0011',
        is_sellable: true,
        sell_price_amount: 9_000n,
      },
    });
    for (const purpose of ['usage', 'sale', 'transfer']) {
      const res = await pick(aung, `branch_id=${branches.B3}&purpose=${purpose}&q=pmd-001`);
      expect(names(res.body), purpose).toStrictEqual(['Pomade', 'Gel']);
    }
    const plain = await pick(aung, `branch_id=${branches.B3}&purpose=sale`);
    expect(names(plain.body)).toStrictEqual(['Gel', 'Pomade']);
  });

  it('Scenario: The picker is one query', async () => {
    const picker = s.app.get(ProductPicker);
    const sent = await statementsOf(() =>
      picker.list({ branch_id: branches.B3, purpose: 'usage', limit: 100 }, 'all', users.E004),
    );
    expect(sent.filter((sql) => /^\s*(WITH|SELECT)/i.test(sql))).toHaveLength(1);
    expect(sent).toHaveLength(1);
  });
});
