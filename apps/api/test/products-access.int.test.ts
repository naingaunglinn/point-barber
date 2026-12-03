import type { Test } from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import {
  PC,
  PRODUCT,
  auditTracker,
  catalogueEditor,
  resetProducts,
} from './helpers/product-catalogue.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-product-catalogue task 3.1 (the product half) — inventory "Catalogue writes need the code through a
// company-scope assignment" and "The management reads need any code of the module" for the six product
// routes (P6-RULE-01 · API-PERM-02 · API-PERM-07 · D-ROLE-07 · CG-TEST-05 · design D2). The five category
// routes are in product-categories-access. "Catalogue editor" holds only the three update codes at B1, so
// Ko Zaw reaches the PATCH (company_scope_required) and has no create, archive or restore code at all.
// Monday 05/Oct/2026, 10:00 AM MMT.
type Caller = { readonly cookie: string };
let t: SeededApp;
let kyawZin: Caller;
let hnin: Caller;
let kozaw: Caller;
let aung: Caller;
let trail: ReturnType<typeof auditTracker>;

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T10:00:00+06:30') });
  await catalogueEditor(t.prisma);
  [kyawZin, hnin, kozaw, aung] = await Promise.all([
    t.signIn('E001'),
    t.signIn('E002'),
    t.signIn('E003'),
    t.signIn('E004'),
  ]);
  trail = auditTracker(t.prisma, 'products');
});
beforeEach(async () => {
  await trail.mark();
  await resetProducts(t.prisma);
});
afterAll(async () => {
  await t.close();
});

const pomade = () => t.prisma.products.findUniqueOrThrow({ where: { id: PRODUCT.POMADE } });
/** The four writes with valid bodies, each with the code it needs (P6.PRD.03 · 05 · 06 · 07). */
const writes = async (caller: Caller): Promise<(readonly [string, () => Test])[]> => {
  const { updated_at: stored } = await pomade();
  const requests: [string, () => Test][] = [
    [
      'product.create',
      () =>
        t.http.post('/api/v1/products').send({
          category_id: PC.STYLING,
          name_mm: 'ဆံပင်ဖယောင်း',
          is_sellable: true,
          sell_price_amount: 10000,
        }),
    ],
    [
      'product.update',
      () =>
        t.http
          .patch(`/api/v1/products/${PRODUCT.POMADE}`)
          .send({ name_en: 'Hair pomade', expected_updated_at: stored.toISOString() }),
    ],
    ['product.delete', () => t.http.post(`/api/v1/products/${PRODUCT.SHAMPOO}/archive`)],
    ['product.delete', () => t.http.post(`/api/v1/products/${PRODUCT.SHAMPOO}/restore`)],
  ];
  return requests.map(
    ([code, request]) => [code, () => request().set('Cookie', caller.cookie)] as const,
  );
};
const expectNothingWritten = async (before: object) => {
  expect(await pomade()).toStrictEqual(before);
  expect(await t.prisma.products.count()).toBe(3);
  expect(await t.prisma.products.count({ where: { archived_at: { not: null } } })).toBe(0);
  expect(await trail.rows()).toStrictEqual([]);
};

describe('add-product-catalogue · inventory · Catalogue writes need the code (products)', () => {
  it('Scenario: a barber without any code — 403 forbidden naming the code of the route', async () => {
    const before = await pomade();
    for (const [code, request] of await writes(aung)) {
      const res = await request();
      expect(res.status, code).toBe(403);
      expect(res.body, code).toMatchObject({ code: 'forbidden', context: { required: code } });
    }
    await expectNothingWritten(before);
  });

  it('Scenario: a Manager reads the masters only — Ma Hnin cannot write, product.view is not enough', async () => {
    const before = await pomade();
    for (const [code, request] of await writes(hnin)) {
      const res = await request();
      expect(res.status, code).toBe(403);
      expect(res.body, code).toMatchObject({ code: 'forbidden', context: { required: code } });
    }
    await expectNothingWritten(before);
  });

  it('Scenario: a branch-scope editor cannot rename a product — 403 company_scope_required, Pomade keeps its name', async () => {
    const before = await pomade();
    const [, rename] = (await writes(kozaw))[1] ?? [];
    const res = await rename?.();
    expect(res?.status).toBe(403);
    expect(res?.body).toMatchObject({ code: 'company_scope_required' });
    await expectNothingWritten(before);
  });

  it('Ko Zaw holds no create, archive or restore code — 403 forbidden naming it', async () => {
    const before = await pomade();
    const all = await writes(kozaw);
    for (const index of [0, 2, 3]) {
      const [code, request] = all[index] ?? [];
      const res = await request?.();
      expect(res?.status, code).toBe(403);
      expect(res?.body, code).toMatchObject({ code: 'forbidden', context: { required: code } });
    }
    await expectNothingWritten(before);
  });

  it('Scenario: the Admin at company scope — U Kyaw Zin renames Pomade, one audit row', async () => {
    const [, rename] = (await writes(kyawZin))[1] ?? [];
    const res = await rename?.();
    expect(res?.status).toBe(200);
    expect(res?.body).toMatchObject({ id: PRODUCT.POMADE, name_en: 'Hair pomade' });
    expect(await trail.rows()).toHaveLength(1);
  });

  it('signed out — 401 on the reads and on every write', async () => {
    for (const request of [
      () => t.http.get('/api/v1/products'),
      () => t.http.get(`/api/v1/products/${PRODUCT.POMADE}`),
      () => t.http.post('/api/v1/products').send({}),
      () => t.http.post(`/api/v1/products/${PRODUCT.POMADE}/archive`),
    ]) {
      const res = await request();
      expect(res.status).toBe(401);
      expect(res.body).toMatchObject({ code: 'unauthenticated' });
    }
  });
});

describe('add-product-catalogue · inventory · The management reads need any code of the module (products)', () => {
  const reads = (caller: Caller) => [
    t.http.get('/api/v1/products').set('Cookie', caller.cookie),
    t.http.get(`/api/v1/products/${PRODUCT.POMADE}`).set('Cookie', caller.cookie),
  ];

  it('Scenario: the Manager reads the products — Ma Hnin gets 200 with all three and the detail', async () => {
    const [listing, detail] = await Promise.all(reads(hnin));
    expect(listing?.status).toBe(200);
    expect(listing?.body.items.map((p: { name_en: string }) => p.name_en)).toStrictEqual([
      'Pomade',
      'Hair colour black',
      'Shampoo',
    ]);
    expect(detail?.status).toBe(200);
  });

  it('a branch-scope holder of any product code reads the same company rows — Ko Zaw with the editor role', async () => {
    const [listing, detail] = await Promise.all(reads(kozaw));
    expect(listing?.status).toBe(200);
    expect(listing?.body.total).toBe(3);
    expect(detail?.status).toBe(200);
  });

  it('Scenario: a barber has no product list — 403 forbidden with product.view on both reads', async () => {
    for (const res of await Promise.all(reads(aung))) {
      expect(res.status).toBe(403);
      expect(res.body).toMatchObject({ code: 'forbidden', context: { required: 'product.view' } });
    }
  });
});
