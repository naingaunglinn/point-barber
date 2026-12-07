import { randomUUID } from 'node:crypto';

import { ScopeType } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { DomainEvents } from '../src/common/events/domain-events.js';
import { TransactionRunner } from '../src/common/database/transaction-runner.js';
import { PrismaService } from '../src/common/database/prisma.service.js';
import { ReconcileLevelsJob } from '../src/modules/inventory/stock/reconcile-levels-job.js';
import { StockNotifier } from '../src/modules/inventory/stock/stock-notifier.js';
import { NotificationTypesSync } from '../src/modules/platform/notifications/notification-types-sync.js';
import {
  clearShifts,
  corruptLevel,
  openAttendance,
  scenarioOpeningStock,
} from './builders/stock.js';
import { assignRole } from './helpers/roles.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-stock-levels-usage tasks 5.4, 5.5 and 5.6 — spec "Low stock is notified once per crossing and re-armed above
// the threshold", "Low-stock recipients are every company-scope holder and the branch's holders of `stock.view`", "A
// manual adjustment notifies the company's adjusters", "A nightly job compares the cached quantities with the
// ledger" and "Stock events carry ids, status and counts only" (P6-RULE-04 / 07 / 14 · P8-RULE-02 · API-RT-01 / 02 /
// 03 · owner D6 / D9 / F12 · RT-11 = B · design D6 · D11 · D12). Monday 05/Oct/2026 10:00 AM MMT; Ko Aung clocked in at
// B3 since 9:02 AM; opening stock B3 Pomade 5 (default threshold 3), Hair colour black 3 and Shampoo 3 (default 2),
// B1 Pomade 2. The tests run in order and share the database; the clock moves forward between the writes whose
// order or whose `occurrence` they assert. The company-scope "Stock watcher" is created last.
const { branches, products, employees, users, stockAdjustmentReasons } = FIXTURE_IDS;
const NOW = new Date('2026-10-05T10:00:00+06:30');
const at = (time: string): Date => new Date(`2026-10-05T${time}+06:30`);

let s: SeededApp;
let prisma: PrismaService;
let aung: { cookie: string };
let hnin: { cookie: string };
let kyawZin: { cookie: string };

interface Captured {
  readonly payload: Readonly<Record<string, unknown>>;
  readonly rooms?: readonly string[];
}
const changed: Captured[] = [];
const low: Captured[] = [];
const crossed: Captured[] = [];
const adjusted: Captured[] = [];

beforeAll(async () => {
  s = await seededApp(NOW);
  prisma = s.prisma;
  await clearShifts(prisma, '2026-10-05', NOW);
  await scenarioOpeningStock(prisma);
  await openAttendance(prisma, {
    employee: employees.E004,
    branch: branches.B3,
    since: at('09:02:00'),
  });
  await s.app.get(TransactionRunner).run((tx) => s.app.get(NotificationTypesSync).run(tx));
  const events = s.app.get(DomainEvents);
  for (const [name, into] of [
    ['stock.changed', changed],
    ['stock.low', low],
    ['stock.low_crossed', crossed],
    ['stock.adjusted', adjusted],
  ] as const) {
    events.on(name, (event) => {
      into.push({ payload: { ...event.payload }, rooms: event.rooms });
    });
  }
  [aung, hnin, kyawZin] = await Promise.all([s.signIn('E004'), s.signIn('E002'), s.signIn('E001')]);
}, 60_000);
afterAll(() => s.close());

/** Domain events run as background tasks after the commit; wait until `done` holds, at most two seconds. */
async function waitFor(done: () => boolean): Promise<void> {
  for (let tries = 0; tries < 200 && !done(); tries += 1) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 150));
const clear = (): void => {
  for (const list of [changed, low, crossed, adjusted]) list.length = 0;
};

const use = (caller: { cookie: string }, product: string, key: string = randomUUID()) =>
  s.http
    .post('/api/v1/stock-usages')
    .set('Cookie', caller.cookie)
    .set('Idempotency-Key', key)
    .send({ product_id: product });
const adjust = (
  caller: { cookie: string },
  body: { branch_id: string; product_id: string; quantity_delta: number; reason_id: string },
) =>
  s.http
    .post('/api/v1/stock-adjustments')
    .set('Cookie', caller.cookie)
    .set('Idempotency-Key', randomUUID())
    .send(body);
const level = (branch: string, product: string) =>
  prisma.branch_stock_levels.findFirstOrThrow({
    where: { branch_id: branch, product_id: product },
  });
