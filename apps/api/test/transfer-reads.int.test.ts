import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { sentTransfer } from './builders/inventory.js';
import { clearShifts, scenarioOpeningStock } from './builders/stock.js';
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
} from './builders/transfers.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-stock-transfers tasks 4.1 – 4.5 — the reads P6.TRF.01 / 02 / 04 (P6-RULE-01 · API-DATA-05 · API-PERM-03 · TR3 /
// TR4 / TR8 ★ · design D8) and the audit rows of every step (P6-RULE-15 · API-AUD-01). Monday 05/Oct/2026; T1 B1 → B3
// (Ko Aung), T2 B3 → B1 (all staff), a cancelled B1 → B2 draft, and a draft created at 00:30 MMT (04/Oct in UTC).
let s: SeededApp;
let c: TransferClient;
let who: Callers;

beforeAll(async () => {
  s = await seededApp(NOW);
  await clearShifts(s.prisma, '2026-10-05', NOW);
  await scenarioOpeningStock(s.prisma);
  c = transferClient(s);
  who = await signInPeople(s);
}, 60_000);
afterAll(() => s.close());

interface Item {
  id: string;
  status: number;
  line_count: number;
  quantity_sent: number;
  quantity_received: number | null;
  flags: string[];
  from_branch_id: string;
}
interface Page {
  items: Item[];
  next_cursor: string | null;
  total: number | null;
}
interface Dto {
  id: string;
  updated_at: string;
  items: { id: string }[];
  totals: object;
  can_receive: boolean;
  actions: object;
}
const at = (time: string) => s.clock?.set(new Date(`2026-10-05T${time}+06:30`));
const page = async (query: string, caller = who.kyawZin) => {
  const res = await c.get(`/stock-transfers${query}`, caller);
  expect(res.status).toBe(200);
  return res.body as Page;
};
const ids = (list: Page) => list.items.map((item) => item.id).sort();
const made = async (body: object, caller = who.zaw) =>
  (await c.post('/stock-transfers', body, caller)).body as Dto;
const detail = async (id: string, caller = who.kyawZin) =>
  (await c.get(`/stock-transfers/${id}`, caller)).body as Dto;

let t1: Dto;
let t2: Dto;
let cancelled: Dto;
let early: Dto;

describe('add-stock-transfers · inventory · Read one transfer with its totals and what the caller may do', () => {
  it('Scenario: Ko Zaw opens his draft — can_receive false and every action true; Ko Aung may not edit it', async () => {
    at('09:30:00');
    t1 = await made(t1Body());
    t2 = await made(t2Body(), who.hnin);
    cancelled = await made(
      t1Body({ to_branch_id: branches.B2, receiver_type: 2, receiver_employee_id: null }),
    );
    await c.post(`/stock-transfers/${cancelled.id}/cancel`, { reason: 'Wrong branch' }, who.zaw);
    at('00:30:00');
    early = await made(
      t2Body({ items: [{ product_id: products.HAIR_COLOUR_BLACK, quantity_sent: 1 }] }),
      who.hnin,
    );
    at('10:00:00');
    expect(await detail(t1.id, who.zaw)).toMatchObject({
      can_receive: false,
      actions: { can_edit: true, can_send: true, can_cancel: true },
    });
    expect(await detail(t1.id, who.aung)).toMatchObject({
      can_receive: false,
      actions: { can_edit: false, can_send: false, can_cancel: false },
    });
  });

  it('Scenario: Ko Aung opens T1 in transit — can_receive true, no actions, totals 5 / null / 0 / 0; the B3 manager may receive too', async () => {
    t1 = {
      ...t1,
      ...(
        await c.post(
          `/stock-transfers/${t1.id}/send`,
          { expected_updated_at: t1.updated_at },
          who.zaw,
        )
      ).body,
    };
    expect(await detail(t1.id, who.aung)).toMatchObject({
      can_receive: true,
      actions: { can_edit: false, can_send: false, can_cancel: false },
      totals: { sent: 5, received: null, short: 0, over: 0 },
    });
    expect((await detail(t1.id, who.hnin)).can_receive).toBe(true);
    expect((await detail(t1.id, who.zaw)).can_receive).toBe(false);
  });
});

