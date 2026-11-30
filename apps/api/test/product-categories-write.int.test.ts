import { randomUUID } from 'node:crypto';

import { productCategorySchema } from '@point/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { PC, SHAVING, addCategory, resetCategories } from './helpers/product-catalogue.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-product-catalogue task 3.5 — inventory "Create a product category", "A new category … placed last",
// "Names are unique among non-archived rows", "Edit a category with optimistic concurrency" and the
// Zawgyi refusal of D10 for the two category routes (P6.CAT.02 / 03 · PC1 ★ · design D4 / D7 / D8 / D9).
// The fixture categories of module 190; Monday 05/Oct/2026, 10:00 AM MMT.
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
  t.clock?.set(new Date('2026-10-05T10:00:00+06:30'));
});
afterAll(async () => {
  await t.close();
});

const create = (body: unknown) =>
  t.http
    .post('/api/v1/product-categories')
    .set('Cookie', kyawZin.cookie)
    .send(body as object);
const patch = (id: string, body: unknown) =>
  t.http
    .patch(`/api/v1/product-categories/${id}`)
    .set('Cookie', kyawZin.cookie)
    .send(body as object);
const row = (id: string) => t.prisma.product_categories.findUniqueOrThrow({ where: { id } });
const current = async (id: string) => (await row(id)).updated_at.toISOString();
const audits = () =>
  t.prisma.audit_events.findMany({
    where: { entity_type: 'product_categories' },
    orderBy: { occurred_at: 'asc' },
    select: { action: true, branch_id: true, before_data: true, after_data: true },
  });

describe('add-product-catalogue · inventory · Create a product category', () => {
  it('Scenario: Shaving — 201 with status 1, product_count 0, archived_at null, a Location', async () => {
    const res = await create(SHAVING);
    expect(res.status).toBe(201);
    const category = productCategorySchema.parse(res.body);
    expect(category).toMatchObject({ ...SHAVING, status: 1, product_count: 0, archived_at: null });
    expect(res.headers.location).toBe(`/api/v1/product-categories/${category.id}`);
  });

  it('Scenario: Myanmar name at the limit 150 is 201; 151 is 400 with the bound; blank is 400 too_small', async () => {
    expect((await create({ name_mm: 'မ'.repeat(150) })).status).toBe(201);
    const long = await create({ name_mm: 'မ'.repeat(151) });
    expect(long.status).toBe(400);
    expect(long.body).toMatchObject({
      code: 'validation',
      errors: [{ field: 'name_mm', code: 'too_big', params: { maximum: 150 } }],
    });
    const blank = await create({ name_mm: '   ', name_en: 'Shaving' });
    expect(blank.status).toBe(400);
    expect(blank.body).toMatchObject({ errors: [{ field: 'name_mm', code: 'too_small' }] });
    expect(await t.prisma.product_categories.count()).toBe(4);
  });

  it('Scenario: Shaving comes after Hair care — sort_order 4 (3 + 1); a position sent is kept', async () => {
    const res = await create(SHAVING);
    expect(res.body).toMatchObject({ sort_order: 4 });
    const kept = await create({ name_mm: 'ခေါင်းဆီ', sort_order: 2 });
    expect(kept.body).toMatchObject({ sort_order: 2 });
  });

  it('the new row takes the position after the highest of the non-archived rows only', async () => {
    await addCategory(t.prisma, {
      name_mm: 'ဟောင်း',
      sort_order: 9,
      archived_at: new Date('2026-10-01T00:00:00Z'),
    });
    expect((await create(SHAVING)).body).toMatchObject({ sort_order: 4 });
  });

  it('Scenario: A duplicate name is 409 already_exists; the name of an archived row is free', async () => {
    const dup = await create({ name_mm: 'ဆံပင်ပုံသွင်း' });
    expect(dup.status).toBe(409);
    expect(dup.body).toMatchObject({ code: 'already_exists' });
    await addCategory(t.prisma, {
      name_mm: 'မုတ်ဆိတ်',
      archived_at: new Date('2026-10-01T00:00:00Z'),
    });
    expect((await create({ name_mm: 'မုတ်ဆိတ်' })).status).toBe(201);
  });

  it('Scenario: Two saves of the same new name at once — one 201, one 409 (the index decides)', async () => {
    const results = await Promise.all([create(SHAVING), create(SHAVING)]);
    expect(results.map((res) => res.status).sort()).toStrictEqual([201, 409]);
    expect(results.find((res) => res.status === 409)?.body).toMatchObject({
      code: 'already_exists',
    });
    expect(await t.prisma.product_categories.count({ where: { name_mm: SHAVING.name_mm } })).toBe(
      1,
    );
  });

  it('Scenario: Zawgyi text is refused — 400 zawgyi_text on name_mm, nothing stored; Unicode is stored as sent', async () => {
    const zawgyi = await create({ name_mm: 'ေက်ာ္ထင္', name_en: 'Shaving' });
    expect(zawgyi.status).toBe(400);
    expect(zawgyi.body).toMatchObject({
      code: 'zawgyi_text',
      errors: [{ field: 'name_mm', code: 'zawgyi_text' }],
    });
    expect(await t.prisma.product_categories.count()).toBe(3);
    const unicode = await create({ name_mm: 'ကျော်ထင်', name_en: 'Shaving' });
    expect(unicode.status).toBe(201);
    expect(unicode.body).toMatchObject({ name_mm: 'ကျော်ထင်' });
  });

  it('writes one audit row product_category.create with branch NULL and the row as after', async () => {
    await create(SHAVING);
    expect(await audits()).toMatchObject([
      {
        action: 'product_category.create',
        branch_id: null,
        before_data: null,
        after_data: { name_mm: SHAVING.name_mm, name_en: 'Shaving', sort_order: 4, status: 1 },
      },
    ]);
  });

  it('a refused create leaves no audit row', async () => {
    await create({ name_mm: 'ဆံပင်ပုံသွင်း' });
    await create({ name_mm: '' });
    expect(await audits()).toStrictEqual([]);
  });
});

