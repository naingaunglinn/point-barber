import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { PC, PRODUCT, SHAVING, addCategory, resetCategories } from './helpers/product-catalogue.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-product-catalogue task 3.7 — inventory "A category is archived only when it has no non-archived
// product", "An archived row is restored unless its name is taken" and "The categories are reordered as one
// list" (P6.CAT.04 – 06 · P6-RULE-05 · D-DAT-05 · design D4 / D7 / D8 / D9). The fixture categories of
// module 190; Monday 05/Oct/2026, 10:00 AM MMT.
type Caller = { readonly cookie: string };
let t: SeededApp;
let kyawZin: Caller;

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T10:00:00+06:30') });
  kyawZin = await t.signIn('E001');
});
beforeEach(async () => {
  await t.prisma.audit_events.deleteMany({ where: { entity_type: 'product_categories' } });
  await t.prisma.product_categories.deleteMany({ where: { id: { notIn: Object.values(PC) } } });
  await resetCategories(t.prisma);
  await t.prisma.products.updateMany({ data: { status: 1, archived_at: null } });
  t.clock?.set(new Date('2026-10-05T10:00:00+06:30'));
});
afterAll(async () => {
  await t.close();
});

const post = (path: string) =>
  t.http.post(`/api/v1/product-categories${path}`).set('Cookie', kyawZin.cookie);
const archive = (id: string) => post(`/${id}/archive`);
const restore = (id: string) => post(`/${id}/restore`);
const reorder = (ids: unknown) =>
  t.http.put('/api/v1/product-categories/order').set('Cookie', kyawZin.cookie).send({ ids });
const row = (id: string) => t.prisma.product_categories.findUniqueOrThrow({ where: { id } });
const audits = (action?: string) =>
  t.prisma.audit_events.findMany({
    where: { entity_type: 'product_categories', ...(action === undefined ? {} : { action }) },
    select: { action: true, branch_id: true, before_data: true, after_data: true },
  });
const sortOrders = async () =>
  Object.fromEntries(
    (await t.prisma.product_categories.findMany({ where: { id: { in: Object.values(PC) } } })).map(
      (c) => [c.name_en, c.sort_order],
    ),
  );

describe('add-product-catalogue · inventory · A category is archived only when it has no non-archived product', () => {
  it('Scenario: Styling still holds Pomade — 409 category_in_use { count: 1 }, nothing changes', async () => {
    const res = await archive(PC.STYLING);
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: 'category_in_use', context: { count: 1 } });
    expect((await row(PC.STYLING)).archived_at).toBeNull();
    expect(await audits()).toStrictEqual([]);
  });

  it('Scenario: An inactive product still counts — Hair care, 409 with count 1', async () => {
    await t.prisma.products.update({ where: { id: PRODUCT.SHAMPOO }, data: { status: 0 } });
    const res = await archive(PC.HAIR_CARE);
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: 'category_in_use', context: { count: 1 } });
  });

  it('an archived product does not count: the category archives', async () => {
    await t.prisma.products.update({
      where: { id: PRODUCT.SHAMPOO },
      data: { archived_at: new Date('2026-10-04T10:00:00+06:30') },
    });
    expect((await archive(PC.HAIR_CARE)).status).toBe(200);
  });

  it('Scenario: An empty category — archived at 10:00 and again at 10:05: two 200s, one audit row', async () => {
    const shaving = await addCategory(t.prisma);
    const first = await archive(shaving);
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({
      archived_at: '2026-10-05T10:00:00+06:30',
      product_count: 0,
    });
    t.clock?.set(new Date('2026-10-05T10:05:00+06:30'));
    const again = await archive(shaving);
    expect(again.status).toBe(200);
    expect(again.body).toMatchObject({ archived_at: '2026-10-05T10:00:00+06:30' });
    expect(await audits('product_category.archive')).toMatchObject([
      {
        branch_id: null,
        before_data: { archived_at: null },
        after_data: { archived_at: '2026-10-05T10:00:00+06:30' },
      },
    ]);
  });

  it('an unknown id and a non-uuid answer 404', async () => {
    expect((await archive(randomUUID())).status).toBe(404);
    expect((await archive('nope')).status).toBe(404);
  });
});

