import { randomUUID } from 'node:crypto';

import { ScopeType } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import type { Test } from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/common/database/prisma.service.js';
import { clearShifts, scenarioOpeningStock } from './builders/stock.js';
import { UNKNOWN_ID } from './helpers/branches.js';
import { cookieOf, createPerson, testCompany } from './helpers/people.js';
import { assignRole } from './helpers/roles.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-stock-levels-usage task 2.4 — spec "The stock reads need any stock code and are filtered to the caller's
// branches" and the reach of the nine routes (P6-RULE-01 · API-PERM-02 / 03 / 06 · design D2 · CG-TEST-05):
// U Kyaw Zin (Admin · company), Ma Hnin (Manager · B3), Ko Zaw (Manager · B1), Ko Aung (Barber · B3) and a user
// who holds only `product.view`. Monday 05/Oct/2026 10:00 AM MMT; opening stock of design "Scenario rows".
// The handlers behind the guard are built by A3 (usage, adjustment, threshold — now built, so their allowed
// cases write and the "nothing written" snapshot is taken after them), A4 (reads, picker) and A5 (recompute);
// a request the guard lets through reaches a service that is not built yet and answers 500, so the allowed
// cases assert only that the guard (and the empty-page / 404 rules of the reads) did not refuse — as
// add-employee-management's access tests did. Every refusal writes nothing and leaves no audit row.
const { branches, products } = FIXTURE_IDS;
const NOW = new Date('2026-10-05T10:00:00+06:30');

type Caller = { readonly cookie: string };
let s: SeededApp;
let prisma: PrismaService;
let kyawZin: Caller;
let hnin: Caller;
let zaw: Caller;
let aung: Caller;
let viewer: Caller;
let b3Movement = '';
let b1Movement = '';

beforeAll(async () => {
  s = await seededApp(NOW);
  prisma = s.prisma;
  await clearShifts(prisma, '2026-10-05', NOW);
  await scenarioOpeningStock(prisma);
  [kyawZin, hnin, zaw, aung] = await Promise.all([
    s.signIn('E001'),
    s.signIn('E002'),
    s.signIn('E003'),
    s.signIn('E004'),
  ]);
  // A user with only `product.view`: a role of its own at company scope.
  const company = await testCompany(prisma);
  const person = await createPerson(prisma, company, {
    branches: [{ id: branches.B3, from: '2026-09-01' }],
  });
  await assignRole(prisma, {
    name: 'Product viewer',
    employeeId: person.employeeId,
    codes: ['product.view'],
    scope: ScopeType.COMPANY,
  });
  viewer = { cookie: cookieOf(person.token) };
  const movement = (branch: string) =>
    prisma.stock_movements.findFirstOrThrow({
      where: { branch_id: branch, product_id: products.POMADE },
    });
  b3Movement = (await movement(branches.B3)).id;
  b1Movement = (await movement(branches.B1)).id;
}, 60_000);
afterAll(() => s.close());

const as = (request: Test, caller?: Caller): Test =>
  caller === undefined ? request : request.set('Cookie', caller.cookie);
const get = (path: string, caller?: Caller) => as(s.http.get(`/api/v1${path}`), caller);
const post = (path: string, body: object, caller?: Caller) =>
  as(s.http.post(`/api/v1${path}`).send(body), caller);
const keyed = (path: string, body: object, caller: Caller) =>
  as(s.http.post(`/api/v1${path}`).set('Idempotency-Key', randomUUID()).send(body), caller);
const patch = (path: string, body: object, caller?: Caller) =>
  as(s.http.patch(`/api/v1${path}`).send(body), caller);

/** The guard let the request through: a service that is not built yet answers 500, a built one 2xx. */
const reached = (res: { status: number }) => {
  expect([400, 401, 403, 404, 422]).not.toContain(res.status);
};
const forbidden = (res: { status: number; body: unknown }, required: string) => {
  expect(res.status).toBe(403);
  expect(res.body).toMatchObject({ code: 'forbidden', context: { required } });
};
const EMPTY = { items: [], next_cursor: null, total: 0 };

const written = async () => ({
  movements: await prisma.stock_movements.count(),
  levels: await prisma.branch_stock_levels.count(),
  quantities: (
    await prisma.branch_stock_levels.findMany({ select: { id: true, quantity_on_hand: true } })
  )
    .map((row) => `${row.id}:${row.quantity_on_hand}`)
    .sort(),
  audit: await prisma.audit_events.count(),
});