describe('add-product-catalogue · inventory · Edit a category with optimistic concurrency', () => {
  it('Scenario: Rename the English name — 200 with a later updated_at, one audit row of the changed member', async () => {
    const before = await current(PC.STYLING);
    t.clock?.set(new Date('2026-10-05T10:05:00+06:30'));
    const res = await patch(PC.STYLING, {
      name_en: 'Styling products',
      expected_updated_at: before,
    });
    expect(res.status).toBe(200);
    expect(productCategorySchema.parse(res.body)).toMatchObject({
      name_en: 'Styling products',
      product_count: 1,
    });
    expect(new Date(res.body.updated_at).getTime()).toBeGreaterThan(new Date(before).getTime());
    expect(await audits()).toMatchObject([
      {
        action: 'product_category.update',
        branch_id: null,
        before_data: { name_en: 'Styling' },
        after_data: { name_en: 'Styling products' },
      },
    ]);
  });

  it('Scenario: Someone saved first — a stale expected_updated_at is 409 conflict and the values stay', async () => {
    const stale = await current(PC.STYLING);
    t.clock?.set(new Date('2026-10-05T10:05:00+06:30'));
    expect(
      (await patch(PC.STYLING, { name_en: 'Saved first', expected_updated_at: stale })).status,
    ).toBe(200);
    const res = await patch(PC.STYLING, { name_en: 'Too late', expected_updated_at: stale });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: 'conflict' });
    expect((await row(PC.STYLING)).name_en).toBe('Saved first');
  });

  it('a missing expected_updated_at is 400 validation', async () => {
    const res = await patch(PC.STYLING, { name_en: 'x' });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ errors: [{ field: 'expected_updated_at' }] });
  });

  it('Scenario: An unchanged body writes nothing — same updated_at, no audit row', async () => {
    const before = await row(PC.STYLING);
    t.clock?.set(new Date('2026-10-05T10:05:00+06:30'));
    const res = await patch(PC.STYLING, {
      name_mm: before.name_mm,
      name_en: before.name_en,
      status: 1,
      expected_updated_at: before.updated_at.toISOString(),
    });
    expect(res.status).toBe(200);
    expect((await row(PC.STYLING)).updated_at).toStrictEqual(before.updated_at);
    expect(await audits()).toStrictEqual([]);
  });

  it('Scenario: Switch a category off — status 0, Shampoo stays ACTIVE, the default list drops it', async () => {
    const res = await patch(PC.HAIR_CARE, {
      status: 0,
      expected_updated_at: await current(PC.HAIR_CARE),
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 0 });
    expect(
      (await t.prisma.products.findFirstOrThrow({ where: { name_en: 'Shampoo' } })).status,
    ).toBe(1);
    const list = await t.http.get('/api/v1/product-categories').set('Cookie', kyawZin.cookie);
    expect(list.body.items.map((c: { name_en: string }) => c.name_en)).toStrictEqual([
      'Styling',
      'Hair colour',
    ]);
  });

  it('Scenario: Duplicate name on rename is 409 already_exists; the unchanged own name is not a duplicate', async () => {
    const dup = await patch(PC.HAIR_CARE, {
      name_mm: 'ဆံပင်ပုံသွင်း',
      expected_updated_at: await current(PC.HAIR_CARE),
    });
    expect(dup.status).toBe(409);
    expect(dup.body).toMatchObject({ code: 'already_exists' });
    const same = await patch(PC.HAIR_CARE, {
      name_mm: 'ဆံပင်ထိန်း',
      status: 0,
      expected_updated_at: await current(PC.HAIR_CARE),
    });
    expect(same.status).toBe(200);
  });

  it('an unknown id, a non-uuid and an archived category answer 404; Zawgyi on a rename is 400', async () => {
    const stamp = await current(PC.STYLING);
    for (const id of [randomUUID(), 'nope']) {
      expect((await patch(id, { name_en: 'x', expected_updated_at: stamp })).status).toBe(404);
    }
    const archived = await addCategory(t.prisma, { archived_at: new Date('2026-10-01T00:00:00Z') });
    expect((await patch(archived, { name_en: 'x', expected_updated_at: stamp })).status).toBe(404);
    const zawgyi = await patch(PC.STYLING, { name_mm: 'ေက်ာ္ထင္', expected_updated_at: stamp });
    expect(zawgyi.status).toBe(400);
    expect(zawgyi.body).toMatchObject({ code: 'zawgyi_text', errors: [{ field: 'name_mm' }] });
  });
});
