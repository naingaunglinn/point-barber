import type { Test } from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import {
  REASON,
  SUPPLIER,
  auditTracker,
  catalogueEditor,
  catalogueViewer,
  resetReasons,
  resetSuppliers,
} from './helpers/product-catalogue.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-product-catalogue task 5.1 — inventory "Catalogue writes need the code through a company-scope
// assignment" and "The management reads need any code of the module" for the four supplier writes, the four
// reason writes and the supplier reads, and the two reads of the reasons (P6-RULE-01 · API-PERM-02 ·
// API-PERM-07 · API-PERM-03 · D-ROLE-07 · CG-TEST-05 · design D2). Ko Zaw (Manager · B1) holds
// `supplier.view` through the Manager seed, "Catalogue editor" adds the three update codes at B1 and
// "Catalogue viewer" the three view codes. Monday 05/Oct/2026, 10:00 AM MMT.
type Caller = { readonly cookie: string };
let t: SeededApp;
let kyawZin: Caller;
let hnin: Caller;
let kozaw: Caller;
let aung: Caller;
let suppliers: ReturnType<typeof auditTracker>;
let reasons: ReturnType<typeof auditTracker>;

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T10:00:00+06:30') });
  await catalogueEditor(t.prisma);
  [kyawZin, hnin, kozaw, aung] = await Promise.all([
    t.signIn('E001'),
    t.signIn('E002'),
    t.signIn('E003'),
    t.signIn('E004'),
  ]);
  suppliers = auditTracker(t.prisma, 'suppliers');
  reasons = auditTracker(t.prisma, 'stock_adjustment_reasons');
});
beforeEach(async () => {
  await suppliers.mark();
  await reasons.mark();
  await resetSuppliers(t.prisma);
  await resetReasons(t.prisma);
});
afterAll(async () => {
  await t.close();
});

const shweHla = () => t.prisma.suppliers.findUniqueOrThrow({ where: { id: SUPPLIER.SHWE_HLA } });
const lost = () =>
  t.prisma.stock_adjustment_reasons.findUniqueOrThrow({ where: { id: REASON.LOST } });

type Write = readonly [code: string, request: () => Test];
/** The four supplier writes with valid bodies, each with the code it needs (P6.SUP.03 · 05 · 06 · 07). */
const supplierWrites = async (caller: Caller): Promise<Write[]> => {
  const { updated_at: stored } = await shweHla();
  const requests: Write[] = [
    [
      'supplier.create',
      () => t.http.post('/api/v1/suppliers').send({ name: 'Golden Comb Supplies' }),
    ],
    [
      'supplier.update',
      () =>
        t.http
          .patch(`/api/v1/suppliers/${SUPPLIER.SHWE_HLA}`)
          .send({ phone: '09 450 000 999', expected_updated_at: stored.toISOString() }),
    ],
    ['supplier.delete', () => t.http.post(`/api/v1/suppliers/${SUPPLIER.SHWE_HLA}/archive`)],
    ['supplier.delete', () => t.http.post(`/api/v1/suppliers/${SUPPLIER.SHWE_HLA}/restore`)],
  ];
  return requests.map(
    ([code, request]) => [code, () => request().set('Cookie', caller.cookie)] as const,
  );
};
/** The four reason writes with valid bodies (P6.RSN.02 · 03 · 04 · 05). */
const reasonWrites = async (caller: Caller): Promise<Write[]> => {
  const { updated_at: stored } = await lost();
  const requests: Write[] = [
    [
      'stock_adjustment_reason.create',
      () =>
        t.http
          .post('/api/v1/stock-adjustment-reasons')
          .send({ name_mm: 'သက်တမ်းကုန်', name_en: 'Expired' }),
    ],
    [
      'stock_adjustment_reason.update',
      () =>
        t.http
          .patch(`/api/v1/stock-adjustment-reasons/${REASON.LOST}`)
          .send({ name_en: 'Gone missing', expected_updated_at: stored.toISOString() }),
    ],
    [
      'stock_adjustment_reason.delete',
      () =>
        t.http.post(`/api/v1/stock-adjustment-reasons/${REASON.LOST}/status`).send({ status: 0 }),
    ],
    [
      'stock_adjustment_reason.update',
      () =>
        t.http
          .put('/api/v1/stock-adjustment-reasons/order')
          .send({ ids: [REASON.ENTRY_ERROR, REASON.DAMAGED, REASON.LOST] }),
    ],
  ];
  return requests.map(
    ([code, request]) => [code, () => request().set('Cookie', caller.cookie)] as const,
  );
};
const expectNothingWritten = async () => {
  const supplier = await shweHla();
  expect(supplier.phone).toBe('09 450 000 222');
  expect(supplier.archived_at).toBeNull();
  expect(await t.prisma.suppliers.count()).toBe(1);
  expect((await lost()).status).toBe(1);
  expect(await t.prisma.stock_adjustment_reasons.count()).toBe(4);
  expect(await suppliers.rows()).toStrictEqual([]);
  expect(await reasons.rows()).toStrictEqual([]);
};