describe('add-stock-transfers · inventory · The transfers list filters and pages', () => {
  it('Scenario: the default status is 1, 2, 3; a cancelled draft is listed only for status=0', async () => {
    expect(ids(await page(''))).toStrictEqual([t1.id, t2.id, early.id].sort());
    expect(ids(await page('?status=0'))).toStrictEqual([cancelled.id]);
    expect(ids(await page('?status=1&status=2'))).toStrictEqual([t1.id, t2.id, early.id].sort());
  });

  it('Scenario: in transit to B3 — T1 with quantity_sent 5, quantity_received null and the flag', async () => {
    const list = await page(`?branch_id=${branches.B3}&direction=in&flag=in_transit`);
    expect(list.items).toMatchObject([
      {
        id: t1.id,
        quantity_sent: 5,
        quantity_received: null,
        line_count: 1,
        flags: ['in_transit'],
        from_branch_id: branches.B1,
      },
    ]);
    expect(list.total).toBe(1);
  });

  it('Scenario: without a branch, direction applies to the caller’s scope (TR8 ★)', async () => {
    expect(ids(await page('?direction=out', who.zaw))).toStrictEqual([t1.id]);
    expect(ids(await page('?direction=in', who.zaw))).toStrictEqual([t2.id, early.id].sort());
    expect(ids(await page('', who.zaw))).toStrictEqual([t1.id, t2.id, early.id].sort());
    expect(ids(await page('?direction=in', who.hnin))).toStrictEqual([t1.id]);
  });

  it('Scenario: a branch outside the caller’s scope is an empty page, never an error', async () => {
    const res = await c.get(`/stock-transfers?branch_id=${branches.B2}`, who.zaw);
    expect([res.status, res.body]).toStrictEqual([200, { items: [], next_cursor: null, total: 0 }]);
  });

  it('Scenario: from / to compare the MMT business date of the latest step (TR4 ★) — 00:30 MMT is still 05/Oct', async () => {
    expect(ids(await page('?from=2026-10-06'))).toStrictEqual([]);
    expect(ids(await page('?to=2026-10-04'))).toStrictEqual([]);
    expect(ids(await page('?from=2026-10-05&to=2026-10-05'))).toContain(early.id);
    const bad = await c.get('/stock-transfers?from=2026-10-05&to=2026-10-04', who.kyawZin);
    expect(bad.body).toMatchObject({
      code: 'validation',
      errors: [{ field: 'to', code: 'end_before_start' }],
    });
  });

  it('Scenario: newest first with a cursor and the filtered total', async () => {
    const first = await page('?limit=2');
    expect(first.items).toHaveLength(2);
    expect(first.total).toBe(3);
    const second = await page(`?limit=2&cursor=${first.next_cursor ?? ''}`);
    expect(second.items).toHaveLength(1);
    expect(second.next_cursor).toBeNull();
    expect(new Set([...first.items, ...second.items].map((item) => item.id)).size).toBe(3);
  });

  it('Scenario: short and over receipts are flagged after the receive', async () => {
    at('14:30:00');
    const sent1 = await detail(t1.id);
    await c.post(
      `/stock-transfers/${t1.id}/receive`,
      {
        items: [
          {
            item_id: sent1.items[0]?.id,
            quantity_received: 4,
            difference_reason: 'One jar cracked on the way',
          },
        ],
      },
      who.aung,
    );
    at('10:05:00');
    await c.post(
      `/stock-transfers/${t2.id}/send`,
      { expected_updated_at: (await detail(t2.id)).updated_at },
      who.hnin,
    );
    at('16:00:00');
    const sent2 = await detail(t2.id);
    await c.post(
      `/stock-transfers/${t2.id}/receive`,
      {
        items: [
          {
            item_id: sent2.items[0]?.id,
            quantity_received: 3,
            difference_reason: 'One more bottle was packed',
          },
        ],
      },
      who.htet,
    );
    expect((await page('?flag=short')).items).toMatchObject([
      { id: t1.id, quantity_received: 4, flags: ['short'] },
    ]);
    expect((await page('?flag=over')).items).toMatchObject([
      { id: t2.id, quantity_received: 3, flags: ['over'] },
    ]);
    expect(ids(await page('?flag=in_transit'))).toStrictEqual([]);
  });
});

