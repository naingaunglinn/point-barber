import { PurchaseStatus, branchRoom } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { BackgroundTasks } from '../src/common/http/background-tasks.js';
import { DomainEvents } from '../src/common/events/domain-events.js';
import { Notifications } from '../src/modules/platform/notifications/notifications.js';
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

// add-purchases tasks 5.2 / 5.3 (part C) — spec "Send to admin notifies the purchase posters" and "Post tells the
// drafter and the branches" (P6.PUR.06 / 07 · Part 6 §11 · API-RT-01 / 02 · ADR-008 · owner RT-11 = B · PU12 ★ ·
// AD-NTF-03 · P8-RULE-02): the two notifications carry ids and counts only, a post sends one realtime event to the
// branch rooms of its lines, a refusal, a rollback and a repeat by state send nothing, and a throwing emit leaves
// the commit. Monday 05/Oct/2026, 10:00 AM MMT; the Admin is U Kyaw Zin, Ma Hnin drafts at B3.

const U = FIXTURE_IDS.users;
const SEND = 'stock.purchase_post_requested';
const POSTED = 'stock.purchase_posted';

type Json = Record<string, unknown> & { id: string; updated_at: string };

interface Seen {
  readonly name: string;
  readonly rooms: readonly string[] | undefined;
  readonly payload: Record<string, unknown>;
}

let s: SeededApp;
let c: PurchaseClient;
let who: Callers;
let background: BackgroundTasks;
const seen: Seen[] = [];

beforeAll(async () => {
  s = await seededApp(NOW);
  await clearShifts(s.prisma, '2026-10-05', NOW);
  await scenarioOpeningStock(s.prisma);
  await productPurchaseCategory(s.prisma);
  c = purchaseClient(s);
  who = await signInPeople(s);
  background = s.app.get(BackgroundTasks);
  s.app.get(DomainEvents).on(POSTED, (event) => {
    seen.push({
      name: event.name,
      rooms: event.rooms,
      payload: { ...event.payload },
    });
  });
}, 60_000);
afterAll(() => s.close());
afterEach(async () => {
  seen.length = 0;
  vi.restoreAllMocks();
  await background.drain();
});

const at = (instant: string) => s.clock?.set(new Date(instant));
const draft = async (body: object, caller = who.hnin): Promise<Json> =>
  (await c.post('/purchases', body, caller)).body as Json;
const rowsOf = async (code: string) => {
  await background.drain();
  return s.prisma.notifications.findMany({
    where: { notification_types: { code } },
    orderBy: { created_at: 'asc' },
  });
};
const total = (id: string, updated_at: string, amount: number, caller = who.kyawZin) =>
  c.post(
    `/purchases/${id}/post`,
    { expected_total_amount: amount, expected_updated_at: updated_at },
    caller,
  );

describe('add-purchases · notifications · send to admin', () => {
  it('Scenario: U Kyaw Zin is told — ids and counts only, the link to the purchase; a repeat tells again', async () => {
    at('2026-10-05T09:00:00+06:30');
    const p1 = await draft(p1Body());
    at('2026-10-05T09:15:00+06:30');
    const sent = await c.post(`/purchases/${p1.id}/request-post`, {}, who.hnin);
    expect(sent.status).toBe(200);
    const [first, ...rest] = await rowsOf(SEND);
    expect(rest).toHaveLength(0);
    expect(first?.user_id).toBe(U.E001);
    expect(first?.payload).toStrictEqual({
      purchase_id: p1.id,
      branch_ids: [branches.B3],
      line_count: 2,
    });
    expect(first?.link_path).toBe(`/stock/purchases/${p1.id}`);
    expect([first?.entity_type, first?.entity_id]).toStrictEqual(['purchases', p1.id]);
    // No amount, no supplier, product, branch or person name (PU12 ★).
    const text = JSON.stringify(first?.payload);
    for (const forbidden of ['85000', '85,000', 'Shwe Hla', 'INV-0042', 'Hnin']) {
      expect(text).not.toContain(forbidden);
    }
    // The poster who asked is not a recipient of his own request.
    expect((await rowsOf(SEND)).map((row) => row.user_id)).not.toContain(U.E002);

    at('2026-10-05T09:40:00+06:30');
    expect((await c.post(`/purchases/${p1.id}/request-post`, {}, who.hnin)).status).toBe(200);
    expect(await rowsOf(SEND)).toHaveLength(2);
  });

  it('Scenario: a refused send tells nobody', async () => {
    at('2026-10-05T09:00:00+06:30');
    const p1 = await draft(p1Body());
    const cancelled = await c.post(
      `/purchases/${p1.id}/cancel`,
      { reason: 'Entered twice' },
      who.hnin,
    );
    expect(cancelled.status).toBe(200);
    const before = (await rowsOf(SEND)).length;
    const refused = await c.post(`/purchases/${p1.id}/request-post`, {}, who.hnin);
    expect(refused.status).toBe(409);
    expect(await rowsOf(SEND)).toHaveLength(before);
  });
});