describe("add-stock-levels-usage · inventory · The stock reads need any stock code and are filtered to the caller's branches", () => {
  it("Scenario: A barber reads his branch's stock (any stock.* code is stock.view⁺)", async () => {
    reached(await get(`/stock-levels?branch_id=${branches.B3}`, aung));
    reached(await get(`/stock-movements?branch_id=${branches.B3}`, aung));
  });

  it('Scenario: Another branch is an empty page, for a list of levels and of movements', async () => {
    for (const path of ['/stock-levels', '/stock-movements']) {
      for (const caller of [hnin, aung, zaw]) {
        const asked = caller === zaw ? branches.B3 : branches.B1;
        const res = await get(`${path}?branch_id=${asked}`, caller);
        expect(res.status, path).toBe(200);
        expect(res.body, path).toStrictEqual(EMPTY);
      }
    }
  });

  it('the Admin and the Manager reach their lists, with and without a branch', async () => {
    for (const path of ['/stock-levels', '/stock-movements']) {
      reached(await get(path, kyawZin));
      reached(await get(`${path}?branch_id=${branches.B1}`, kyawZin));
      reached(await get(path, hnin));
      reached(await get(`${path}?branch_id=${branches.B3}`, hnin));
      reached(await get(`${path}?branch_id=${branches.B1}`, zaw));
    }
  });

  it("Scenario: Someone else's movement is not found; an unknown id and a non-id are not found either", async () => {
    expect((await get(`/stock-movements/${b1Movement}`, hnin)).status).toBe(404);
    expect((await get(`/stock-movements/${b3Movement}`, zaw)).status).toBe(404);
    expect((await get(`/stock-movements/${UNKNOWN_ID}`, kyawZin)).status).toBe(404);
    expect((await get('/stock-movements/not-an-id', kyawZin)).status).toBe(404);
  });

  it('one movement is reached by the Admin, the Manager of its branch and a barber of it', async () => {
    reached(await get(`/stock-movements/${b3Movement}`, kyawZin));
    reached(await get(`/stock-movements/${b3Movement}`, hnin));
    reached(await get(`/stock-movements/${b3Movement}`, aung));
    reached(await get(`/stock-movements/${b1Movement}`, zaw));
  });

  it('Scenario: No stock code — 403 forbidden naming stock.view, on both lists and the one movement', async () => {
    forbidden(await get('/stock-movements', viewer), 'stock.view');
    forbidden(await get('/stock-levels', viewer), 'stock.view');
    forbidden(await get(`/stock-movements/${b3Movement}`, viewer), 'stock.view');
  });

  it('signed out → 401 on every route', async () => {
    const answers = await Promise.all([
      get('/stock-levels'),
      get('/stock-movements'),
      get(`/stock-movements/${b3Movement}`),
      get('/me/stock-usages'),
      get(`/products/picker?branch_id=${branches.B3}&purpose=usage`),
      post('/stock-levels/recompute', {}),
      patch(`/stock-levels/${branches.B3}/${products.POMADE}`, { low_stock_threshold: 6 }),
      keyed('/stock-usages', { product_id: products.SHAMPOO }, { cookie: '' }),
    ]);
    expect(answers.map((res) => res.status)).toStrictEqual(Array(8).fill(401));
  });
});

