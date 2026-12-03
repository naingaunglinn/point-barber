import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { clearShifts, scenarioOpeningStock } from './builders/stock.js';
import {
  type CountClient,
  NOW,
  type Callers,
  branches,
  countClient,
  products,
  signInPeople,
  unknownId,
  written,
} from './builders/counts.js';
import { UNKNOWN_ID } from './helpers/branches.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-stock-counts task 2.1 — the reach of the eight routes (P6-RULE-01 · API-PERM-02 / 03 · design D2 · CN7 ·
// CG-TEST-05): U Kyaw Zin, Ma Hnin, Ko Zaw and Ko Aung against Ma Hnin's count at B3, Ko Zaw's at B1 and the
// Admin's at B2. An allowed request reaches a handler that is not built yet (entry, add, review, post, cancel
// are answered by their handlers with a refusal that writes nothing: an unknown line 400, a product already on the
// count 409, an uncounted line 422, a blank cancel reason 400), so what these tests prove is the guard: the allowed
// pass, the others get the answer the spec names, and nothing is written either way.
let s: SeededApp;
let c: CountClient;
let who: Callers;
let b3 = '';
let b1 = '';
let b2 = '';
let before: Awaited<ReturnType<typeof written>>;

beforeAll(async () => {
  s = await seededApp(NOW);
  await clearShifts(s.prisma, '2026-10-05', NOW);
  await scenarioOpeningStock(s.prisma);
  c = countClient(s);
  who = await signInPeople(s);
  const start = async (branch: string, caller: Callers[keyof Callers]) => {
    const res = await c.post('/stock-counts', { branch_id: branch }, caller);
    expect(res.status).toBe(201);
    return (res.body as { id: string }).id;
  };
  b3 = await start(branches.B3, who.hnin);
  b1 = await start(branches.B1, who.zaw);
  b2 = await start(branches.B2, who.kyawZin);
  before = await written(s.prisma);
}, 60_000);
afterAll(() => s.close());

/** The guard let the request through: the handler of the later parts throws until then (500), never 401 / 403 / 404. */
const reached = (res: { status: number }) => expect([401, 403, 404]).not.toContain(res.status);
const item = (id: string = unknownId()) => ({ item_id: id, counted_quantity: 1 });

// [name, request, the code the refused callers are told they lack]
const countRoutes: [
  string,
  (id: string, caller: Callers[keyof Callers]) => ReturnType<CountClient['get']>,
][] = [
  ['enter', (id, who_) => c.patch(`/stock-counts/${id}/items`, { items: [item()] }, who_)],
  ['add', (id, who_) => c.post(`/stock-counts/${id}/items`, { product_id: products.POMADE }, who_)],
  ['review', (id, who_) => c.get(`/stock-counts/${id}/review`, who_)],
  ['post', (id, who_) => c.post(`/stock-counts/${id}/post`, {}, who_)],
  ['cancel', (id, who_) => c.post(`/stock-counts/${id}/cancel`, { reason: ' ' }, who_)],
];

describe('add-stock-counts · inventory · Count writes need stock.count for the count’s branch; reads need any stock code', () => {
  it('start: the Admin and the B3 manager pass at their branches; the B1 manager is refused at B3; the barber lacks the code', async () => {
    // The three starts of beforeAll are the 201s; a second one at each branch is the 409 of the one-in-progress rule.
    for (const [branch, caller] of [
      [branches.B3, who.hnin],
      [branches.B1, who.zaw],
      [branches.B2, who.kyawZin],
      [branches.B3, who.kyawZin],
    ] as const) {
      expect((await c.post('/stock-counts', { branch_id: branch }, caller)).status).toBe(409);
    }
    const other = await c.post('/stock-counts', { branch_id: branches.B3 }, who.zaw);
    expect([other.status, (other.body as { code: string }).code]).toStrictEqual([403, 'forbidden']);
    for (const person of ['aung', 'min', 'htet'] as const) {
      const res = await c.post('/stock-counts', { branch_id: branches.B3 }, who[person]);
      expect([res.status, res.body]).toMatchObject([
        403,
        { code: 'forbidden', context: { required: 'stock.count' } },
      ]);
    }
  });

  it.each(countRoutes)(
    '%s: the Admin and the B3 manager reach it; the B1 manager is refused at B3 (403 forbidden; 404 on the review); barbers lack stock.count',
    async (name, request) => {
      for (const person of ['kyawZin', 'hnin'] as const) reached(await request(b3, who[person]));
      const out = await request(b3, who.zaw);
      expect([out.status, (out.body as { code: string }).code]).toStrictEqual(
        name === 'review' ? [404, 'not_found'] : [403, 'forbidden'],
      );
      for (const person of ['aung', 'min', 'htet'] as const) {
        const res = await request(b3, who[person]);
        expect([res.status, res.body]).toMatchObject([
          403,
          { code: 'forbidden', context: { required: 'stock.count' } },
        ]);
      }
      // A count that does not exist: 404 for a caller who could count (the guard cannot name its branch).
      expect((await request(UNKNOWN_ID, who.kyawZin)).status).toBe(404);
      expect((await request('not-an-id', who.kyawZin)).status).toBe(404);
    },
  );

  it('the B1 manager reaches the routes of his own count', async () => {
    for (const [, request] of countRoutes) reached(await request(b1, who.zaw));
    expect((await c.get(`/stock-counts/${b1}`, who.zaw)).status).toBe(200);
  });

  it('the list and one count need any stock code: a barber reads the count of his branch', async () => {
    for (const person of ['kyawZin', 'hnin', 'zaw', 'aung', 'min', 'htet'] as const) {
      expect((await c.get('/stock-counts', who[person])).status).toBe(200);
    }
    for (const person of ['kyawZin', 'hnin', 'aung', 'min'] as const) {
      expect((await c.get(`/stock-counts/${b3}`, who[person])).status).toBe(200);
    }
  });

  it('a count outside the caller’s scope is 404 on a read: the B1 manager and the B1 barber do not see B3’s', async () => {
    for (const person of ['zaw', 'htet'] as const) {
      expect((await c.get(`/stock-counts/${b3}`, who[person])).status).toBe(404);
    }
    expect((await c.get(`/stock-counts/${b2}`, who.hnin)).status).toBe(404);
    expect((await c.get(`/stock-counts/${UNKNOWN_ID}`, who.kyawZin)).status).toBe(404);
    expect((await c.get('/stock-counts/not-an-id', who.kyawZin)).status).toBe(404);
  });

  it('every route needs a session', async () => {
    const answers = await Promise.all([
      c.get('/stock-counts'),
      c.post('/stock-counts', { branch_id: branches.B3 }),
      c.get(`/stock-counts/${b3}`),
      c.patch(`/stock-counts/${b3}/items`, { items: [item()] }),
      c.post(`/stock-counts/${b3}/items`, { product_id: products.POMADE }),
      c.get(`/stock-counts/${b3}/review`),
      c.post(`/stock-counts/${b3}/post`, {}),
      c.post(`/stock-counts/${b3}/cancel`, { reason: ' ' }),
    ]);
    expect(answers.map((res) => res.status)).toStrictEqual(Array(8).fill(401));
  });

  it('a refusal writes no count, line, movement, level or audit row', async () => {
    expect(await written(s.prisma)).toStrictEqual(before);
  });
});
