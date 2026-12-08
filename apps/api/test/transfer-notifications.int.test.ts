import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { TransactionRunner } from '../src/common/database/transaction-runner.js';
import { DomainEvents } from '../src/common/events/domain-events.js';
import { Notifications } from '../src/modules/platform/index.js';
import { NotificationTypesSync } from '../src/modules/platform/notifications/notification-types-sync.js';
import { clearShifts, scenarioOpeningStock } from './builders/stock.js';
import {
  type Callers,
  NOW,
  type TransferClient,
  branches,
  employees,
  signInPeople,
  t1Body,
  t2Body,
  transferClient,
} from './builders/transfers.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-stock-transfers tasks 5.2 and 5.3 — spec "Send announces the transfer to its receiver" and "Receive tells the
// creator and the sender, and a difference tells the admins" (Part 6 §11 · P8-RULE-02 · API-RT-01 / 02 / 03 · AD-NTF-03 ·
// owner D4 / F12 · RT-11 = B · design D10): the collected events with their rooms and ids-only payloads, the three
// notifications per rule, and a receive that stays committed when the notification cannot be made. Monday 05/Oct/2026;
// B3 Pomade 5, Hair colour black 3, Shampoo 3 · B1 Pomade 2. T1 = B1 → B3 for Ko Aung (Pomade 5), T2 = B3 → B1 for all
// of B1's staff (Shampoo 2).
const { users } = FIXTURE_IDS;

let s: SeededApp;
let c: TransferClient;
let who: Callers;

interface Captured {
  readonly payload: Readonly<Record<string, unknown>>;
  readonly rooms?: readonly string[];
}
const sentEvents: Captured[] = [];
const receivedEvents: Captured[] = [];
const notices: Captured[] = [];

beforeAll(async () => {
  s = await seededApp(NOW);
  await clearShifts(s.prisma, '2026-10-05', NOW);
  await scenarioOpeningStock(s.prisma);
  c = transferClient(s);
  who = await signInPeople(s);
  await s.app.get(TransactionRunner).run((tx) => s.app.get(NotificationTypesSync).run(tx));
  const events = s.app.get(DomainEvents);
  for (const [name, into] of [
    ['stock.transfer_sent', sentEvents],
    ['stock.transfer_received', receivedEvents],
    ['stock.transfer_sent_notice', notices],
    ['stock.transfer_received_notice', notices],
  ] as const) {
    events.on(name, (event) => {
      into.push({ payload: { ...event.payload }, rooms: event.rooms });
    });
  }
}, 60_000);
afterAll(() => s.close());

interface Dto {
  id: string;
  updated_at: string;
  items: { id: string }[];
}
const dto = (res: { body: unknown }) => res.body as Dto;
const clear = (): void => {
  for (const list of [sentEvents, receivedEvents, notices]) list.length = 0;
};
const at = (time: string) => s.clock?.set(new Date(`2026-10-05T${time}+06:30`));
const draft = async (body: object, caller = who.zaw) => {
  const res = await c.post('/stock-transfers', body, caller);
  expect(res.status).toBe(201);
  return dto(res);
};
const send = (t: Dto, caller = who.zaw, stamp = t.updated_at) =>
  c.post(`/stock-transfers/${t.id}/send`, { expected_updated_at: stamp }, caller);
const receive = (t: Dto, lines: [number, string?][], caller = who.aung) =>
  c.post(
    `/stock-transfers/${t.id}/receive`,
    {
      items: t.items.map((item, i) => ({
        item_id: item.id,
        quantity_received: lines[i]?.[0] ?? 0,
        difference_reason: lines[i]?.[1],
      })),
    },
    caller,
  );
const notificationsOf = (userId: string, code: string, transferId: string) =>
  s.prisma.notifications.findMany({
    where: { user_id: userId, entity_id: transferId, notification_types: { code } },
  });
const sorted = (rooms: readonly string[] | undefined): string[] => [...(rooms ?? [])].sort();

