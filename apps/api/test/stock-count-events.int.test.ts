import { StockCountStatus } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { DomainEvents } from '../src/common/events/domain-events.js';
import { TransactionRunner } from '../src/common/database/transaction-runner.js';
import { BackgroundTasks } from '../src/common/http/background-tasks.js';
import { NotificationTypesSync } from '../src/modules/platform/notifications/notification-types-sync.js';
import {
  type CountClient,
  NOW,
  type Callers,
  branches,
  cancelDirect,
  countClient,
  products,
  signInPeople,
} from './builders/counts.js';
import { clearShifts, scenarioOpeningStock } from './builders/stock.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-stock-counts task 5.2 — spec "Phones counting together stay in step" and "Admins are told when a posted count
// changed stock" (Part 6 §11 · API-RT-02 / 03 · P8-RULE-02 · owner D9 / F12 · RT-11 = B · design D12): the event
// `stock.count_updated` on the five writes with `rooms` `['branch:<id>']` and ids, the status and the progress only;
// none on a refusal or a skip; the notification `stock.count_posted` to the company-scope `stock.count` holders but
// the poster, only after a post that wrote a movement, with no name, note or reason in its payload. Monday
// 05/Oct/2026 10:00 AM MMT; the opening stock B3 Pomade 5, Hair colour black 3, Shampoo 3; B2 nothing.
const { users } = FIXTURE_IDS;

let s: SeededApp;
let c: CountClient;
let who: Callers;
const updated: { payload: Record<string, unknown>; rooms?: readonly string[] }[] = [];

beforeAll(async () => {
  s = await seededApp(NOW);
  await clearShifts(s.prisma, '2026-10-05', NOW);
  await scenarioOpeningStock(s.prisma);
  c = countClient(s);
  who = await signInPeople(s);
  await s.app.get(TransactionRunner).run((tx) => s.app.get(NotificationTypesSync).run(tx));
  s.app.get(DomainEvents).on('stock.count_updated', (event) => {
    updated.push({ payload: { ...event.payload }, rooms: event.rooms });
  });
}, 60_000);
afterAll(() => s.close());

interface Line {
  id: string;
  product: { id: string };
}
interface Count {
  id: string;
  items: Line[];
}

/** Domain events run as background tasks after the commit; poll for at most two seconds. */
async function waitFor(done: () => boolean): Promise<void> {
  for (let tries = 0; tries < 200 && !done(); tries += 1) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}
// The handlers of the events (the notification of a post) are background tasks: wait for them to finish, not for a
// fixed time (a loaded CI runner took longer than 150 ms, so the row was not there yet — the flake of #289 / #421).
const settle = () => s.app.get(BackgroundTasks).drain();
const notificationsOf = (userId: string) =>
  s.prisma.notifications.findMany({
    where: { user_id: userId, notification_types: { code: 'stock.count_posted' } },
    include: { notification_types: true },
  });
const enter = (count: Count, quantities: Record<string, number>, caller = who.hnin) =>
  c.patch(
    `/stock-counts/${count.id}/items`,
    {
      items: count.items.flatMap((line) =>
        quantities[line.product.id] === undefined
          ? []
          : [{ item_id: line.id, counted_quantity: quantities[line.product.id] }],
      ),
    },
    caller,
  );

describe('add-stock-counts · inventory · Phones counting together stay in step', () => {
  it('Scenario: A second phone sees the progress — one event per write, ids and progress only, to the branch room', async () => {
    updated.length = 0;
    const started = await c.post('/stock-counts', { branch_id: branches.B3 }, who.hnin);
    expect(started.status).toBe(201);
    const count = started.body as Count;
    await waitFor(() => updated.length >= 1);
    expect(updated).toStrictEqual([
      {
        payload: { count_id: count.id, status: 1, counted: 0, total: 3 },
        rooms: [`branch:${branches.B3}`],
      },
    ]);

    updated.length = 0;
    expect(
      (await enter(count, { [products.POMADE]: 4, [products.HAIR_COLOUR_BLACK]: 3 })).status,
    ).toBe(200);
    await waitFor(() => updated.length >= 1);
    expect(updated).toStrictEqual([
      {
        payload: { count_id: count.id, status: 1, counted: 2, total: 3 },
        rooms: [`branch:${branches.B3}`],
      },
    ]);
    // Nothing of the line, its expected quantity or a name travels with the event.
    expect(JSON.stringify(updated)).not.toMatch(/Pomade|expected|note|reason|quantity/);

    updated.length = 0;
    const added = await c.post(
      `/stock-counts/${count.id}/items`,
      { product_id: products.SHAMPOO },
      who.hnin,
    );
    // Shampoo is already a line of a whole-branch count: 409 `already_in_count`, so no event.
    expect(added.status).toBe(409);
    await settle();
    expect(updated).toStrictEqual([]);

    expect(
      (await c.post(`/stock-counts/${count.id}/cancel`, { reason: 'Test' }, who.hnin)).status,
    ).toBe(200);
    await waitFor(() => updated.length >= 1);
    expect(updated.map((event) => event.payload)).toStrictEqual([
      { count_id: count.id, status: 0, counted: 2, total: 3 },
    ]);
  });

  it('Scenario: Nothing on a refusal or a repeat — a closed count, a repeated cancel and a 403 collect none', async () => {
    const started = await c.post('/stock-counts', { branch_id: branches.B3 }, who.hnin);
    const count = started.body as Count;
    expect(
      (await c.post(`/stock-counts/${count.id}/cancel`, { reason: 'Test' }, who.hnin)).status,
    ).toBe(200);
    await settle();
    updated.length = 0;
    expect((await enter(count, { [products.POMADE]: 4 })).status).toBe(409);
    expect(
      (await c.post(`/stock-counts/${count.id}/cancel`, { reason: 'Again' }, who.hnin)).status,
    ).toBe(200);
    expect((await enter(count, { [products.POMADE]: 4 }, who.aung)).status).toBe(403);
    await settle();
    expect(updated).toStrictEqual([]);
  });

  it('the add and the post collect their event with the new progress', async () => {
    await cancelDirect(s.prisma, branches.B3, NOW);
    const started = await c.post(
      '/stock-counts',
      { branch_id: branches.B3, category_ids: [FIXTURE_IDS.productCategories.HAIR_CARE] },
      who.hnin,
    );
    const count = started.body as Count;
    updated.length = 0;
    const added = await c.post(
      `/stock-counts/${count.id}/items`,
      { product_id: products.POMADE, counted_quantity: 5 },
      who.hnin,
    );
    expect(added.status).toBe(200);
    await waitFor(() => updated.length >= 1);
    expect(updated.map((event) => event.payload)).toStrictEqual([
      { count_id: count.id, status: 1, counted: 1, total: 2 },
    ]);
    await cancelDirect(s.prisma, branches.B3, NOW);
  });
});

