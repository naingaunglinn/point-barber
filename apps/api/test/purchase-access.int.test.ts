import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  type Callers,
  NOW,
  type PurchaseClient,
  b3Poster,
  branches,
  line,
  p1Body,
  p2Body,
  products,
  purchaseClient,
  signInPeople,
  written,
} from './builders/purchases.js';
import { clearShifts, scenarioOpeningStock } from './builders/stock.js';
import { UNKNOWN_ID } from './helpers/branches.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-purchases task 1.6 — the reach of the eight routes (P6-RULE-01 · API-PERM-02 / 03 / 06 · design D2 ·
// CG-TEST-05): U Kyaw Zin, Ma Hnin, Ko Zaw, Ko Aung and the B3 poster against P1 (B3, drafted by Ma Hnin) and P2
// (B1, B2, B3, drafted by U Kyaw Zin). An allowed request carries a body the service refuses after the guard (a
// stale token, a blank reason, a wrong total), so nothing is written either way. The two reads are built by part B:
// the guard is asserted, the handler answers 500 until then.
let s: SeededApp;
let c: PurchaseClient;
let who: Callers;
let poster: Awaited<ReturnType<typeof b3Poster>>;
let p1 = '';
let p2 = '';
let cancelled = '';
let before: Awaited<ReturnType<typeof written>>;

beforeAll(async () => {
  s = await seededApp(NOW);
  await clearShifts(s.prisma, '2026-10-05', NOW);
  await scenarioOpeningStock(s.prisma);
  c = purchaseClient(s);
  who = await signInPeople(s);
  poster = await b3Poster(s);
  p1 = ((await c.post('/purchases', p1Body(), who.hnin)).body as { id: string }).id;
  s.clock?.set(new Date('2026-10-05T11:00:00+06:30'));
  p2 = ((await c.post('/purchases', p2Body(), who.kyawZin)).body as { id: string }).id;
  cancelled = ((await c.post('/purchases', p1Body(), who.hnin)).body as { id: string }).id;
  await c.post(`/purchases/${cancelled}/cancel`, { reason: 'Entered twice' }, who.hnin);
  before = await written(s.prisma);
}, 60_000);
afterAll(() => s.close());

/** The guard let the request through: the reads are built by part B (tasks 4.2, 4.4), so their handlers throw until then. */
const reached = (res: { status: number }) => expect([401, 403, 404]).not.toContain(res.status);

const STALE = '2026-10-01T00:00:00+06:30';
const codeOf = (res: { body: unknown }) => (res.body as { code: string }).code;

