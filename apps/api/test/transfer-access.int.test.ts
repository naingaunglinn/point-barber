import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { scenarioOpeningStock, clearShifts } from './builders/stock.js';
import { sentTransfer } from './builders/inventory.js';
import {
  type Callers,
  NOW,
  type TransferClient,
  branches,
  products,
  signInPeople,
  t1Body,
  t2Body,
  transferClient,
  written,
} from './builders/transfers.js';
import { UNKNOWN_ID } from './helpers/branches.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-stock-transfers task 1.6 — the reach of the nine routes (P6-RULE-01 · API-PERM-02 / 03 / 07 · design D2 ·
// CG-TEST-05): U Kyaw Zin, Ma Hnin, Ko Zaw, Ko Aung, Ko Min and Ko Htet against T1 (B1 → B3, Ko Aung, DRAFT), T2
// (B3 → B1, all staff, DRAFT) and a SENT B2 → B3 transfer. An allowed request carries a body the service refuses
// after the guard (a stale token, a blank reason, an unknown product), so nothing is written either way.
let s: SeededApp;
let c: TransferClient;
let who: Callers;
let t1 = '';
let t2 = '';
let sentB2B3 = '';
let before: Awaited<ReturnType<typeof written>>;

beforeAll(async () => {
  s = await seededApp(NOW);
  await clearShifts(s.prisma, '2026-10-05', NOW);
  await scenarioOpeningStock(s.prisma);
  c = transferClient(s);
  who = await signInPeople(s);
  t1 = ((await c.post('/stock-transfers', t1Body(), who.zaw)).body as { id: string }).id;
  t2 = ((await c.post('/stock-transfers', t2Body(), who.hnin)).body as { id: string }).id;
  sentB2B3 = (
    await sentTransfer(s.prisma, {
      from: branches.B2,
      to: branches.B3,
      items: [{ product: products.POMADE, quantity: 1 }],
    })
  ).transferId;
  before = await written(s.prisma);
}, 60_000);
afterAll(() => s.close());

/** The guard let the request through: send, receive and the lists are built by A3 / A4 (tasks 3.2, 3.4, 4.2, 4.4), so their handlers throw until then. */
const reached = (res: { status: number }) => expect([401, 403, 404]).not.toContain(res.status);

const STALE = '2026-10-01T00:00:00+06:30';
type Who = keyof Callers;
const unknownLine = { items: [{ product_id: UNKNOWN_ID, quantity_sent: 1 }] };

// [name, request, allowed callers, the status an allowed caller meets, required code for the rest]
const sendingRoutes: [
  string,
  (id: string, caller: Callers[Who]) => ReturnType<TransferClient['get']>,
  string,
  number | 'reached',
][] = [
  [
    'edit',
    (id, who_) => c.patch(`/stock-transfers/${id}`, { expected_updated_at: STALE }, who_),
    'transfer.update',
    409,
  ],
  [
    'replace lines',
    (id, who_) =>
      c.put(`/stock-transfers/${id}/items`, { ...unknownLine, expected_updated_at: STALE }, who_),
    'transfer.update',
    409,
  ],
  [
    'send',
    (id, who_) => c.post(`/stock-transfers/${id}/send`, { expected_updated_at: STALE }, who_),
    'transfer.send',
    'reached',
  ],
  [
    'cancel',
    (id, who_) => c.post(`/stock-transfers/${id}/cancel`, { reason: ' ' }, who_),
    'transfer.delete',
    400,
  ],
];

describe('add-stock-transfers · inventory · Draft writes, send and cancel need the code at the sending branch', () => {
  it.each(sendingRoutes)(
    '%s: the B1 manager and the Admin pass; the B3 manager is out of scope; barbers lack the code',
    async (_name, request, required, allowed) => {
      for (const person of ['kyawZin', 'zaw'] as const) {
        const res = await request(t1, who[person]);
        if (allowed === 'reached') reached(res);
        else expect(res.status).toBe(allowed);
      }
      const out = await request(t1, who.hnin);
      expect([out.status, (out.body as { code: string }).code]).toStrictEqual([
        403,
        'out_of_scope',
      ]);
      for (const person of ['aung', 'min', 'htet'] as const) {
        const res = await request(t1, who[person]);
        expect([res.status, res.body]).toMatchObject([
          403,
          { code: 'forbidden', context: { required } },
        ]);
      }
    },
  );

  it('create: the B1 manager and the Admin pass at B1; the B3 manager is out of scope; barbers lack transfer.create', async () => {
    const body = t1Body(unknownLine);
    for (const person of ['kyawZin', 'zaw'] as const) {
      expect((await c.post('/stock-transfers', body, who[person])).status).toBe(404);
    }
    const out = await c.post('/stock-transfers', body, who.hnin);
    expect([out.status, (out.body as { code: string }).code]).toStrictEqual([403, 'out_of_scope']);
    for (const person of ['aung', 'min', 'htet'] as const) {
      const res = await c.post('/stock-transfers', body, who[person]);
      expect([res.status, res.body]).toMatchObject([
        403,
        { code: 'forbidden', context: { required: 'transfer.create' } },
      ]);
    }
  });
});