describe('add-product-catalogue · inventory · Catalogue writes need the code (suppliers and reasons)', () => {
  it('Scenario: a Manager cannot add a supplier — Ma Hnin gets 403 forbidden naming the code on all eight writes', async () => {
    for (const [code, request] of [
      ...(await supplierWrites(hnin)),
      ...(await reasonWrites(hnin)),
    ]) {
      const res = await request();
      expect(res.status, code).toBe(403);
      expect(res.body, code).toMatchObject({ code: 'forbidden', context: { required: code } });
    }
    await expectNothingWritten();
  });

  it('Scenario: a barber cannot add a reason — Ko Aung gets 403 forbidden naming the code on all eight writes', async () => {
    for (const [code, request] of [
      ...(await supplierWrites(aung)),
      ...(await reasonWrites(aung)),
    ]) {
      const res = await request();
      expect(res.status, code).toBe(403);
      expect(res.body, code).toMatchObject({ code: 'forbidden', context: { required: code } });
    }
    await expectNothingWritten();
  });

  it('Scenario: a branch-scope editor cannot write — Ko Zaw gets 403 company_scope_required on the edit, rename and order', async () => {
    const supplierEdit = (await supplierWrites(kozaw))[1];
    const rename = (await reasonWrites(kozaw))[1];
    const order = (await reasonWrites(kozaw))[3];
    for (const [code, request] of [supplierEdit, rename, order] as Write[]) {
      const res = await request();
      expect(res.status, code).toBe(403);
      expect(res.body, code).toMatchObject({ code: 'company_scope_required' });
    }
    await expectNothingWritten();
  });

  it('Ko Zaw holds no create, delete or status code — 403 forbidden naming it', async () => {
    const all = [...(await supplierWrites(kozaw)), ...(await reasonWrites(kozaw))];
    for (const index of [0, 2, 3, 4, 6]) {
      const [code, request] = all[index] as Write;
      const res = await request();
      expect(res.status, code).toBe(403);
      expect(res.body, code).toMatchObject({ code: 'forbidden', context: { required: code } });
    }
    await expectNothingWritten();
  });

  it('Scenario: the Admin at company scope — U Kyaw Zin edits a supplier and renames a reason, one audit row each', async () => {
    const edit = (await supplierWrites(kyawZin))[1] as Write;
    const rename = (await reasonWrites(kyawZin))[1] as Write;
    const edited = await edit[1]();
    expect(edited.status).toBe(200);
    expect(edited.body).toMatchObject({ id: SUPPLIER.SHWE_HLA, phone: '09 450 000 999' });
    const renamed = await rename[1]();
    expect(renamed.status).toBe(200);
    expect(renamed.body).toMatchObject({ id: REASON.LOST, name_en: 'Gone missing' });
    expect(await suppliers.rows()).toHaveLength(1);
    expect(await reasons.rows()).toHaveLength(1);
  });

  it('signed out — 401 on the reads and on every write', async () => {
    for (const request of [
      () => t.http.get('/api/v1/suppliers'),
      () => t.http.get(`/api/v1/suppliers/${SUPPLIER.SHWE_HLA}`),
      () => t.http.post('/api/v1/suppliers').send({}),
      () => t.http.get('/api/v1/stock-adjustment-reasons'),
      () => t.http.post('/api/v1/stock-adjustment-reasons').send({}),
      () =>
        t.http.post(`/api/v1/stock-adjustment-reasons/${REASON.LOST}/status`).send({ status: 0 }),
    ]) {
      const res = await request();
      expect(res.status).toBe(401);
      expect(res.body).toMatchObject({ code: 'unauthenticated' });
    }
  });
});