describe('add-purchases · inventory · Purchase draft writes need the code at every line branch', () => {
  it('create: the creates of Ma Hnin (P1) and U Kyaw Zin (P2) passed in beforeAll; a line at B1 is out of scope for Ma Hnin; Ko Zaw is out of scope at B3; Ko Aung lacks purchase.create', async () => {
    const withB1 = p1Body({
      items: [...p1Body().items, line(branches.B1, products.POMADE, 2, 6_000)],
    });
    const hninB1 = await c.post('/purchases', withB1, who.hnin);
    expect([hninB1.status, codeOf(hninB1)]).toStrictEqual([403, 'out_of_scope']);
    const zawB3 = await c.post('/purchases', p1Body(), who.zaw);
    expect([zawB3.status, codeOf(zawB3)]).toStrictEqual([403, 'out_of_scope']);
    const aung = await c.post('/purchases', p1Body(), who.aung);
    expect([aung.status, aung.body]).toMatchObject([
      403,
      { code: 'forbidden', context: { required: 'purchase.create' } },
    ]);
    expect(await written(s.prisma)).toStrictEqual(before);
  });

  const writes: [
    string,
    (id: string, caller: Callers[keyof Callers]) => ReturnType<PurchaseClient['get']>,
    string,
    number,
  ][] = [
    [
      'edit',
      (id, caller) => c.patch(`/purchases/${id}`, { expected_updated_at: STALE }, caller),
      'purchase.update',
      409,
    ],
    [
      'replace lines',
      (id, caller) =>
        c.put(
          `/purchases/${id}/items`,
          { items: [line(branches.B3, products.POMADE, 1, 1)], expected_updated_at: STALE },
          caller,
        ),
      'purchase.update',
      409,
    ],
    [
      'send to admin',
      (id, caller) => c.post(`/purchases/${id}/request-post`, {}, caller),
      'purchase.update',
      409,
    ],
    [
      'cancel',
      (id, caller) => c.post(`/purchases/${id}/cancel`, { reason: ' ' }, caller),
      'purchase.delete',
      400,
    ],
  ];

  it.each(writes)(
    '%s: the guard passes the B3 manager on P1 and the Admin on P2; P2 is out of scope for Ma Hnin; barbers lack the code',
    async (name, request, required, allowed) => {
      // A CANCELLED purchase answers a send to admin with 409 and writes nothing: the guard is what is under test.
      const target = name === 'send to admin' ? cancelled : p1;
      expect((await request(target, who.hnin)).status).toBe(allowed);
      expect((await request(name === 'send to admin' ? cancelled : p2, who.kyawZin)).status).toBe(
        allowed,
      );
      const out = await request(p2, who.hnin);
      expect([out.status, codeOf(out)]).toStrictEqual([403, 'out_of_scope']);
      const zaw = await request(p1, who.zaw);
      expect([zaw.status, codeOf(zaw)]).toStrictEqual([403, 'out_of_scope']);
      const aung = await request(p1, who.aung);
      expect([aung.status, aung.body]).toMatchObject([
        403,
        { code: 'forbidden', context: { required } },
      ]);
      expect(await written(s.prisma)).toStrictEqual(before);
    },
  );

  it('a replace that moves a line to B1 is out of scope for Ma Hnin and leaves P1 unchanged', async () => {
    const res = await c.put(
      `/purchases/${p1}/items`,
      {
        items: [line(branches.B1, products.HAIR_COLOUR_BLACK, 5, 9_000)],
        expected_updated_at: STALE,
      },
      who.hnin,
    );
    expect([res.status, codeOf(res)]).toStrictEqual([403, 'out_of_scope']);
    expect(await written(s.prisma)).toStrictEqual(before);
  });

  it('an unknown purchase id is 404 for a holder and a malformed id too', async () => {
    expect(
      (await c.patch(`/purchases/${UNKNOWN_ID}`, { expected_updated_at: STALE }, who.kyawZin))
        .status,
    ).toBe(404);
    expect((await c.post('/purchases/not-an-id/cancel', { reason: 'x' }, who.kyawZin)).status).toBe(
      404,
    );
  });
});

describe('add-purchases · inventory · Posting needs purchase.post at every line branch', () => {
  const body = { expected_total_amount: 1, expected_updated_at: STALE };

  it('the manager cannot post: 403 forbidden with context.required purchase.post', async () => {
    const res = await c.post(`/purchases/${p1}/post`, body, who.hnin);
    expect([res.status, res.body]).toMatchObject([
      403,
      { code: 'forbidden', context: { required: 'purchase.post' } },
    ]);
  });

  it('a branch-scope poster is out of scope for the three-branch P2 and passes the guard on P1', async () => {
    const out = await c.post(`/purchases/${p2}/post`, body, poster);
    expect([out.status, codeOf(out)]).toStrictEqual([403, 'out_of_scope']);
    const ok = await c.post(`/purchases/${p1}/post`, body, poster);
    expect([ok.status, codeOf(ok)]).toStrictEqual([409, 'total_changed']);
    const admin = await c.post(`/purchases/${p1}/post`, body, who.kyawZin);
    expect([admin.status, codeOf(admin)]).toStrictEqual([409, 'total_changed']);
    expect(await written(s.prisma)).toStrictEqual(before);
  });
});

describe('add-purchases · inventory · Purchase reads need a purchase code at any line branch', () => {
  it('Ko Aung has no list and no purchase: 403 forbidden with context.required purchase.view', async () => {
    for (const path of ['/purchases', `/purchases/${p1}`]) {
      const res = await c.get(path, who.aung);
      expect([res.status, res.body]).toMatchObject([
        403,
        { code: 'forbidden', context: { required: 'purchase.view' } },
      ]);
    }
  });

  it('Ko Zaw reaches the list and P2 (a B1 line) and gets 404 for P1 (no line in scope)', async () => {
    reached(await c.get('/purchases', who.zaw));
    reached(await c.get(`/purchases/${p2}`, who.zaw));
    expect((await c.get(`/purchases/${p1}`, who.zaw)).status).toBe(404);
  });

  it('Ma Hnin reaches P1 and P2 (any line is enough), U Kyaw Zin both', async () => {
    reached(await c.get(`/purchases/${p1}`, who.hnin));
    reached(await c.get(`/purchases/${p2}`, who.hnin));
    reached(await c.get(`/purchases/${p2}`, who.kyawZin));
    expect((await c.get(`/purchases/${UNKNOWN_ID}`, who.kyawZin)).status).toBe(404);
  });
});
