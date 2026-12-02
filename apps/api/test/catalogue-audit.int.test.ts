import { randomUUID } from 'node:crypto';

import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { stockLevel } from './builders/inventory.js';
import {
  PC,
  PRODUCT,
  REASON,
  SUPPLIER,
  resetCategories,
  resetProducts,
  resetReasons,
  resetSuppliers,
} from './helpers/product-catalogue.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-product-catalogue task 6.2 — inventory "Every catalogue change leaves one audit row" for the 18 actions
// of design D9 across the four masters: one row per changing write with the table as `entity_type`, the changed
// members in before / after and `branch_id` null; none for a refusal, a no-op write, a repeated archive, a
// restore of a non-archived row or an unchanged status (P6-RULE-15 · API-AUD-01 · D-AUD-01). Monday 05/Oct/2026,
// 10:00 AM MMT.
const ENTITIES = ['product_categories', 'products', 'suppliers', 'stock_adjustment_reasons'];
let t: SeededApp;
let cookie: string;
let seen = new Set<string>();

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T10:00:00+06:30') });
  cookie = (await t.signIn('E001')).cookie;
});
beforeEach(async () => {
  await resetProducts(t.prisma);
  await resetSuppliers(t.prisma);
  await resetReasons(t.prisma);
  await resetCategories(t.prisma);
  const rows = await t.prisma.audit_events.findMany({
    where: { entity_type: { in: ENTITIES } },
    select: { id: true },
  });
  seen = new Set(rows.map((row) => row.id));
  t.clock?.set(new Date('2026-10-05T10:00:00+06:30'));
});
afterAll(async () => {
  await t.close();
});