/** Domain events run as background tasks after the commit; wait until `done` holds, at most two seconds. */
async function waitFor(done: () => boolean | Promise<boolean>): Promise<void> {
  for (let tries = 0; tries < 200 && !(await done()); tries += 1) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 150));

let t1: Dto;
let t2: Dto;

describe('add-stock-transfers · inventory · Send announces the transfer to its receiver', () => {
  it('Scenario: Ko Aung is told — the event to both branches and to him, one notification for him and none for Ko Min', async () => {
    t1 = await draft(t1Body());
    at('10:00:00');
    clear();
    expect((await send(t1)).status).toBe(200);
    await waitFor(() => sentEvents.length >= 1);
    await waitFor(
      async () => (await notificationsOf(users.E004, 'stock.transfer_sent', t1.id)).length >= 1,
    );

    expect(sentEvents).toHaveLength(1);
    expect(sentEvents[0]?.payload).toStrictEqual({
      transfer_id: t1.id,
      from_branch_id: branches.B1,
      to_branch_id: branches.B3,
      receiver_type: 1,
      receiver_employee_id: employees.E004,
      line_count: 1,
    });
    expect(sorted(sentEvents[0]?.rooms)).toStrictEqual(
      [`branch:${branches.B1}`, `branch:${branches.B3}`, `user:${users.E004}`].sort(),
    );
    const rows = await notificationsOf(users.E004, 'stock.transfer_sent', t1.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      link_path: `/stock/transfers/${t1.id}`,
      payload: {
        transfer_id: t1.id,
        from_branch_id: branches.B1,
        to_branch_id: branches.B3,
        line_count: 1,
      },
    });
    // Ids and counts only — no product, branch, person or note (RT-11 = B).
    expect(JSON.stringify([sentEvents, rows[0]?.payload])).not.toMatch(
      /Pomade|Point|Ko Zaw|Ko Aung|For the weekend|note/,
    );
    await settle();
    expect(await notificationsOf(users.E005, 'stock.transfer_sent', t1.id)).toHaveLength(0);
    // The sender is not told of his own send.
    expect(await notificationsOf(users.E003, 'stock.transfer_sent', t1.id)).toHaveLength(0);
  });

  it('Scenario: Every B1 staff member is told — Ko Zaw, Ko Htet and U Kyaw Zin, and not Ma Hnin', async () => {
    t2 = await draft(t2Body(), who.hnin);
    at('10:10:00');
    clear();
    expect((await send(t2, who.hnin)).status).toBe(200);
    await waitFor(() => sentEvents.length >= 1);
    await waitFor(
      async () => (await notificationsOf(users.E006, 'stock.transfer_sent', t2.id)).length >= 1,
    );
    await settle();

    for (const userId of [users.E003, users.E006, users.E001]) {
      expect(await notificationsOf(userId, 'stock.transfer_sent', t2.id)).toHaveLength(1);
    }
    expect(await notificationsOf(users.E002, 'stock.transfer_sent', t2.id)).toHaveLength(0);
    expect(sentEvents[0]?.payload).toMatchObject({ receiver_type: 2, receiver_employee_id: null });
    expect(sorted(sentEvents[0]?.rooms)).toStrictEqual(
      [
        `branch:${branches.B3}`,
        `branch:${branches.B1}`,
        `user:${users.E001}`,
        `user:${users.E003}`,
        `user:${users.E006}`,
      ].sort(),
    );
  });

  it('Scenario: A refused or repeated send announces nothing — a stale send and a second send collect none', async () => {
    clear();
    const before = await s.prisma.notifications.count();
    const stale = await send(t1, who.zaw, '2026-10-01T00:00:00+06:30');
    expect(stale.status).toBe(200); // T1 is already SENT: a repeat by state answers 200 and writes nothing.
    await settle();
    expect(sentEvents).toHaveLength(0);
    expect(notices).toHaveLength(0);
    expect(await s.prisma.notifications.count()).toBe(before);
  });
});