describe('add-stock-transfers · inventory · The named receiver, the receiving branch’s staff or a transfer.receive holder receives', () => {
  const receive = (id: string, caller: Callers[Who]) =>
    c.post(
      `/stock-transfers/${id}/receive`,
      { items: [{ item_id: randomUUID(), quantity_received: 1 }] },
      caller,
    );

  it('T1 (Ko Aung): Ko Aung, Ma Hnin and the Admin reach it; Ko Zaw is out of scope; Ko Min and Ko Htet lack the code', async () => {
    for (const person of ['aung', 'hnin', 'kyawZin'] as const)
      reached(await receive(t1, who[person]));
    const out = await receive(t1, who.zaw);
    expect([out.status, (out.body as { code: string }).code]).toStrictEqual([403, 'out_of_scope']);
    for (const person of ['min', 'htet'] as const) {
      const res = await receive(t1, who[person]);
      expect([res.status, res.body]).toMatchObject([
        403,
        { code: 'forbidden', context: { required: 'transfer.receive' } },
      ]);
    }
  });

  it('T2 (all B1 staff): Ko Htet and Ko Zaw reach it; Ma Hnin holds the code for B3 only; Ko Aung is not B1 staff', async () => {
    for (const person of ['htet', 'zaw'] as const) reached(await receive(t2, who[person]));
    expect((await receive(t2, who.hnin)).status).toBe(403);
    expect((await receive(t2, who.aung)).status).toBe(403);
  });
});

describe('add-stock-transfers · inventory · The transfer reads need a transfer code at either branch', () => {
  it('the list: any transfer code passes, a barber gets 403 forbidden naming transfer.view', async () => {
    for (const person of ['kyawZin', 'hnin', 'zaw'] as const)
      reached(await c.get('/stock-transfers', who[person]));
    for (const person of ['aung', 'min', 'htet'] as const) {
      const res = await c.get('/stock-transfers', who[person]);
      expect([res.status, res.body]).toMatchObject([
        403,
        { code: 'forbidden', context: { required: 'transfer.view' } },
      ]);
    }
  });

  it('one transfer: either branch, or the receiver without a code; a transfer between two other branches is 404', async () => {
    for (const person of ['kyawZin', 'hnin', 'zaw', 'aung'] as const)
      expect((await c.get(`/stock-transfers/${t1}`, who[person])).status).toBe(200);
    for (const person of ['min', 'htet'] as const)
      expect((await c.get(`/stock-transfers/${t1}`, who[person])).status).toBe(403);
    expect((await c.get(`/stock-transfers/${sentB2B3}`, who.zaw)).status).toBe(404);
    for (const person of ['hnin', 'aung', 'min'] as const)
      expect((await c.get(`/stock-transfers/${sentB2B3}`, who[person])).status).toBe(200);
    expect((await c.get(`/stock-transfers/${UNKNOWN_ID}`, who.kyawZin)).status).toBe(404);
    expect((await c.get('/stock-transfers/not-an-id', who.kyawZin)).status).toBe(404);
  });

  it('the receiver’s own list needs no code, and every route needs a session', async () => {
    for (const person of ['kyawZin', 'hnin', 'zaw', 'aung', 'min', 'htet'] as const) {
      reached(await c.get('/me/stock-transfers', who[person]));
    }
    const answers = await Promise.all([
      c.get('/stock-transfers'),
      c.get('/me/stock-transfers'),
      c.get(`/stock-transfers/${t1}`),
      c.post('/stock-transfers', t1Body()),
      c.post(`/stock-transfers/${t1}/receive`, { items: [] }),
    ]);
    expect(answers.map((res) => res.status)).toStrictEqual([401, 401, 401, 401, 401]);
  });

  it('a refusal and a request the service refuses write nothing', async () => {
    expect(await written(s.prisma)).toStrictEqual(before);
  });
});