describe('add-product-catalogue · inventory · The management reads need any code of the module (suppliers)', () => {
  const reads = (caller: Caller) => [
    t.http.get('/api/v1/suppliers').set('Cookie', caller.cookie),
    t.http.get(`/api/v1/suppliers/${SUPPLIER.SHWE_HLA}`).set('Cookie', caller.cookie),
  ];

  it('Scenario: the Manager reads read-only — Ma Hnin gets 200 on the list and the detail', async () => {
    const [listing, detail] = await Promise.all(reads(hnin));
    expect(listing?.status).toBe(200);
    expect(listing?.body.items.map((s: { name: string }) => s.name)).toStrictEqual([
      'Shwe Hla Trading',
    ]);
    expect(detail?.status).toBe(200);
    expect(detail?.body).toMatchObject({ name: 'Shwe Hla Trading' });
  });

  it('a branch-scope holder of any supplier code reads the same company rows — Ko Zaw', async () => {
    const [listing, detail] = await Promise.all(reads(kozaw));
    expect(listing?.status).toBe(200);
    expect(listing?.body.total).toBe(1);
    expect(detail?.status).toBe(200);
  });

  it('Scenario: a barber has no supplier list — Ko Aung gets 403 forbidden with supplier.view on both reads', async () => {
    for (const res of await Promise.all(reads(aung))) {
      expect(res.status).toBe(403);
      expect(res.body).toMatchObject({
        code: 'forbidden',
        context: { required: 'supplier.view' },
      });
    }
  });

  it('a supplier id that is no uuid or no row is 404; `picker` is the picker above the id route (add-purchases A2)', async () => {
    const picker = await t.http.get('/api/v1/suppliers/picker').set('Cookie', kyawZin.cookie);
    expect(picker.status).toBe(200);
    for (const id of ['not-a-uuid', '0198c0de-0000-7000-8000-000000000000']) {
      const res = await t.http.get(`/api/v1/suppliers/${id}`).set('Cookie', kyawZin.cookie);
      expect(res.status, id).toBe(404);
    }
  });
});

describe('add-product-catalogue · inventory · The reasons list: operational for ACTIVE, management for disabled', () => {
  it('Scenario: the barber reads the ACTIVE reasons — Ko Aung gets 200 without a code', async () => {
    const res = await t.http.get('/api/v1/stock-adjustment-reasons').set('Cookie', aung.cookie);
    expect(res.status).toBe(200);
    expect(res.body.items.map((r: { name_en: string }) => r.name_en)).toStrictEqual([
      'Damaged',
      'Damaged — customer return',
      'Lost',
      'Entry error',
    ]);
  });

  it('Scenario: disabled reasons are a management read — Ko Aung and Ma Hnin get 403 with stock_adjustment_reason.view', async () => {
    for (const caller of [aung, hnin]) {
      for (const query of ['status=0', 'status=1&status=0']) {
        const res = await t.http
          .get(`/api/v1/stock-adjustment-reasons?${query}`)
          .set('Cookie', caller.cookie);
        expect(res.status, query).toBe(403);
        expect(res.body).toMatchObject({
          code: 'forbidden',
          context: { required: 'stock_adjustment_reason.view' },
        });
      }
    }
  });

  it('the Admin reads the disabled reasons — and a branch-scope viewer reads them too', async () => {
    await t.prisma.stock_adjustment_reasons.update({
      where: { id: REASON.LOST },
      data: { status: 0 },
    });
    await catalogueViewer(t.prisma);
    for (const caller of [kyawZin, kozaw]) {
      const res = await t.http
        .get('/api/v1/stock-adjustment-reasons?status=0')
        .set('Cookie', caller.cookie);
      expect(res.status).toBe(200);
      expect(res.body.items.map((r: { name_en: string }) => r.name_en)).toStrictEqual(['Lost']);
    }
  });
});