const notificationsOf = (userId: string, code: string) =>
  prisma.notifications.findMany({
    where: { user_id: userId, notification_types: { code } },
    orderBy: { created_at: 'asc' },
  });
const countOf = async (userId: string, code: string): Promise<number> =>
  (await notificationsOf(userId, code)).length;
const sorted = (rooms: readonly string[] | undefined): string[] => [...(rooms ?? [])].sort();

describe('add-stock-levels-usage · inventory · Low stock is notified once per crossing', () => {
  it('Scenario: The first crossing — Shampoo at B3 3 → 2: the flag, the event to the branch and both recipients, one notification each', async () => {
    clear();
    const res = await use(aung, products.SHAMPOO);
    expect(res.status).toBe(201);
    await waitFor(() => low.length >= 1 && changed.length >= 1);
    await settle();

    expect((await level(branches.B3, products.SHAMPOO)).low_stock_notified_at).toStrictEqual(NOW);
    expect(low).toHaveLength(1);
    expect(low[0]?.payload).toStrictEqual({
      branch_id: branches.B3,
      product_id: products.SHAMPOO,
      quantity_on_hand: 2,
      threshold: 2,
    });
    expect(sorted(low[0]?.rooms)).toStrictEqual(
      [`branch:${branches.B3}`, `user:${users.E001}`, `user:${users.E002}`].sort(),
    );
    // Ids and counts only (RT-11 = B).
    expect(JSON.stringify(low)).not.toMatch(/Shampoo|Point|Ma Hnin|note|reason/);

    for (const userId of [users.E001, users.E002]) {
      const rows = await notificationsOf(userId, 'stock.low');
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        link_path: `/stock/levels?branch=${branches.B3}&product=${products.SHAMPOO}`,
        payload: {
          branch_id: branches.B3,
          product_id: products.SHAMPOO,
          quantity_on_hand: 2,
          threshold: 2,
        },
      });
      expect(JSON.stringify(rows[0]?.payload)).not.toMatch(/Shampoo|Point|Ma Hnin/);
    }
    // Ko Zaw is a manager at B1 only; Ko Aung has no `stock.view`.
    expect(await countOf(users.E003, 'stock.low')).toBe(0);
    expect(await countOf(users.E004, 'stock.low')).toBe(0);
  });

  it('Scenario: The usage announces the change — one stock.changed to the branch room with the source and the product ids', async () => {
    expect(changed).toHaveLength(1);
    expect(changed[0]).toStrictEqual({
      payload: { branch_id: branches.B3, product_ids: [products.SHAMPOO], source: 'usage' },
      rooms: [`branch:${branches.B3}`],
    });
  });

  it('Scenario: Staying low does not notify again — 2 → 1 at 10:15 AM adds no notification and no stock.low event', async () => {
    s.clock?.set(at('10:15:00'));
    clear();
    expect((await use(aung, products.SHAMPOO)).status).toBe(201);
    await waitFor(() => changed.length >= 1);
    await settle();
    expect(low).toHaveLength(0);
    expect(crossed).toHaveLength(0);
    expect(await countOf(users.E001, 'stock.low')).toBe(1);
    expect(await countOf(users.E002, 'stock.low')).toBe(1);
    expect((await level(branches.B3, products.SHAMPOO)).low_stock_notified_at).toStrictEqual(NOW);
  });

  it('Scenario: Going above re-arms, the next crossing notifies again — Ma Hnin is told of her own crossing', async () => {
    s.clock?.set(at('10:20:00'));
    expect(
      (
        await adjust(hnin, {
          branch_id: branches.B3,
          product_id: products.SHAMPOO,
          quantity_delta: 5,
          reason_id: stockAdjustmentReasons.ENTRY_ERROR,
        })
      ).status,
    ).toBe(201);
    expect((await level(branches.B3, products.SHAMPOO)).low_stock_notified_at).toBeNull();

    s.clock?.set(at('10:30:00'));
    clear();
    expect(
      (
        await adjust(hnin, {
          branch_id: branches.B3,
          product_id: products.SHAMPOO,
          quantity_delta: -4,
          reason_id: stockAdjustmentReasons.DAMAGED,
        })
      ).status,
    ).toBe(201);
    await waitFor(() => low.length >= 1);
    await settle();
    expect((await level(branches.B3, products.SHAMPOO)).low_stock_notified_at).toStrictEqual(
      at('10:30:00'),
    );
    // The actor is not removed: Ma Hnin crossed it herself and is told, as the admin is.
    expect(await countOf(users.E002, 'stock.low')).toBe(2);
    expect(await countOf(users.E001, 'stock.low')).toBe(2);
    expect(sorted(low[0]?.rooms)).toContain(`user:${users.E002}`);
  });

  it('Scenario: A retried handler never notifies twice for one crossing — the same event again adds nothing', async () => {
    const event = crossed.at(-1);
    expect(event).toBeDefined();
    const before = await countOf(users.E001, 'stock.low');
    await s.app.get(StockNotifier).onLow(event?.payload);
    expect(await countOf(users.E001, 'stock.low')).toBe(before);
  });

  it('Scenario: A threshold change is evaluated the same way — Pomade at B3 to 6 (5 ≤ 6) notifies once', async () => {
    s.clock?.set(at('10:40:00'));
    clear();
    // `expected_updated_at` is optional (P6.STK.02): omitted means no stale check.
    const res = await s.http
      .patch(`/api/v1/stock-levels/${branches.B3}/${products.POMADE}`)
      .set('Cookie', hnin.cookie)
      .send({ low_stock_threshold: 6 });
    expect(res.status).toBe(200);
    await waitFor(() => low.length >= 1);
    await settle();
    expect(low.map((event) => event.payload)).toStrictEqual([
      { branch_id: branches.B3, product_id: products.POMADE, quantity_on_hand: 5, threshold: 6 },
    ]);
    // A threshold change moves no quantity, so it announces no stock.changed.
    expect(changed).toHaveLength(0);
  });
});