describe('add-stock-levels-usage · inventory · The writes need their code for the branch', () => {
  const threshold = { low_stock_threshold: 6 };

  it("Scenario: The threshold — Admin and the branch's Manager pass; another branch and a barber are 403 forbidden", async () => {
    reached(await patch(`/stock-levels/${branches.B3}/${products.POMADE}`, threshold, kyawZin));
    reached(await patch(`/stock-levels/${branches.B3}/${products.POMADE}`, threshold, hnin));
    const before = await written();
    forbidden(
      await patch(`/stock-levels/${branches.B1}/${products.POMADE}`, threshold, hnin),
      'stock.update',
    );
    forbidden(
      await patch(`/stock-levels/${branches.B3}/${products.POMADE}`, threshold, zaw),
      'stock.update',
    );
    forbidden(
      await patch(`/stock-levels/${branches.B3}/${products.POMADE}`, threshold, aung),
      'stock.update',
    );
    forbidden(
      await patch(`/stock-levels/${branches.B3}/${products.POMADE}`, threshold, viewer),
      'stock.update',
    );
    expect(await written()).toStrictEqual(before);
  });

  it('Scenario: The recompute — Ma Hnin without a branch passes; her own branch passes; B1 and a barber are 403', async () => {
    const before = await written();
    reached(await post('/stock-levels/recompute', {}, kyawZin));
    reached(await post('/stock-levels/recompute', {}, hnin));
    reached(await post('/stock-levels/recompute', { branch_id: branches.B3 }, hnin));
    reached(await post('/stock-levels/recompute', { branch_id: null }, hnin));
    forbidden(
      await post('/stock-levels/recompute', { branch_id: branches.B1 }, hnin),
      'stock.update',
    );
    forbidden(await post('/stock-levels/recompute', {}, aung), 'stock.update');
    forbidden(await post('/stock-levels/recompute', {}, viewer), 'stock.update');
    expect(await written()).toStrictEqual(before);
  });

  it("Scenario: The adjustment — Admin and the branch's Manager pass; another branch and a barber are 403 forbidden", async () => {
    const body = (branch: string) => ({
      branch_id: branch,
      product_id: products.SHAMPOO,
      quantity_delta: 5,
      reason_id: FIXTURE_IDS.stockAdjustmentReasons.ENTRY_ERROR,
    });
    reached(await keyed('/stock-adjustments', body(branches.B3), kyawZin));
    reached(await keyed('/stock-adjustments', body(branches.B3), hnin));
    const before = await written();
    forbidden(await keyed('/stock-adjustments', body(branches.B1), hnin), 'stock.adjust');
    forbidden(await keyed('/stock-adjustments', body(branches.B3), aung), 'stock.adjust');
    forbidden(await keyed('/stock-adjustments', body(branches.B3), viewer), 'stock.adjust');
    expect(await written()).toStrictEqual(before);
  });

  it("Scenario: The usage — Ko Aung's branch passes; B1 is 403 out_of_scope; no branch_id passes the guard", async () => {
    const body = { product_id: products.SHAMPOO };
    reached(await keyed('/stock-usages', { ...body, branch_id: branches.B3 }, aung));
    // No branch path on P6.STK.05 (design D2): a barber at branch scope who sends none is not refused.
    reached(await keyed('/stock-usages', body, aung));
    reached(await keyed('/stock-usages', { ...body, branch_id: null }, aung));
    reached(await keyed('/stock-usages', { ...body, branch_id: branches.B3 }, kyawZin));
    reached(await keyed('/stock-usages', { ...body, branch_id: branches.B3 }, hnin));
    const before = await written();
    for (const caller of [aung, hnin]) {
      const res = await keyed('/stock-usages', { ...body, branch_id: branches.B1 }, caller);
      expect(res.status).toBe(403);
      expect(res.body).toMatchObject({ code: 'out_of_scope' });
    }
    const other = await keyed('/stock-usages', { ...body, branch_id: branches.B3 }, zaw);
    expect(other.status).toBe(403);
    expect(other.body).toMatchObject({ code: 'out_of_scope' });
    forbidden(await keyed('/stock-usages', body, viewer), 'stock.usage');
    expect(await written()).toStrictEqual(before);
  });

  it('a usage without its Idempotency-Key is 400 idempotency_key_required for a holder, 403 for a non-holder', async () => {
    const body = { product_id: products.SHAMPOO };
    const holder = await post('/stock-usages', body, aung);
    expect(holder.status).toBe(400);
    expect(holder.body).toMatchObject({ code: 'idempotency_key_required' });
    forbidden(await post('/stock-usages', body, viewer), 'stock.usage');
  });

  it('the own-usage list and the picker are reached by a barber; the picker answers an empty list for another branch', async () => {
    reached(await get('/me/stock-usages', aung));
    reached(await get(`/products/picker?branch_id=${branches.B3}&purpose=usage`, aung));
    const other = await get(`/products/picker?branch_id=${branches.B1}&purpose=usage`, aung);
    expect(other.status).toBe(200);
    expect(other.body).toStrictEqual({ items: [] });
    expect((await get('/products/picker?branch_id=' + branches.B3, aung)).status).toBe(400);
  });
});