describe('add-stock-transfers · inventory · Receive tells the creator and the sender', () => {
  it('Scenario: Ko Zaw learns T1 arrived short — one received notification, one difference for U Kyaw Zin, no reason in either', async () => {
    at('11:00:00');
    clear();
    const res = await receive(t1, [[4, 'One jar cracked on the way']]);
    expect(res.status).toBe(200);
    await waitFor(() => receivedEvents.length >= 1);
    await waitFor(
      async () =>
        (await notificationsOf(users.E001, 'stock.transfer_difference', t1.id)).length >= 1,
    );
    await settle();

    expect(receivedEvents).toHaveLength(1);
    expect(receivedEvents[0]?.payload).toStrictEqual({ transfer_id: t1.id, short: 1, over: 0 });
    expect(sorted(receivedEvents[0]?.rooms)).toStrictEqual(
      [`branch:${branches.B1}`, `branch:${branches.B3}`].sort(),
    );

    const received = await notificationsOf(users.E003, 'stock.transfer_received', t1.id);
    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({
      link_path: `/stock/transfers/${t1.id}`,
      payload: {
        transfer_id: t1.id,
        from_branch_id: branches.B1,
        to_branch_id: branches.B3,
        sent: 5,
        received: 4,
      },
    });
    const difference = await notificationsOf(users.E001, 'stock.transfer_difference', t1.id);
    expect(difference).toHaveLength(1);
    expect(difference[0]?.payload).toStrictEqual({
      transfer_id: t1.id,
      from_branch_id: branches.B1,
      to_branch_id: branches.B3,
      short: 1,
      over: 0,
    });
    expect(JSON.stringify([received[0]?.payload, difference[0]?.payload])).not.toMatch(
      /cracked|reason|Pomade|Point/,
    );
    // The receiver who acted is not told; Ma Hnin is neither creator nor sender nor a company-scope holder.
    expect(await notificationsOf(users.E004, 'stock.transfer_received', t1.id)).toHaveLength(0);
    expect(await notificationsOf(users.E002, 'stock.transfer_difference', t1.id)).toHaveLength(0);
  });

  it('Scenario: The same receive again announces nothing', async () => {
    clear();
    const before = await s.prisma.notifications.count();
    const res = await receive(t1, [[4, 'One jar cracked on the way']]);
    expect(res.status).toBe(200);
    await settle();
    expect(receivedEvents).toHaveLength(0);
    expect(await s.prisma.notifications.count()).toBe(before);
  });

  it('Scenario: Nothing differs — Ma Hnin (creator and sender of T2) gets the received notification and nobody a difference', async () => {
    at('11:30:00');
    clear();
    const differences = await s.prisma.notifications.count({
      where: { notification_types: { code: 'stock.transfer_difference' } },
    });
    const res = await receive(t2, [[2]], who.htet);
    expect(res.status).toBe(200);
    await waitFor(
      async () => (await notificationsOf(users.E002, 'stock.transfer_received', t2.id)).length >= 1,
    );
    await settle();
    expect(receivedEvents[0]?.payload).toStrictEqual({ transfer_id: t2.id, short: 0, over: 0 });
    const rows = await notificationsOf(users.E002, 'stock.transfer_received', t2.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.payload).toMatchObject({ sent: 2, received: 2 });
    expect(
      await s.prisma.notifications.count({
        where: { notification_types: { code: 'stock.transfer_difference' } },
      }),
    ).toBe(differences);
  });

  it('Scenario: A notification that cannot be made leaves the receive committed', async () => {
    const t3 = await draft(
      t1Body({ items: [{ product_id: FIXTURE_IDS.products.SHAMPOO, quantity_sent: 1 }] }),
    );
    at('12:00:00');
    expect((await send(t3)).status).toBe(200);
    await settle();
    const spy = vi
      .spyOn(s.app.get(Notifications), 'emit')
      .mockRejectedValue(new Error('the notification service is down'));
    try {
      const res = await receive(t3, [[1]]);
      expect(res.status).toBe(200);
      await waitFor(() => spy.mock.calls.length >= 1);
      expect(spy).toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
    const stored = await s.prisma.stock_transfers.findUniqueOrThrow({ where: { id: t3.id } });
    expect(stored.status).toBe(3);
  });
});