describe('add-purchases · notifications · post tells the drafter and the branches', () => {
  it('Scenario: Ma Hnin learns P1 was posted — one notification, one event to branch:<B3> with ids only', async () => {
    at('2026-10-05T09:00:00+06:30');
    const p1 = await draft(p1Body());
    at('2026-10-05T10:00:00+06:30');
    const posted = await total(p1.id, p1.updated_at, 85_000);
    expect(posted.status).toBe(200);
    const rows = await rowsOf(POSTED);
    expect(
      rows.filter((row) => (row.payload as { purchase_id?: string }).purchase_id === p1.id),
    ).toHaveLength(1);
    const mine = rows.find(
      (row) => (row.payload as { purchase_id?: string }).purchase_id === p1.id,
    );
    expect(mine?.user_id).toBe(U.E002);
    expect(mine?.payload).toStrictEqual({
      purchase_id: p1.id,
      branch_ids: [branches.B3],
      line_count: 2,
    });
    expect(mine?.link_path).toBe(`/stock/purchases/${p1.id}`);
    // U Kyaw Zin posted it: nothing for him.
    expect(rows.filter((row) => row.user_id === U.E001)).toHaveLength(0);
    // The event: rooms are top-level, the payload holds ids only (no amount, ADR-008 · RT-11 = B).
    const events = seen.filter((event) => event.payload.purchase_id === p1.id);
    expect(events).toHaveLength(1);
    expect(events[0]?.rooms).toStrictEqual([branchRoom(branches.B3)]);
    expect(events[0]?.payload).toStrictEqual({ purchase_id: p1.id, branch_ids: [branches.B3] });
  });

  it('Scenario: The Admin posts his own purchase — no notification, the event goes to B1, B2 and B3', async () => {
    // P2's purchase date is 10:30 AM: never in the future when it is made.
    at('2026-10-05T10:35:00+06:30');
    const p2 = await draft(p2Body(), who.kyawZin);
    const before = (await rowsOf(POSTED)).length;
    at('2026-10-05T10:45:00+06:30');
    const posted = await total(p2.id, p2.updated_at, 85_000);
    expect(posted.status).toBe(200);
    expect(await rowsOf(POSTED)).toHaveLength(before);
    const [event] = seen.filter((item) => item.payload.purchase_id === p2.id);
    expect([...(event?.rooms ?? [])].sort()).toStrictEqual(
      [branches.B1, branches.B2, branches.B3].map(branchRoom).sort(),
    );
    expect([...((event?.payload.branch_ids as string[] | undefined) ?? [])].sort()).toStrictEqual(
      [branches.B1, branches.B2, branches.B3].sort(),
    );
  });

  it('Scenario: nothing on a refusal, a rollback or a repeat by state', async () => {
    at('2026-10-05T09:00:00+06:30');
    const p1 = await draft(p1Body());
    at('2026-10-05T10:00:00+06:30');
    const rowsBefore = (await rowsOf(POSTED)).length;
    // A reviewed total that no longer holds: 409, nothing collected, nobody told.
    const refused = await total(p1.id, p1.updated_at, 90_000);
    expect(refused.status).toBe(409);
    expect(seen).toHaveLength(0);
    expect(await rowsOf(POSTED)).toHaveLength(rowsBefore);
    // The post, then the same post again: the second answers the current state and tells nobody.
    expect((await total(p1.id, p1.updated_at, 85_000)).status).toBe(200);
    await background.drain();
    const rowsAfter = (await rowsOf(POSTED)).length;
    const eventsAfter = seen.length;
    expect(rowsAfter).toBe(rowsBefore + 1);
    expect(eventsAfter).toBe(1);
    expect((await total(p1.id, p1.updated_at, 85_000)).status).toBe(200);
    expect(await rowsOf(POSTED)).toHaveLength(rowsAfter);
    expect(seen).toHaveLength(eventsAfter);
  });

  it('Scenario: a throwing emit leaves the commit — the purchase is POSTED, the answer is 200', async () => {
    at('2026-10-05T09:00:00+06:30');
    const p1 = await draft(p1Body());
    at('2026-10-05T10:00:00+06:30');
    vi.spyOn(s.app.get(Notifications), 'emit').mockRejectedValue(new Error('inbox is down'));
    const posted = await total(p1.id, p1.updated_at, 85_000);
    expect(posted.status).toBe(200);
    expect((posted.body as { status: number }).status).toBe(PurchaseStatus.POSTED);
    await background.drain();
    expect((await c.get(`/purchases/${p1.id}`, who.kyawZin)).status).toBe(200);
  });
});
