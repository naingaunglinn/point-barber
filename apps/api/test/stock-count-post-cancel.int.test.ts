import { StockCountStatus } from '@point/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  type CountClient,
  NOW,
  type Callers,
  branches,
  cancelDirect,
  countClient,
  products,
  signInPeople,
  written,
} from './builders/counts.js';
import { clearShifts, scenarioOpeningStock } from './builders/stock.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-stock-counts task 4.3 — post by state and the stale stamp, and cancel (P6.CNT.07 · P6.CNT.08 · P6-RULE-12 ·
// API-IDEM-02 · API-IDEM-04 · API-DATA-11 · design D4 · D8 · D9 · spec "Posting is idempotent by state and checks
// the edit stamp" · "Cancel a count in progress"). Monday 05/Oct/2026 10:00 AM MMT; the opening stock B3 5 / 3 / 3.
// Every scenario makes its own count and ends it; a post moves Pomade by one, so each scenario reads the shelf first.
const at = (time: string) => new Date(`2026-10-05T${time}+06:30`);
const ZAWGYI = 'အမွတ္ ၃၊ စမ္းသပ္လမ္း';

let s: SeededApp;
let c: CountClient;
let who: Callers;

beforeAll(async () => {
  s = await seededApp(NOW);
  await clearShifts(s.prisma, '2026-10-05', NOW);
  await scenarioOpeningStock(s.prisma);
  c = countClient(s);
  who = await signInPeople(s);
}, 60_000);
afterAll(() => s.close());

interface Line {
  id: string;
  product: { id: string };
}
interface Count {
  id: string;
  status: number;
  items: (Line & { expected_quantity: number | null; counted_quantity: number | null })[];
  posted_at: string | null;
  cancelled_at: string | null;
  updated_at: string;
}

/** The B3 quantities now: Pomade, Hair colour black, Shampoo (a post moves them, so a scenario reads them). */
async function shelf(): Promise<number[]> {
  const rows = await s.prisma.branch_stock_levels.findMany({ where: { branch_id: branches.B3 } });
  return [products.POMADE, products.HAIR_COLOUR_BLACK, products.SHAMPOO].map(
    (product) => rows.find((row) => row.product_id === product)?.quantity_on_hand ?? 0,
  );
}

/** A count at B3 started at 10:00, entered at 10:20 with the shelf as it is but one Pomade short. */
async function readyCount(): Promise<Count> {
  const [pomade, colour, shampoo] = await shelf();
  s.clock?.set(NOW);
  const started = await c.post('/stock-counts', { branch_id: branches.B3 }, who.hnin);
  const count = started.body as Count;
  s.clock?.set(at('10:20:00'));
  const counted: Record<string, number> = {
    [products.POMADE]: (pomade ?? 0) - 1,
    [products.HAIR_COLOUR_BLACK]: colour ?? 0,
    [products.SHAMPOO]: shampoo ?? 0,
  };
  const res = await c.patch(
    `/stock-counts/${count.id}/items`,
    {
      items: count.items.map((line) => ({
        item_id: line.id,
        counted_quantity: counted[line.product.id],
      })),
    },
    who.hnin,
  );
  expect(res.status).toBe(200);
  return res.body as Count;
}
const post = (id: string, body: object = {}, caller = who.hnin) =>
  c.post(`/stock-counts/${id}/post`, body, caller);
const cancel = (id: string, body: object, caller = who.hnin) =>
  c.post(`/stock-counts/${id}/cancel`, body, caller);
const auditRows = (action: string, id: string) =>
  s.prisma.audit_events.findMany({ where: { action, entity_id: id } });
const movementsOf = (id: string) =>
  s.prisma.stock_movements.count({ where: { stock_count_items: { stock_count_id: id } } });
const problem = (res: { body: unknown }) => res.body as { code: string; context?: unknown };

describe('add-stock-counts · inventory · Posting is idempotent by state and checks the edit stamp', () => {
  it('Scenario: Post twice — 200 with the same posted_at, one movement, one audit row', async () => {
    const count = await readyCount();
    s.clock?.set(at('10:30:00'));
    const first = await post(count.id);
    expect(first.status).toBe(200);
    s.clock?.set(at('10:31:00'));
    const before = await written(s.prisma);
    const again = await post(count.id);
    expect(again.status).toBe(200);
    expect((again.body as Count).posted_at).toBe('2026-10-05T10:30:00.000+06:30');
    expect((again.body as Count).status).toBe(2);
    expect((again.body as { warnings: unknown[] }).warnings).toStrictEqual([]);
    expect(await movementsOf(count.id)).toBe(1);
    expect(await written(s.prisma)).toStrictEqual(before);
    expect(await auditRows('stock_count.post', count.id)).toHaveLength(1);
    // The repeat needs no fresh stamp: a stale one is not looked at once the count is posted.
    const stale = await post(count.id, { expected_updated_at: '2026-10-05T09:00:00.000+06:30' });
    expect(stale.status).toBe(200);
    expect(await movementsOf(count.id)).toBe(1);
  });

  it('Scenario: Someone entered after the review — 409 conflict, the count stays IN_PROGRESS; the fresh stamp posts', async () => {
    const count = await readyCount();
    expect(count.updated_at).toBe('2026-10-05T10:20:00.000+06:30');
    s.clock?.set(at('10:25:00'));
    const shampoo = count.items.find((line) => line.product.id === products.SHAMPOO);
    await c.patch(
      `/stock-counts/${count.id}/items`,
      { items: [{ item_id: shampoo?.id, counted_quantity: 3 }] },
      who.kyawZin,
    );
    s.clock?.set(at('10:30:00'));
    const before = await written(s.prisma);
    const stale = await post(count.id, { expected_updated_at: '2026-10-05T10:20:00.000+06:30' });
    expect([stale.status, problem(stale).code]).toStrictEqual([409, 'conflict']);
    expect(await written(s.prisma)).toStrictEqual(before);
    expect(
      (await s.prisma.stock_counts.findUniqueOrThrow({ where: { id: count.id } })).status,
    ).toBe(StockCountStatus.IN_PROGRESS);
    const fresh = await post(count.id, { expected_updated_at: '2026-10-05T10:25:00.000+06:30' });
    expect(fresh.status).toBe(200);
    await cancelDirect(s.prisma, branches.B3, NOW);
  });

  it('Scenario: Post a cancelled count — 409 invalid_transition with the status, nothing written', async () => {
    const count = await readyCount();
    await cancelDirect(s.prisma, branches.B3, at('10:25:00'));
    const before = await written(s.prisma);
    const res = await post(count.id);
    expect([res.status, problem(res)]).toMatchObject([
      409,
      { code: 'invalid_transition', context: { status: 0 } },
    ]);
    expect(await written(s.prisma)).toStrictEqual(before);
  });
});