describe('add-stock-levels-usage · inventory · A manual adjustment notifies the company’s adjusters', () => {
  it('Scenario: The manager adjusts, the admin is told — U Kyaw Zin one stock.adjusted linking the movement, Ma Hnin none', async () => {
    s.clock?.set(at('11:00:00'));
    clear();
    const res = await adjust(hnin, {
      branch_id: branches.B3,
      product_id: products.HAIR_COLOUR_BLACK,
      quantity_delta: -1,
      reason_id: stockAdjustmentReasons.DAMAGED,
    });
    expect(res.status).toBe(201);
    await waitFor(() => adjusted.length >= 1);
    await settle();

    const movementId: unknown = res.body.movement.id;
    // Ma Hnin's two adjustments of Shampoo above were announced too: this movement is told once.
    const rows = (await notificationsOf(users.E001, 'stock.adjusted')).filter(
      (row) => row.entity_id === movementId,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      link_path: `/stock/movements/${String(movementId)}`,
      payload: {
        movement_id: movementId,
        branch_id: branches.B3,
        product_id: products.HAIR_COLOUR_BLACK,
        quantity_delta: -1,
        reason_id: stockAdjustmentReasons.DAMAGED,
      },
    });
    expect(JSON.stringify(rows[0]?.payload)).not.toMatch(/Hair|Point|Ma Hnin|Damaged|note/);
    expect(await countOf(users.E002, 'stock.adjusted')).toBe(0);
    expect(await countOf(users.E001, 'stock.adjusted')).toBe(3);
    // The in-process event has no rooms, so no socket gets it.
    expect(adjusted[0]?.rooms).toBeUndefined();
  });

  it('Scenario: The admin adjusts — no stock.adjusted for U Kyaw Zin, and an adjustment of 4 at B2 makes no low stock', async () => {
    s.clock?.set(at('11:10:00'));
    const before = await countOf(users.E001, 'stock.adjusted');
    const res = await adjust(kyawZin, {
      branch_id: branches.B2,
      product_id: products.SHAMPOO,
      quantity_delta: 4,
      reason_id: stockAdjustmentReasons.ENTRY_ERROR,
    });
    expect(res.status).toBe(201);
    await settle();
    expect(await countOf(users.E001, 'stock.adjusted')).toBe(before);
    expect(await countOf(users.E002, 'stock.adjusted')).toBe(0);
  });
});

describe('add-stock-levels-usage · inventory · Stock events carry ids, status and counts only', () => {
  it('Scenario: A refused write announces nothing — an archived product, 422, no event and no notification', async () => {
    s.clock?.set(at('11:20:00'));
    clear();
    const before = await prisma.notifications.count();
    await prisma.products.update({ where: { id: products.POMADE }, data: { archived_at: NOW } });
    const res = await use(aung, products.POMADE);
    await prisma.products.update({ where: { id: products.POMADE }, data: { archived_at: null } });
    expect(res.status).toBe(422);
    await settle();
    expect([changed, low, crossed, adjusted].map((list) => list.length)).toStrictEqual([
      0, 0, 0, 0,
    ]);
    expect(await prisma.notifications.count()).toBe(before);
  });

  it('Scenario: A replay announces nothing again and leaves one audit row', async () => {
    s.clock?.set(at('11:30:00'));
    const key = randomUUID();
    clear();
    const first = await use(aung, products.POMADE, key);
    expect(first.status).toBe(201);
    await waitFor(() => changed.length >= 1);
    expect(changed).toHaveLength(1);

    clear();
    const replay = await use(aung, products.POMADE, key);
    expect(replay.status).toBe(200);
    expect(replay.headers['idempotent-replayed']).toBe('true');
    await settle();
    expect(changed).toHaveLength(0);
    expect(
      await prisma.audit_events.count({
        where: { action: 'stock.usage', entity_id: first.body.movement.id },
      }),
    ).toBe(1);
  });
});

