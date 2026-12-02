import { toMmtIsoMillis } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/common/database/prisma.service.js';
import { sentTransfer } from './builders/inventory.js';
import { clearShifts, scenarioOpeningStock } from './builders/stock.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-stock-levels-usage task 4.1 — spec "The levels list of one branch shows every active product" and "The
// levels list filters, sorts and pages" (P6.STK.01 · SL3 ★ · P6-RULE-13 · API-DATA-05 · AD-L10N-08 · design D7).
// Monday 05/Oct/2026 10:00 AM MMT; opening stock B3 Pomade 5 (default threshold 3), Hair colour black 3 and
// Shampoo 3 (default 2); B1 Pomade 2. Myanmar order of the names: Shampoo (ခ) · Hair colour black (ဆ) · Pomade (ပ).
const { branches, products } = FIXTURE_IDS;
const NOW = new Date('2026-10-05T10:00:00+06:30');
const OPENING = toMmtIsoMillis(new Date('2026-10-01T09:00:00+06:30'));

let s: SeededApp;
let prisma: PrismaService;
let kyawZin: { cookie: string };
let hnin: { cookie: string };
let aung: { cookie: string };

beforeAll(async () => {
  s = await seededApp(NOW);
  prisma = s.prisma;
  await clearShifts(prisma, '2026-10-05', NOW);
  await scenarioOpeningStock(prisma);
  [kyawZin, hnin, aung] = await Promise.all([s.signIn('E001'), s.signIn('E002'), s.signIn('E004')]);
}, 60_000);
afterAll(() => s.close());

const get = (caller: { cookie: string }, query: string) =>
  s.http.get(`/api/v1/stock-levels${query}`).set('Cookie', caller.cookie);
const names = (body: { items: { product: { name_en: string } }[] }) =>
  body.items.map((item) => item.product.name_en);
const setQuantity = (branch: string, product: string, quantity: number) =>
  prisma.branch_stock_levels.updateMany({
    where: { branch_id: branch, product_id: product },
    data: { quantity_on_hand: quantity },
  });

describe('add-stock-levels-usage · inventory · The levels list of one branch shows every active product', () => {
  it('Scenario: B2 has no row yet — three synthetic rows at 0, updated_at null, all low', async () => {
    const res = await get(kyawZin, `?branch_id=${branches.B2}`);
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(3);
    expect(res.body.next_cursor).toBeNull();
    for (const item of res.body.items) {
      expect(item).toMatchObject({
        branch_id: branches.B2,
        quantity_on_hand: 0,
        low_stock_threshold: null,
        incoming_quantity: 0,
        low_stock_notified_at: null,
        updated_at: null,
        state: 'low',
      });
    }
    expect(names(res.body)).toStrictEqual(['Shampoo', 'Hair colour black', 'Pomade']);
    const pomade = res.body.items.find(
      (item: { product: { id: string } }) => item.product.id === products.POMADE,
    );
    expect(pomade).toMatchObject({
      effective_threshold: 3,
      product: { sku: 'PMD-001', is_sellable: true },
    });
    expect(await prisma.branch_stock_levels.count({ where: { branch_id: branches.B2 } })).toBe(0);
  });

  it('Scenario: Hide zero — include_zero=false at B2 lists nothing', async () => {
    const res = await get(kyawZin, `?branch_id=${branches.B2}&include_zero=false`);
    expect(res.status).toBe(200);
    expect(res.body).toStrictEqual({ items: [], next_cursor: null, total: 0 });
  });

  it('Scenario: A barber reads his branch — the B3 rows with their row times', async () => {
    const res = await get(aung, `?branch_id=${branches.B3}`);
    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(3);
    expect(res.body.items[0]).toMatchObject({ quantity_on_hand: 3, updated_at: OPENING });
  });

  it('Scenario: All branches lists the existing rows — four items for U Kyaw Zin, the B3 rows for Ko Aung', async () => {
    const all = await get(kyawZin, '');
    expect(all.status).toBe(200);
    expect(all.body.total).toBe(4);
    expect(
      all.body.items.map((item: { branch_id: string; product: { name_en: string } }) => [
        item.branch_id === branches.B3 ? 'B3' : 'B1',
        item.product.name_en,
      ]),
    ).toStrictEqual([
      ['B3', 'Shampoo'],
      ['B3', 'Hair colour black'],
      ['B1', 'Pomade'],
      ['B3', 'Pomade'],
    ]);
    const own = await get(aung, '');
    expect(own.body.total).toBe(3);
    expect(
      own.body.items.every((item: { branch_id: string }) => item.branch_id === branches.B3),
    ).toBe(true);
  });

  it('Scenario: Incoming on a transfer — a SENT B1 → B3 transfer of 2 Pomade, quantity unchanged', async () => {
    await sentTransfer(prisma, {
      from: branches.B1,
      to: branches.B3,
      items: [{ product: products.POMADE, quantity: 2 }],
    });
    const res = await get(hnin, `?branch_id=${branches.B3}`);
    const pomade = res.body.items.find(
      (item: { product: { id: string } }) => item.product.id === products.POMADE,
    );
    expect(pomade).toMatchObject({ incoming_quantity: 2, quantity_on_hand: 5 });
    const sender = await get(kyawZin, `?branch_id=${branches.B1}`);
    expect(
      sender.body.items.find(
        (item: { product: { id: string } }) => item.product.id === products.POMADE,
      ),
    ).toMatchObject({ incoming_quantity: 0 });
  });

  it('Scenario: An INACTIVE product shows only with stock; an archived one never', async () => {
    await prisma.products.update({
      where: { id: products.HAIR_COLOUR_BLACK },
      data: { status: 0 },
    });
    const b3 = await get(hnin, `?branch_id=${branches.B3}`);
    expect(names(b3.body)).toStrictEqual(['Shampoo', 'Hair colour black', 'Pomade']);
    const b2 = await get(kyawZin, `?branch_id=${branches.B2}`);
    expect(names(b2.body)).toStrictEqual(['Shampoo', 'Pomade']);
    await prisma.products.update({
      where: { id: products.HAIR_COLOUR_BLACK },
      data: { status: 1, archived_at: NOW },
    });
    expect(names((await get(hnin, `?branch_id=${branches.B3}`)).body)).toStrictEqual([
      'Shampoo',
      'Pomade',
    ]);
    await prisma.products.update({
      where: { id: products.HAIR_COLOUR_BLACK },
      data: { archived_at: null },
    });
  });

  it('Scenario: A branch that does not exist lists nothing', async () => {
    const res = await get(kyawZin, `?branch_id=${products.POMADE}`);
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(0);
  });
});