describe('add-stock-counts · inventory · Cancel a count in progress', () => {
  it('Scenario: Started at the wrong branch — 200 CANCELLED at 10:15, lines kept with full values, no movement', async () => {
    const expected = await shelf();
    s.clock?.set(NOW);
    const started = (await c.post('/stock-counts', { branch_id: branches.B3 }, who.hnin))
      .body as Count;
    s.clock?.set(at('10:15:00'));
    const levels = (await written(s.prisma)).quantities;
    const res = await cancel(started.id, { reason: '  Started by mistake  ' });
    const body = res.body as Count;
    expect(res.status).toBe(200);
    expect(body).toMatchObject({ status: 0, cancelled_at: '2026-10-05T10:15:00.000+06:30' });
    expect(body.items.map((line) => line.expected_quantity)).toStrictEqual(expected);
    expect(await movementsOf(started.id)).toBe(0);
    expect((await written(s.prisma)).quantities).toStrictEqual(levels);
    expect(await s.prisma.stock_count_items.count({ where: { stock_count_id: started.id } })).toBe(
      3,
    );
    const rows = await auditRows('stock_count.cancel', started.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      reason: 'Started by mistake',
      branch_id: branches.B3,
      entity_type: 'stock_counts',
    });

    // Cancelling again: 200 with the current state, no new audit row, the stamp unchanged.
    s.clock?.set(at('10:16:00'));
    const again = await cancel(started.id, { reason: 'Again' });
    expect(again.status).toBe(200);
    expect((again.body as Count).cancelled_at).toBe('2026-10-05T10:15:00.000+06:30');
    expect(await auditRows('stock_count.cancel', started.id)).toHaveLength(1);
  });

  it('Scenario: No reason — 400 reason_required (not validation) and the count stays IN_PROGRESS', async () => {
    s.clock?.set(NOW);
    const started = (await c.post('/stock-counts', { branch_id: branches.B3 }, who.hnin))
      .body as Count;
    const before = await written(s.prisma);
    for (const reason of ['  ', '']) {
      const res = await cancel(started.id, { reason });
      expect([res.status, problem(res).code]).toStrictEqual([400, 'reason_required']);
    }
    const zawgyi = await cancel(started.id, { reason: ZAWGYI });
    expect(zawgyi.body).toMatchObject({ code: 'zawgyi_text', errors: [{ field: 'reason' }] });
    const long = await cancel(started.id, { reason: 'a'.repeat(1_001) });
    expect(long.body).toMatchObject({
      code: 'validation',
      errors: [{ field: 'reason', code: 'too_big' }],
    });
    expect(await written(s.prisma)).toStrictEqual(before);
    expect(
      (await s.prisma.stock_counts.findUniqueOrThrow({ where: { id: started.id } })).status,
    ).toBe(1);
    // 1,000 characters is the limit and is accepted.
    expect((await cancel(started.id, { reason: 'a'.repeat(1_000) })).status).toBe(200);
  });

  it('Scenario: A posted count is not cancelled — 409 invalid_transition with status 2, nothing changes', async () => {
    const count = await readyCount();
    s.clock?.set(at('10:30:00'));
    expect((await post(count.id)).status).toBe(200);
    const before = await written(s.prisma);
    const res = await cancel(count.id, { reason: 'Too late' });
    expect([res.status, problem(res)]).toMatchObject([
      409,
      { code: 'invalid_transition', context: { status: 2 } },
    ]);
    expect(await written(s.prisma)).toStrictEqual(before);
    expect(
      (await s.prisma.stock_counts.findUniqueOrThrow({ where: { id: count.id } })).cancelled_at,
    ).toBeNull();
  });

  it('after a cancel the branch is free: a new start is 201 (the cancelled count no longer blocks)', async () => {
    s.clock?.set(NOW);
    const first = (await c.post('/stock-counts', { branch_id: branches.B1 }, who.zaw))
      .body as Count;
    expect((await cancel(first.id, { reason: 'Wrong branch' }, who.zaw)).status).toBe(200);
    expect((await c.post('/stock-counts', { branch_id: branches.B1 }, who.zaw)).status).toBe(201);
  });
});