describe('add-stock-transfers · inventory · The receiver reads the transfers they may receive without a code', () => {
  it('Scenario: Ko Aung’s list holds only SENT by default; status picks others; Ko Min is not the receiver of T1', async () => {
    const draftForAung = await made(
      t1Body({ items: [{ product_id: products.POMADE, quantity_sent: 1 }] }),
    );
    const sent = await c.post(
      `/stock-transfers/${draftForAung.id}/send`,
      { expected_updated_at: draftForAung.updated_at },
      who.zaw,
    );
    expect(sent.status).toBe(200);
    const mine = (await c.get('/me/stock-transfers', who.aung)).body as { items: Item[] };
    expect(mine.items).toMatchObject([
      {
        id: draftForAung.id,
        from_branch_id: branches.B1,
        line_count: 1,
        quantity_sent: 1,
        flags: ['in_transit'],
      },
    ]);
    const received = (await c.get('/me/stock-transfers?status=3', who.aung)).body as {
      items: Item[];
    };
    expect(received.items.map((item) => item.id)).toStrictEqual([t1.id]);
    expect(
      ((await c.get('/me/stock-transfers', who.min)).body as { items: Item[] }).items,
    ).toStrictEqual([]);
  });

  it('Scenario: branch staff see a BRANCH_STAFF transfer; the list is capped at 200, newest sent first (TR3 ★)', async () => {
    const base = new Date('2026-10-05T09:00:00+06:30').getTime();
    const stamped = [];
    for (let i = 0; i < 201; i += 1) {
      stamped.push(
        await sentTransfer(s.prisma, {
          from: branches.B2,
          to: branches.B3,
          items: [{ product: products.POMADE, quantity: 1 }],
          at: new Date(base + i * 1000),
        }),
      );
    }
    const mine = ((await c.get('/me/stock-transfers', who.min)).body as { items: Item[] }).items;
    expect(mine).toHaveLength(200);
    expect(mine[0]?.id).toBe(stamped[200]?.transferId);
    expect(mine.map((item) => item.id)).not.toContain(stamped[0]?.transferId);
    expect(
      ((await c.get('/me/stock-transfers', who.htet)).body as { items: Item[] }).items,
    ).toStrictEqual([]);
  }, 60_000);
});

describe('add-stock-transfers · inventory · Every transfer step leaves one audit row', () => {
  it('Scenario: T1 has create, send and receive rows — branch B1, B1, B3 — and a refusal adds none', async () => {
    const rows = await s.prisma.audit_events.findMany({
      where: { entity_id: t1.id },
      orderBy: { occurred_at: 'asc' },
    });
    expect(rows.map((row) => [row.action, row.entity_type, row.branch_id])).toStrictEqual([
      ['transfer.create', 'stock_transfers', branches.B1],
      ['transfer.send', 'stock_transfers', branches.B1],
      ['transfer.receive', 'stock_transfers', branches.B3],
    ]);
    const refused = await c.post(
      `/stock-transfers/${t1.id}/cancel`,
      { reason: 'Too late' },
      who.zaw,
    );
    expect(refused.status).toBe(409);
    expect(await s.prisma.audit_events.count({ where: { entity_id: t1.id } })).toBe(3);
  });
});