/** The audit rows of the four masters written since the last call (the table is append-only). */
async function newRows() {
  const rows = await t.prisma.audit_events.findMany({
    where: { entity_type: { in: ENTITIES } },
    orderBy: [{ occurred_at: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      action: true,
      entity_type: true,
      branch_id: true,
      before_data: true,
      after_data: true,
    },
  });
  const fresh = rows.filter((row) => !seen.has(row.id));
  for (const row of fresh) seen.add(row.id);
  return fresh;
}
const call = (method: 'post' | 'patch' | 'put', path: string, body?: object) =>
  t.http[method](`/api/v1/${path}`).set('Cookie', cookie).send(body);
const stamp = async (
  table: 'product_categories' | 'products' | 'suppliers' | 'stock_adjustment_reasons',
  id: string,
) => {
  const delegate = t.prisma[table] as unknown as {
    findUniqueOrThrow: (a: { where: { id: string } }) => Promise<{ updated_at: Date }>;
  };
  return (await delegate.findUniqueOrThrow({ where: { id } })).updated_at.toISOString();
};
const actions = async () => (await newRows()).map((row) => row.action).sort();

describe('add-product-catalogue · inventory · Every catalogue change leaves one audit row', () => {
  it('categories — create, update, reorder, archive, restore: one row each, none for a repeat or a no-op', async () => {
    const created = await call('post', 'product-categories', {
      name_mm: 'မုတ်ဆိတ်ရိတ်',
      name_en: 'Shaving',
    });
    expect(await newRows()).toMatchObject([
      { action: 'product_category.create', entity_type: 'product_categories', branch_id: null },
    ]);
    const id = created.body.id as string;
    await call('patch', `product-categories/${id}`, {
      name_en: 'Shaving kit',
      expected_updated_at: created.body.updated_at,
    });
    expect(await newRows()).toMatchObject([
      {
        action: 'product_category.update',
        before_data: { name_en: 'Shaving' },
        after_data: { name_en: 'Shaving kit' },
      },
    ]);
    // a no-op PATCH, then a reorder to the order it already has
    await call('patch', `product-categories/${id}`, {
      name_en: 'Shaving kit',
      expected_updated_at: await stamp('product_categories', id),
    });
    await call('put', 'product-categories/order', {
      ids: [PC.STYLING, PC.HAIR_COLOUR, PC.HAIR_CARE, id],
    });
    expect(await actions()).toStrictEqual([]);
    await call('put', 'product-categories/order', {
      ids: [id, PC.STYLING, PC.HAIR_COLOUR, PC.HAIR_CARE],
    });
    expect(await actions()).toStrictEqual(['product_category.reorder']);
    await call('post', `product-categories/${id}/archive`);
    await call('post', `product-categories/${id}/archive`);
    expect(await actions()).toStrictEqual(['product_category.archive']);
    await call('post', `product-categories/${id}/restore`);
    await call('post', `product-categories/${id}/restore`);
    expect(await actions()).toStrictEqual(['product_category.restore']);
  });

  it('Scenario: a refused archive — Styling is in use, 409 category_in_use and no audit row', async () => {
    const res = await call('post', `product-categories/${PC.STYLING}/archive`);
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: 'category_in_use' });
    expect(await newRows()).toStrictEqual([]);
  });

  it('Scenario: a price change — Pomade 12,000 to 13,000 writes one product.update with branch_id null', async () => {
    const res = await call('patch', `products/${PRODUCT.POMADE}`, {
      sell_price_amount: 13000,
      expected_updated_at: await stamp('products', PRODUCT.POMADE),
    });
    expect(res.status).toBe(200);
    expect(await newRows()).toMatchObject([
      {
        action: 'product.update',
        entity_type: 'products',
        branch_id: null,
        before_data: { sell_price_amount: 12000 },
        after_data: { sell_price_amount: 13000 },
      },
    ]);
  });

  it('products — create, archive, restore: one row each; a repeat, a refusal and a stale edit write none', async () => {
    const created = await call('post', 'products', {
      category_id: PC.STYLING,
      name_mm: 'ဆံပင်ဖယောင်း',
      name_en: 'Hair wax',
      sku: 'WAX-001',
      is_sellable: true,
      sell_price_amount: 10000,
    });
    expect(created.status).toBe(201);
    const id = created.body.id as string;
    expect(await actions()).toStrictEqual(['product.create']);
    expect(
      (
        await call('patch', `products/${id}`, {
          name_en: 'Wax',
          expected_updated_at: '2026-01-01T00:00:00+06:30',
        })
      ).status,
    ).toBe(409);
    await stockLevel(t.prisma, {
      branch: FIXTURE_IDS.branches.B3,
      product: PRODUCT.HAIR_COLOUR_BLACK,
      quantity: 3,
    });
    expect((await call('post', `products/${PRODUCT.HAIR_COLOUR_BLACK}/archive`)).status).toBe(409);
    expect(await newRows()).toStrictEqual([]);
    await call('post', `products/${id}/archive`);
    await call('post', `products/${id}/archive`);
    expect(await actions()).toStrictEqual(['product.archive']);
    await call('post', `products/${id}/restore`);
    await call('post', `products/${id}/restore`);
    expect(await actions()).toStrictEqual(['product.restore']);
  });

  it('suppliers — create, update, archive, restore: one row each, none for a no-op or a repeat', async () => {
    const created = await call('post', 'suppliers', { name: 'Golden Comb Supplies' });
    const id = created.body.id as string;
    await call('patch', `suppliers/${id}`, {
      phone: '09 1',
      expected_updated_at: created.body.updated_at,
    });
    await call('patch', `suppliers/${id}`, {
      phone: '09 1',
      expected_updated_at: await stamp('suppliers', id),
    });
    expect(await actions()).toStrictEqual(['supplier.create', 'supplier.update']);
    await call('post', `suppliers/${id}/archive`);
    await call('post', `suppliers/${id}/archive`);
    await call('post', `suppliers/${SUPPLIER.SHWE_HLA}/restore`);
    expect(await actions()).toStrictEqual(['supplier.archive']);
    await call('post', `suppliers/${id}/restore`);
    expect(await actions()).toStrictEqual(['supplier.restore']);
    expect((await call('post', `suppliers/${randomUUID()}/archive`)).status).toBe(404);
    expect(await newRows()).toStrictEqual([]);
  });

  it('reasons — create, update, disable, enable, reorder: one row each; an unchanged status writes none', async () => {
    const created = await call('post', 'stock-adjustment-reasons', {
      name_mm: 'သက်တမ်းကုန်',
      name_en: 'Expired',
    });
    const id = created.body.id as string;
    await call('patch', `stock-adjustment-reasons/${id}`, {
      name_en: 'Out of date',
      expected_updated_at: created.body.updated_at,
    });
    expect(await actions()).toStrictEqual([
      'stock_adjustment_reason.create',
      'stock_adjustment_reason.update',
    ]);
    await call('post', `stock-adjustment-reasons/${REASON.LOST}/status`, { status: 1 });
    expect(await newRows()).toStrictEqual([]);
    await call('post', `stock-adjustment-reasons/${REASON.LOST}/status`, { status: 0 });
    expect(await newRows()).toMatchObject([
      {
        action: 'stock_adjustment_reason.disable',
        entity_type: 'stock_adjustment_reasons',
        branch_id: null,
      },
    ]);
    await call('post', `stock-adjustment-reasons/${REASON.LOST}/status`, { status: 1 });
    expect(await actions()).toStrictEqual(['stock_adjustment_reason.enable']);
    const all = (await t.prisma.stock_adjustment_reasons.findMany({ select: { id: true } })).map(
      (r) => r.id,
    );
    expect(
      (
        await call('put', 'stock-adjustment-reasons/order', {
          ids: [id, ...all.filter((x) => x !== id)],
        })
      ).status,
    ).toBe(200);
    expect(await actions()).toStrictEqual(['stock_adjustment_reason.reorder']);
  });
});