describe('add-stock-levels-usage · inventory · A nightly job compares the cached quantities with the ledger', () => {
  const mismatchOf = (userId: string) => notificationsOf(userId, 'stock.level_mismatch');

  it('Scenario: All quantities agree — no mismatch and no notification', async () => {
    s.clock?.set(at('11:40:00'));
    const result = await s.app.get(ReconcileLevelsJob).run();
    expect(result.mismatches).toStrictEqual([]);
    await settle();
    expect(await mismatchOf(users.E001)).toHaveLength(0);
  });

  it('Scenario: A cache that drifted — one stock.level_mismatch for the admin with the count, nothing changed', async () => {
    const ledger = (await level(branches.B3, products.POMADE)).quantity_on_hand;
    await corruptLevel(prisma, { branch: branches.B3, product: products.POMADE, quantity: 7 });
    s.clock?.set(at('11:50:00'));
    const result = await s.app.get(ReconcileLevelsJob).run();
    expect(result.mismatches).toStrictEqual([
      {
        branch_id: branches.B3,
        product_id: products.POMADE,
        cached_quantity: 7,
        ledger_quantity: ledger,
      },
    ]);
    const rows = await mismatchOf(users.E001);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      link_path: '/stock/movements',
      payload: { count: 1, checked: result.checked },
    });
    expect(JSON.stringify(rows[0]?.payload)).not.toMatch(/Pomade|Point/);
    expect((await level(branches.B3, products.POMADE)).quantity_on_hand).toBe(7);
    expect(await mismatchOf(users.E002)).toHaveLength(0);
  });

  it('Scenario: A second run of the same night — no second notification; the next night notifies again', async () => {
    await s.app.get(ReconcileLevelsJob).run();
    expect(await mismatchOf(users.E001)).toHaveLength(1);
    s.clock?.set(new Date('2026-10-06T01:30:00+06:30'));
    await s.app.get(ReconcileLevelsJob).run();
    expect(await mismatchOf(users.E001)).toHaveLength(2);
  });
});

describe('add-stock-levels-usage · inventory · Low-stock recipients', () => {
  it('Scenario: A company-scope holder not assigned to the branch — Ko Zaw’s Stock watcher is told of a crossing at B2, Ma Hnin is not', async () => {
    await assignRole(prisma, {
      name: 'Stock watcher',
      employeeId: employees.E003,
      codes: ['stock.view'],
      scope: ScopeType.COMPANY,
    });
    s.clock?.set(new Date('2026-10-06T10:00:00+06:30'));
    clear();
    // Shampoo at B2 is 4 (the admin added 4 above); −3 leaves 1 ≤ 2.
    const res = await adjust(kyawZin, {
      branch_id: branches.B2,
      product_id: products.SHAMPOO,
      quantity_delta: -3,
      reason_id: stockAdjustmentReasons.DAMAGED,
    });
    expect(res.status).toBe(201);
    await waitFor(() => low.length >= 1);
    await settle();
    expect(sorted(low[0]?.rooms)).toStrictEqual(
      [`branch:${branches.B2}`, `user:${users.E001}`, `user:${users.E003}`].sort(),
    );
    for (let tries = 0; tries < 200 && (await countOf(users.E003, 'stock.low')) === 0; tries += 1) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    expect(await countOf(users.E003, 'stock.low')).toBe(1);
    // U Kyaw Zin crossed it himself and is told; Ma Hnin is B3 only; Ko Aung holds no `stock.view`.
    expect((await notificationsOf(users.E001, 'stock.low')).length).toBeGreaterThan(2);
    expect(
      (await notificationsOf(users.E002, 'stock.low')).every(
        (row) => !JSON.stringify(row.payload).includes(branches.B2),
      ),
    ).toBe(true);
    expect(await countOf(users.E004, 'stock.low')).toBe(0);
  });
});