describe('add-stock-counts · inventory · Admins are told when a posted count changed stock', () => {
  const post = async (branch: string, quantities: Record<string, number>, caller = who.hnin) => {
    const started = await c.post('/stock-counts', { branch_id: branch }, caller);
    expect(started.status).toBe(201);
    const count = started.body as Count;
    expect((await enter(count, quantities, caller)).status).toBe(200);
    updated.length = 0;
    const res = await c.post(`/stock-counts/${count.id}/post`, {}, caller);
    expect(res.status).toBe(200);
    await settle();
    return count;
  };

  it('Scenario: Ma Hnin posts one difference — U Kyaw Zin gets one notification, Ma Hnin none, no name in it', async () => {
    await cancelDirect(s.prisma, branches.B3, NOW);
    const count = await post(branches.B3, {
      [products.POMADE]: 4,
      [products.HAIR_COLOUR_BLACK]: 3,
      [products.SHAMPOO]: 3,
    });
    const rows = await notificationsOf(users.E001);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      link_path: `/stock/counts/${count.id}`,
      payload: {
        count_id: count.id,
        branch_id: branches.B3,
        different: 1,
        short_quantity: 1,
        over_quantity: 0,
      },
    });
    expect(JSON.stringify(rows[0]?.payload)).not.toMatch(/Pomade|Point|Ma Hnin|note|reason/);
    expect(await notificationsOf(users.E002)).toHaveLength(0);
    // The post's own event reports the posted status.
    expect(updated.map((event) => event.payload)).toStrictEqual([
      { count_id: count.id, status: 2, counted: 3, total: 3 },
    ]);
  });

  it('Scenario: The admin posts himself — he is the actor and the only holder, so nobody is notified', async () => {
    const before = (await notificationsOf(users.E001)).length;
    await post(
      branches.B2,
      {
        [products.POMADE]: 4,
        [products.HAIR_COLOUR_BLACK]: 2,
        [products.SHAMPOO]: 2,
      },
      who.kyawZin,
    );
    expect(await notificationsOf(users.E001)).toHaveLength(before);
    expect(await notificationsOf(users.E002)).toHaveLength(0);
  });

  it('Scenario: No difference — a count whose lines all match notifies nobody', async () => {
    const before = (await notificationsOf(users.E001)).length;
    await post(branches.B3, {
      [products.POMADE]: 4,
      [products.HAIR_COLOUR_BLACK]: 3,
      [products.SHAMPOO]: 3,
    });
    expect(await notificationsOf(users.E001)).toHaveLength(before);
  });

  it('a repeated post notifies nobody again', async () => {
    const before = (await notificationsOf(users.E001)).length;
    const count = await post(branches.B3, {
      [products.POMADE]: 3,
      [products.HAIR_COLOUR_BLACK]: 3,
      [products.SHAMPOO]: 3,
    });
    expect(await notificationsOf(users.E001)).toHaveLength(before + 1);
    expect((await c.post(`/stock-counts/${count.id}/post`, {}, who.hnin)).status).toBe(200);
    await settle();
    expect(await notificationsOf(users.E001)).toHaveLength(before + 1);
  });

  it('a notification that cannot be made leaves the post committed', async () => {
    await s.prisma.notification_types.updateMany({
      where: { code: 'stock.count_posted' },
      data: { archived_at: new Date() },
    });
    const count = await post(branches.B3, {
      [products.POMADE]: 9,
      [products.HAIR_COLOUR_BLACK]: 3,
      [products.SHAMPOO]: 3,
    });
    expect(
      (await s.prisma.stock_counts.findUniqueOrThrow({ where: { id: count.id } })).status,
    ).toBe(StockCountStatus.POSTED);
    await s.prisma.notification_types.updateMany({
      where: { code: 'stock.count_posted' },
      data: { archived_at: null },
    });
  });
});
