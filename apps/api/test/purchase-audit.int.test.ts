import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  type Callers,
  NOW,
  type PurchaseClient,
  branches,
  p1Body,
  p2Body,
  productPurchaseCategory,
  purchaseClient,
  signInPeople,
} from './builders/purchases.js';
import { clearShifts, scenarioOpeningStock } from './builders/stock.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-purchases task 4.7 — one audit row per purchase step (P6-RULE-15 · API-AUD-01 · D-AUD-01 · owner F10): the
// action, `entity_type` `purchases`, `entity_id`, and `branch_id` = the lines' branch when they share one, else null.
// A refusal, a write that changes nothing and a repeat by state write none; a repeated send to admin writes one each
// time. Rows are read by `entity_id` (`audit_events` is append-only — D-DAT-05). Clock 05/Oct/2026, moved as named.

let s: SeededApp;
let c: PurchaseClient;
let who: Callers;

const at = (instant: string) => s.clock?.set(new Date(instant));
const rows = async (id: string) =>
  (
    await s.prisma.audit_events.findMany({
      where: { entity_id: id },
      orderBy: [{ occurred_at: 'asc' }, { id: 'asc' }],
    })
  ).map((row) => [row.action, row.entity_type, row.branch_id] as const);

interface Created {
  id: string;
  updated_at: string;
  total_amount: number;
}

beforeAll(async () => {
  s = await seededApp(NOW);
  await clearShifts(s.prisma, '2026-10-05', NOW);
  await scenarioOpeningStock(s.prisma);
  await productPurchaseCategory(s.prisma);
  c = purchaseClient(s);
  who = await signInPeople(s);
}, 60_000);
afterAll(() => s.close());

describe('add-purchases · inventory · Every purchase step leaves one audit row', () => {
  it('P1 at B3: create, update, two sends to admin, post — one row each; refusals, no-ops and repeats none', async () => {
    at('2026-10-05T09:00:00+06:30');
    const p1 = (await c.post('/purchases', p1Body(), who.hnin)).body as Created;
    expect(await rows(p1.id)).toStrictEqual([['purchase.create', 'purchases', branches.B3]]);

    // A body that changes nothing: 200 and no row.
    at('2026-10-05T09:05:00+06:30');
    const same = await c.patch(
      `/purchases/${p1.id}`,
      { invoice_reference: 'INV-0042', expected_updated_at: p1.updated_at },
      who.hnin,
    );
    expect(same.status).toBe(200);
    expect(await rows(p1.id)).toHaveLength(1);

    // Two sends to admin: one row each.
    at('2026-10-05T09:15:00+06:30');
    await c.post(`/purchases/${p1.id}/request-post`, {}, who.hnin);
    at('2026-10-05T09:40:00+06:30');
    await c.post(`/purchases/${p1.id}/request-post`, {}, who.hnin);
    expect((await rows(p1.id)).map(([action]) => action)).toStrictEqual([
      'purchase.create',
      'purchase.request_post',
      'purchase.request_post',
    ]);

    // Refusals write nothing: a wrong reviewed total (409), Ma Hnin posting (403).
    const before = (await rows(p1.id)).length;
    at('2026-10-05T09:50:00+06:30');
    const wrongTotal = await c.post(
      `/purchases/${p1.id}/post`,
      { expected_total_amount: 1, expected_updated_at: p1.updated_at },
      who.kyawZin,
    );
    expect([wrongTotal.status, (wrongTotal.body as { code: string }).code]).toStrictEqual([
      409,
      'total_changed',
    ]);
    const forbidden = await c.post(
      `/purchases/${p1.id}/post`,
      { expected_total_amount: 85_000, expected_updated_at: p1.updated_at },
      who.hnin,
    );
    expect(forbidden.status).toBe(403);
    expect(await rows(p1.id)).toHaveLength(before);

    // Post at 10:00 AM: one `purchase.post` at B3; the repeat is 200 and writes none.
    at('2026-10-05T10:00:00+06:30');
    const post = { expected_total_amount: 85_000, expected_updated_at: p1.updated_at };
    expect((await c.post(`/purchases/${p1.id}/post`, post, who.kyawZin)).status).toBe(200);
    expect((await c.post(`/purchases/${p1.id}/post`, post, who.kyawZin)).status).toBe(200);
    expect((await rows(p1.id)).slice(before)).toStrictEqual([
      ['purchase.post', 'purchases', branches.B3],
    ]);

    // A posted purchase is never changed: 409, no row.
    const edit = await c.patch(
      `/purchases/${p1.id}`,
      { notes: 'late', expected_updated_at: p1.updated_at },
      who.kyawZin,
    );
    expect(edit.status).toBe(409);
    expect(await rows(p1.id)).toHaveLength(before + 1);
  });

  it('P2 over three branches: the create and the post rows have no branch; a cancel is one row, its repeat none', async () => {
    at('2026-10-05T10:30:00+06:30');
    const p2 = (await c.post('/purchases', p2Body(), who.kyawZin)).body as Created;
    expect(await rows(p2.id)).toStrictEqual([['purchase.create', 'purchases', null]]);
    at('2026-10-05T11:00:00+06:30');
    await c.post(
      `/purchases/${p2.id}/post`,
      { expected_total_amount: 85_000, expected_updated_at: p2.updated_at },
      who.kyawZin,
    );
    expect((await rows(p2.id)).at(-1)).toStrictEqual(['purchase.post', 'purchases', null]);

    at('2026-10-05T11:10:00+06:30');
    const copy = (await c.post('/purchases', p1Body(), who.hnin)).body as Created;
    // The cancel happens later than the create, so `occurred_at` orders the two rows (not the random id).
    at('2026-10-05T11:20:00+06:30');
    const cancel = () =>
      c.post(`/purchases/${copy.id}/cancel`, { reason: 'Entered twice' }, who.hnin);
    expect((await cancel()).status).toBe(200);
    expect((await cancel()).status).toBe(200);
    expect(await rows(copy.id)).toStrictEqual([
      ['purchase.create', 'purchases', branches.B3],
      ['purchase.cancel', 'purchases', branches.B3],
    ]);
    // The reason is in the row.
    const row = await s.prisma.audit_events.findFirstOrThrow({
      where: { entity_id: copy.id, action: 'purchase.cancel' },
    });
    expect(row.reason).toBe('Entered twice');
  });
});