describe('add-stock-levels-usage · inventory · The levels list filters, sorts and pages', () => {
  it('Scenario: Search by SKU — q=hc-blk lists Hair colour black only; a wildcard is data', async () => {
    const res = await get(hnin, `?branch_id=${branches.B3}&q=hc-blk`);
    expect(names(res.body)).toStrictEqual(['Hair colour black']);
    expect(res.body.total).toBe(1);
    expect(names((await get(hnin, `?branch_id=${branches.B3}&q=%25`)).body)).toStrictEqual([]);
  });

  it('Scenario: Search by name and filter by category and sellable', async () => {
    expect(names((await get(hnin, `?branch_id=${branches.B3}&q=POM`)).body)).toStrictEqual([
      'Pomade',
    ]);
    const care = await get(hnin, `?branch_id=${branches.B3}&category_id=${shampooCategory()}`);
    expect(names(care.body)).toStrictEqual(['Shampoo']);
    expect(names((await get(hnin, `?branch_id=${branches.B3}&sellable=true`)).body)).toStrictEqual([
      'Pomade',
    ]);
    expect(names((await get(hnin, `?branch_id=${branches.B3}&sellable=false`)).body)).toStrictEqual(
      ['Shampoo', 'Hair colour black'],
    );
  });

  it('Scenario: Sorted by quantity — equal quantities by name_mm in the Myanmar order (ခ before ဆ)', async () => {
    const res = await get(hnin, `?branch_id=${branches.B3}&sort=quantity`);
    expect(
      res.body.items.map((item: { quantity_on_hand: number }) => item.quantity_on_hand),
    ).toStrictEqual([3, 3, 5]);
    expect(names(res.body)).toStrictEqual(['Shampoo', 'Hair colour black', 'Pomade']);
  });

  it('Scenario: Only the low rows — Shampoo at 2 (≤ 2); sorted by state, a negative row comes first', async () => {
    await setQuantity(branches.B3, products.SHAMPOO, 2);
    const low = await get(hnin, `?branch_id=${branches.B3}&state=low`);
    expect(names(low.body)).toStrictEqual(['Shampoo']);
    expect(low.body.total).toBe(1);

    await setQuantity(branches.B3, products.POMADE, -1);
    const byState = await get(hnin, `?branch_id=${branches.B3}&sort=state`);
    expect(names(byState.body)).toStrictEqual(['Pomade', 'Shampoo', 'Hair colour black']);
    const two = await get(hnin, `?branch_id=${branches.B3}&state=negative&state=low`);
    expect(names(two.body)).toStrictEqual(['Shampoo', 'Pomade']);
    await setQuantity(branches.B3, products.POMADE, 5);
    await setQuantity(branches.B3, products.SHAMPOO, 3);
  });

  it('Scenario: A limit outside 1 – 100 is 400 validation on limit', async () => {
    const res = await get(hnin, '?limit=101');
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: 'validation' });
    expect(res.body.errors[0].field).toBe('limit');
  });

  it('Scenario: Paging with limit=1 walks the three rows by cursor, total 3 on every page', async () => {
    const seen: string[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < 3; page += 1) {
      const res = await get(
        hnin,
        `?branch_id=${branches.B3}&limit=1${cursor === null ? '' : `&cursor=${cursor}`}`,
      );
      expect(res.status).toBe(200);
      expect(res.body.total).toBe(3);
      expect(res.body.items).toHaveLength(1);
      seen.push(...names(res.body));
      cursor = res.body.next_cursor;
      expect(cursor === null).toBe(page === 2);
    }
    expect(seen).toStrictEqual(['Shampoo', 'Hair colour black', 'Pomade']);
  });

  it('Scenario: Paging the all-branches list keeps the branch order of one product', async () => {
    const first = await get(kyawZin, '?sort=quantity&limit=3');
    const second = await get(kyawZin, `?sort=quantity&limit=3&cursor=${first.body.next_cursor}`);
    expect(first.body.items).toHaveLength(3);
    expect(second.body.items).toHaveLength(1);
    expect(second.body.next_cursor).toBeNull();
    const ids = [...first.body.items, ...second.body.items].map(
      (item: { branch_id: string; product: { id: string } }) =>
        `${item.branch_id}/${item.product.id}`,
    );
    expect(new Set(ids).size).toBe(4);
  });

  it('Scenario: A cursor that does not decode is 400 validation on cursor', async () => {
    const res = await get(hnin, '?cursor=not-a-cursor');
    expect(res.status).toBe(400);
    expect(res.body.errors[0].field).toBe('cursor');
  });
});

/** The category id of Shampoo (Hair care). */
function shampooCategory(): string {
  return FIXTURE_IDS.productCategories.HAIR_CARE;
}
