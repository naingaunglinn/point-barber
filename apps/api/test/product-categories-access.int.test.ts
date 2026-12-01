import type { Test } from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PC, SHAVING, catalogueEditor } from './helpers/product-catalogue.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-product-catalogue task 3.1 — inventory "Catalogue writes need the code through a company-scope
// assignment" and "The management reads need any code of the module" for the five category routes
// (P6-RULE-01 · API-PERM-02 · API-PERM-07 · D-ROLE-07 · CG-TEST-05 · design D2). The six product routes of
// the same task are registered by group 4 (their handlers do not exist yet). Monday 05/Oct/2026, 10:00 AM.
type Caller = { readonly cookie: string };
let t: SeededApp;
let kyawZin: Caller;
let hnin: Caller;
let kozaw: Caller;
let aung: Caller;

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T10:00:00+06:30') });
  await catalogueEditor(t.prisma);
  [kyawZin, hnin, kozaw, aung] = await Promise.all([
    t.signIn('E001'),
    t.signIn('E002'),
    t.signIn('E003'),
    t.signIn('E004'),
  ]);
});
afterAll(async () => {
  await t.close();
});

const styling = () => t.prisma.product_categories.findUniqueOrThrow({ where: { id: PC.STYLING } });
/** The five writes with valid bodies, each with the code it needs (P6.CAT.02 – 06). */
const writes = async (caller: Caller): Promise<(readonly [string, () => Test])[]> => {
  const { updated_at: stored } = await styling();
  const requests: [string, () => Test][] = [
    ['product.create', () => t.http.post('/api/v1/product-categories').send(SHAVING)],
    [
      'product.update',
      () =>
        t.http
          .patch(`/api/v1/product-categories/${PC.STYLING}`)
          .send({ name_en: 'Styling products', expected_updated_at: stored.toISOString() }),
    ],
    [
      'product.update',
      () =>
        t.http
          .put('/api/v1/product-categories/order')
          .send({ ids: [PC.HAIR_CARE, PC.STYLING, PC.HAIR_COLOUR] }),
    ],
    ['product.delete', () => t.http.post(`/api/v1/product-categories/${PC.HAIR_CARE}/archive`)],
    ['product.delete', () => t.http.post(`/api/v1/product-categories/${PC.HAIR_CARE}/restore`)],
  ];
  return requests.map(
    ([code, request]) => [code, () => request().set('Cookie', caller.cookie)] as const,
  );
};
const expectNothingWritten = async (before: object) => {
  expect(await styling()).toStrictEqual(before);
  expect(await t.prisma.product_categories.count()).toBe(3);
  expect(await t.prisma.audit_events.count({ where: { entity_type: 'product_categories' } })).toBe(
    0,
  );
};

describe('add-product-catalogue · inventory · Catalogue writes need the code through a company-scope assignment', () => {
  it('Scenario: A barber without any code — 403 forbidden naming the code of the route', async () => {
    const before = await styling();
    for (const [code, request] of await writes(aung)) {
      const res = await request();
      expect(res.status, code).toBe(403);
      expect(res.body, code).toMatchObject({ code: 'forbidden', context: { required: code } });
    }
    await expectNothingWritten(before);
  });

  it('Scenario: A Manager reads the masters only — Ma Hnin cannot write, product.view is not enough', async () => {
    const before = await styling();
    for (const [code, request] of await writes(hnin)) {
      const res = await request();
      expect(res.status, code).toBe(403);
      expect(res.body, code).toMatchObject({ code: 'forbidden', context: { required: code } });
    }
    await expectNothingWritten(before);
  });

  it('Scenario: A branch-scope editor cannot rename — 403 company_scope_required, nothing written', async () => {
    const before = await styling();
    const [, rename] = (await writes(kozaw))[1] ?? [];
    const res = await rename?.();
    expect(res?.status).toBe(403);
    expect(res?.body).toMatchObject({ code: 'company_scope_required' });
    await expectNothingWritten(before);
  });

  it('Scenario: The Admin at company scope — U Kyaw Zin renames Styling', async () => {
    const [, rename] = (await writes(kyawZin))[1] ?? [];
    const res = await rename?.();
    expect(res?.status).toBe(200);
    expect(res?.body).toMatchObject({ id: PC.STYLING, name_en: 'Styling products' });
  });

  it('signed out → 401 on the list and on every write', async () => {
    for (const request of [
      () => t.http.get('/api/v1/product-categories'),
      () => t.http.post('/api/v1/product-categories').send(SHAVING),
      () => t.http.post(`/api/v1/product-categories/${PC.STYLING}/archive`),
    ]) {
      const res = await request();
      expect(res.status).toBe(401);
      expect(res.body).toMatchObject({ code: 'unauthenticated' });
    }
  });
});