describe('add-product-catalogue · inventory · An archived row is restored unless its name is taken', () => {
  it('Scenario: Restore a category — Shaving archived at 10:00, restored at 10:10: archived_at null, status kept', async () => {
    const shaving = await addCategory(t.prisma);
    await archive(shaving);
    t.clock?.set(new Date('2026-10-05T10:10:00+06:30'));
    const res = await restore(shaving);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ archived_at: null, status: 1 });
    expect(await audits('product_category.restore')).toHaveLength(1);
  });

  it('an INACTIVE category comes back INACTIVE', async () => {
    const shaving = await addCategory(t.prisma);
    await t.prisma.product_categories.update({ where: { id: shaving }, data: { status: 0 } });
    await archive(shaving);
    expect((await restore(shaving)).body).toMatchObject({ status: 0, archived_at: null });
  });

  it('the name taken meanwhile — 409 already_exists, still archived', async () => {
    const old = await addCategory(t.prisma, { archived_at: new Date('2026-10-01T00:00:00Z') });
    await addCategory(t.prisma, { sort_order: 5 });
    const res = await restore(old);
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: 'already_exists' });
    expect((await row(old)).archived_at).not.toBeNull();
  });

  it('restoring a category that is not archived answers 200 unchanged and writes no audit row', async () => {
    const before = await row(PC.STYLING);
    const res = await restore(PC.STYLING);
    expect(res.status).toBe(200);
    expect((await row(PC.STYLING)).updated_at).toStrictEqual(before.updated_at);
    expect(await audits()).toStrictEqual([]);
    expect((await restore(randomUUID())).status).toBe(404);
  });
});

describe('add-product-catalogue · inventory · The categories are reordered as one list', () => {
  it('Scenario: Hair care first — Hair care 1, Styling 2, Hair colour 3, in that order', async () => {
    const res = await reorder([PC.HAIR_CARE, PC.STYLING, PC.HAIR_COLOUR]);
    expect(res.status).toBe(200);
    expect(res.body.items).toMatchObject([
      { name_en: 'Hair care', sort_order: 1, product_count: 1 },
      { name_en: 'Styling', sort_order: 2 },
      { name_en: 'Hair colour', sort_order: 3 },
    ]);
    expect(await sortOrders()).toStrictEqual({ 'Hair care': 1, Styling: 2, 'Hair colour': 3 });
    expect(await audits('product_category.reorder')).toMatchObject([
      {
        branch_id: null,
        before_data: { ids: expect.arrayContaining([PC.STYLING]) },
        after_data: { ids: [PC.HAIR_CARE, PC.STYLING, PC.HAIR_COLOUR] },
      },
    ]);
  });

  it('an inactive category is part of the list; the order already stored writes nothing', async () => {
    await t.prisma.product_categories.update({ where: { id: PC.HAIR_CARE }, data: { status: 0 } });
    expect((await reorder([PC.STYLING, PC.HAIR_COLOUR, PC.HAIR_CARE])).status).toBe(200);
    expect(await audits()).toStrictEqual([]);
  });

  it.each([
    ['A category is missing', () => [PC.HAIR_CARE, PC.STYLING]],
    ['A category is repeated', () => [PC.HAIR_CARE, PC.HAIR_CARE, PC.STYLING, PC.HAIR_COLOUR]],
    ['An unknown id is sent', () => [PC.HAIR_CARE, PC.STYLING, PC.HAIR_COLOUR, randomUUID()]],
    ['The list is empty', () => []],
  ])('Scenario: %s — 400 validation on ids, every sort_order stays', async (_name, ids) => {
    const res = await reorder(ids());
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: 'validation', errors: [{ field: 'ids' }] });
    expect(await sortOrders()).toStrictEqual({ Styling: 1, 'Hair colour': 2, 'Hair care': 3 });
    expect(await audits()).toStrictEqual([]);
  });

  it('Scenario: An archived category is sent — 400 on ids', async () => {
    const shaving = await addCategory(t.prisma, {
      ...SHAVING,
      archived_at: new Date('2026-10-01T00:00:00Z'),
    });
    const res = await reorder([PC.STYLING, PC.HAIR_COLOUR, PC.HAIR_CARE, shaving]);
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ errors: [{ field: 'ids' }] });
  });

  it('ids that are not uuids are 400 from the schema', async () => {
    expect((await reorder(['nope'])).status).toBe(400);
  });
});
