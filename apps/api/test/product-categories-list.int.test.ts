import { productCategoryListSchema } from '@point/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { PC, PRODUCT, addCategory, resetCategories } from './helpers/product-catalogue.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-product-catalogue task 3.3 — inventory "Every staff member lists the active product categories"
// (P6.CAT.01 · P6-RULE-01 · P1-RULE-05 · design D5). The fixture categories of module 190; Monday
// 05/Oct/2026, 10:00 AM MMT.
type Caller = { readonly cookie: string };
let t: SeededApp;
let hnin: Caller;
let aung: Caller;

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T10:00:00+06:30') });
  [hnin, aung] = await Promise.all([t.signIn('E002'), t.signIn('E004')]);
});
beforeEach(async () => {
  await resetCategories(t.prisma);
  await t.prisma.products.updateMany({ data: { status: 1, archived_at: null } });
});
afterAll(async () => {
  await t.close();
});

const list = (query: string, caller: Caller) =>
  t.http.get(`/api/v1/product-categories${query}`).set('Cookie', caller.cookie);
const items = async (query: string, caller: Caller) => {
  const res = await list(query, caller);
  expect(res.status).toBe(200);
  return productCategoryListSchema.parse(res.body).items;
};

describe('add-product-catalogue · inventory · Every staff member lists the active product categories', () => {
  it("Scenario: The barber's operational read — three categories in order with product_count", async () => {
    expect(await items('', aung)).toMatchObject([
      { name_en: 'Styling', sort_order: 1, product_count: 1, status: 1, archived_at: null },
      { name_en: 'Hair colour', sort_order: 2, product_count: 1 },
      { name_en: 'Hair care', sort_order: 3, product_count: 1 },
    ]);
  });

  it('Scenario: Inactive categories are a management read — Ko Aung gets 403 forbidden product.view', async () => {
    await t.prisma.product_categories.update({ where: { id: PC.HAIR_CARE }, data: { status: 0 } });
    const res = await list('?status=0', aung);
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ code: 'forbidden', context: { required: 'product.view' } });
    expect((await list('?include_archived=true', aung)).status).toBe(403);
    expect((await items('', aung)).map((c) => c.name_en)).toStrictEqual(['Styling', 'Hair colour']);
  });

  it('Scenario: The Manager sees the inactive category — Ma Hnin, status 0 and 1', async () => {
    await t.prisma.product_categories.update({ where: { id: PC.HAIR_CARE }, data: { status: 0 } });
    expect(await items('?status=0&status=1', hnin)).toMatchObject([
      { name_en: 'Styling', status: 1 },
      { name_en: 'Hair colour', status: 1 },
      { name_en: 'Hair care', status: 0 },
    ]);
    expect((await items('?status=0', hnin)).map((c) => c.name_en)).toStrictEqual(['Hair care']);
  });

  it('include_archived=true adds an archived category for a holder of a product code', async () => {
    await addCategory(t.prisma, { archived_at: new Date('2026-10-01T09:00:00+06:30') });
    expect((await items('', hnin)).map((c) => c.name_en)).toStrictEqual([
      'Styling',
      'Hair colour',
      'Hair care',
    ]);
    const all = await items('?include_archived=true', hnin);
    expect(all.map((c) => c.name_en)).toStrictEqual([
      'Styling',
      'Hair colour',
      'Hair care',
      'Shaving',
    ]);
    expect(all[3]).toMatchObject({
      product_count: 0,
      archived_at: expect.stringMatching(/\+06:30$/),
    });
  });

  it('product_count counts non-archived products of any status, not the archived ones', async () => {
    await t.prisma.products.update({ where: { id: PRODUCT.SHAMPOO }, data: { status: 0 } });
    expect((await items('', aung)).find((c) => c.id === PC.HAIR_CARE)?.product_count).toBe(1);
    await t.prisma.products.update({
      where: { id: PRODUCT.SHAMPOO },
      data: { archived_at: new Date('2026-10-04T10:00:00+06:30') },
    });
    expect((await items('', aung)).find((c) => c.id === PC.HAIR_CARE)?.product_count).toBe(0);
  });

  it('refuses a bad filter with 400 validation: status= and status=2', async () => {
    for (const query of ['?status=', '?status=2', '?include_archived=yes']) {
      const res = await list(query, hnin);
      expect(res.status, query).toBe(400);
      expect(res.body).toMatchObject({ code: 'validation' });
    }
  });
});
