import { randomUUID } from 'node:crypto';

import { FIXTURE_IDS } from '@point/shared/testing';
import type { Test } from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { Tx } from '../src/common/database/transaction-runner.js';
import {
  type CountClient,
  NOW,
  type Callers,
  branches,
  countClient,
  products,
  signInPeople,
} from './builders/counts.js';
import { clearShifts, openAttendance, scenarioOpeningStock } from './builders/stock.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-stock-counts task 4.4 — the lock order of a count write and a usage (P6-RULE-02 · P6-RULE-12 · API-IDEM-06 ·
// R1-8 · R2-11 · CG-DB-06 · design D4 · spec "Movements after the start stay as recorded" · "Count writes lock the
// count first and the stock levels last"): the usage during a count, an entry against a post, a post against a
// usage of the same product, and a soak of entries, posts and usages on two branches. A deadlock would answer 500
// (SQLSTATE 40P01), so every answer is below 500 and the cache of every level equals the sum of its movements.
// Monday 05/Oct/2026 10:00 AM MMT; Ko Aung clocked in at B3 since 9:02 AM, Ko Htet at B1 since 9:05 AM.
const { employees } = FIXTURE_IDS;
const at = (time: string) => new Date(`2026-10-05T${time}+06:30`);

let s: SeededApp;
let c: CountClient;
let who: Callers;

beforeAll(async () => {
  s = await seededApp(NOW);
  await clearShifts(s.prisma, '2026-10-05', NOW);
  await scenarioOpeningStock(s.prisma);
  await openAttendance(s.prisma, {
    employee: employees.E004,
    branch: branches.B3,
    since: at('09:02:00'),
  });
  await openAttendance(s.prisma, {
    employee: employees.E006,
    branch: branches.B1,
    since: at('09:05:00'),
  });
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
  items: Line[];
  warnings?: { code: string; params: Record<string, number | string> }[];
}

const startCount = async (branch: string, caller = who.hnin): Promise<Count> => {
  s.clock?.set(NOW);
  const res = await c.post('/stock-counts', { branch_id: branch }, caller);
  expect(res.status).toBe(201);
  return res.body as Count;
};
const enter = (count: Count, entered: Record<string, number>, caller = who.hnin) =>
  c.patch(
    `/stock-counts/${count.id}/items`,
    {
      items: count.items.flatMap((line) => {
        const quantity = entered[line.product.id];
        return quantity === undefined ? [] : [{ item_id: line.id, counted_quantity: quantity }];
      }),
    },
    caller,
  );
const post = (count: Count, caller = who.hnin) =>
  c.post(`/stock-counts/${count.id}/post`, {}, caller);
const usage = (product: string, caller: { cookie: string }) =>
  s.http
    .post('/api/v1/stock-usages')
    .set('Cookie', caller.cookie)
    .set('Idempotency-Key', randomUUID())
    .send({ product_id: product });
const quantity = async (branch: string, product: string) =>
  (
    await s.prisma.branch_stock_levels.findFirstOrThrow({
      where: { branch_id: branch, product_id: product },
    })
  ).quantity_on_hand;
/** Runs a request now and keeps its answer (supertest sends on `then`). */
const run = (request: Test) => request.then((res) => res);

/** Every level row whose cache differs from the sum of its movements. */
async function drift(): Promise<string[]> {
  const rows = await s.prisma.$queryRaw<{ branch_id: string; product_id: string }[]>`
    SELECT l.branch_id::text AS branch_id, l.product_id::text AS product_id
    FROM branch_stock_levels l
    WHERE l.quantity_on_hand <> COALESCE((SELECT SUM(m.quantity_delta) FROM stock_movements m
                                          WHERE m.branch_id = l.branch_id AND m.product_id = l.product_id), 0)`;
  return rows.map((row) => `${row.branch_id}/${row.product_id}`);
}

/**
 * A transaction that takes a row lock with `lock` and keeps it until `held` resolves. `locked` resolves once the
 * lock is taken, so the test never sends a request before the holder has the row.
 */
function holdRow(lock: (tx: Tx) => Promise<void>, held: Promise<void>) {
  let taken = (): void => undefined;
  let failed: (reason: unknown) => void = () => undefined;
  const locked = new Promise<void>((resolve, reject) => {
    taken = resolve;
    failed = reject;
  });
  const holding = s.prisma.$transaction(async (tx) => {
    await lock(tx);
    taken();
    await held;
  });
  holding.catch(failed);
  return { holding, locked };
}

/** Waits until `n` backends wait for a lock — the requests are queued behind the lock the test holds. */
async function waiters(n: number): Promise<void> {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const [row] = await s.prisma.$queryRaw<{ n: number }[]>`
      SELECT count(*)::int AS n FROM pg_stat_activity
      WHERE datname = current_database() AND wait_event_type = 'Lock'`;
    if ((row?.n ?? 0) >= n) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`fewer than ${n} requests waited for a lock`);
}

describe('add-stock-counts · inventory · Movements after the start stay as recorded', () => {
  it('Scenario: A bottle used during the count — Shampoo −1 at the post, level 1, low_stock', async () => {
    const count = await startCount(branches.B3);
    // Ko Aung records one Shampoo used at 10:10 (3 → 2).
    s.clock?.set(at('10:10:00'));
    expect((await usage(products.SHAMPOO, await s.signIn('E004'))).status).toBe(201);
    expect(await quantity(branches.B3, products.SHAMPOO)).toBe(2);
    s.clock?.set(at('10:20:00'));
    const entered = await enter(count, {
      [products.POMADE]: 5,
      [products.HAIR_COLOUR_BLACK]: 3,
      [products.SHAMPOO]: 2,
    });
    expect(entered.status).toBe(200);
    s.clock?.set(at('10:30:00'));
    const res = await post(count);
    expect(res.status).toBe(200);
    // Counted 2 against the snapshot 3 → −1, on the level 2 the usage left → 1.
    const movement = await s.prisma.stock_movements.findMany({
      where: { stock_count_items: { stock_count_id: count.id } },
    });
    expect(movement.map((row) => [row.product_id, row.quantity_delta])).toStrictEqual([
      [products.SHAMPOO, -1],
    ]);
    expect(await quantity(branches.B3, products.SHAMPOO)).toBe(1);
    expect((res.body as Count).warnings).toStrictEqual([
      {
        code: 'low_stock',
        params: {
          branch_id: branches.B3,
          product_id: products.SHAMPOO,
          quantity_on_hand: 1,
          threshold: 2,
        },
      },
    ]);
    expect(await drift()).toStrictEqual([]);
  });
});

describe('add-stock-counts · inventory · Count writes lock the count first and the stock levels last', () => {
  it('Scenario: Entry against a post — the post holds the count row; the entry that waits answers 409 invalid_transition', async () => {
    const count = await startCount(branches.B3);
    s.clock?.set(at('10:20:00'));
    expect(
      (
        await enter(count, {
          [products.POMADE]: 5,
          [products.HAIR_COLOUR_BLACK]: 3,
          [products.SHAMPOO]: 1,
        })
      ).status,
    ).toBe(200);
    s.clock?.set(at('10:30:00'));
    const shampoo = count.items.find((line) => line.product.id === products.SHAMPOO);
    // The test holds the count row; the post queues first, then the entry (the queue is first come, first served).
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { holding, locked } = holdRow(async (tx) => {
      await tx.$queryRaw`SELECT id FROM stock_counts WHERE id = ${count.id}::uuid FOR UPDATE`;
    }, held);
    await locked;
    const posted = run(post(count));
    await waiters(1);
    const entered = run(
      c.patch(
        `/stock-counts/${count.id}/items`,
        { items: [{ item_id: shampoo?.id, counted_quantity: 0 }] },
        who.kyawZin,
      ),
    );
    await waiters(2);
    release();
    await holding;
    const [postRes, entryRes] = await Promise.all([posted, entered]);
    expect(postRes.status).toBe(200);
    expect(entryRes.status).toBe(409);
    expect(entryRes.body).toMatchObject({ code: 'invalid_transition', context: { status: 2 } });
    // The posted quantity is the one stored before the post: Shampoo 1.
    expect(
      (await s.prisma.stock_count_items.findUniqueOrThrow({ where: { id: shampoo?.id } }))
        .counted_quantity,
    ).toBe(1);
    expect(await drift()).toStrictEqual([]);
  });

  it('Scenario: A post that waits for an entry posts the entered quantity', async () => {
    const count = await startCount(branches.B3);
    s.clock?.set(at('10:20:00'));
    const all = {
      [products.POMADE]: 5,
      [products.HAIR_COLOUR_BLACK]: 3,
      [products.SHAMPOO]: 1,
    };
    expect((await enter(count, all)).status).toBe(200);
    s.clock?.set(at('10:30:00'));
    const colour = count.items.find((line) => line.product.id === products.HAIR_COLOUR_BLACK);
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { holding, locked } = holdRow(async (tx) => {
      await tx.$queryRaw`SELECT id FROM stock_counts WHERE id = ${count.id}::uuid FOR UPDATE`;
    }, held);
    await locked;
    const entered = run(
      c.patch(
        `/stock-counts/${count.id}/items`,
        { items: [{ item_id: colour?.id, counted_quantity: 2 }] },
        who.kyawZin,
      ),
    );
    await waiters(1);
    const posted = run(post(count));
    await waiters(2);
    release();
    await holding;
    const [entryRes, postRes] = await Promise.all([entered, posted]);
    expect([entryRes.status, postRes.status]).toStrictEqual([200, 200]);
    const movements = await s.prisma.stock_movements.findMany({
      where: { stock_count_items: { stock_count_id: count.id } },
    });
    expect(movements.map((row) => [row.product_id, row.quantity_delta])).toStrictEqual([
      [products.HAIR_COLOUR_BLACK, -1],
    ]);
    expect(await drift()).toStrictEqual([]);
  });

  it('Scenario: Post against a usage — both commit, no deadlock, the cache equals the sum of its movements', async () => {
    const count = await startCount(branches.B3);
    s.clock?.set(at('10:20:00'));
    const pomade = await quantity(branches.B3, products.POMADE);
    const colour = await quantity(branches.B3, products.HAIR_COLOUR_BLACK);
    const shampoo = await quantity(branches.B3, products.SHAMPOO);
    expect(
      (
        await enter(count, {
          [products.POMADE]: pomade - 1,
          [products.HAIR_COLOUR_BLACK]: colour,
          [products.SHAMPOO]: shampoo,
        })
      ).status,
    ).toBe(200);
    s.clock?.set(at('10:30:00'));
    // The test holds the Pomade level row, so the post (count row first) and the usage queue on the same row.
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { holding, locked } = holdRow(async (tx) => {
      await tx.$queryRaw`
        SELECT id FROM branch_stock_levels
        WHERE branch_id = ${branches.B3}::uuid AND product_id = ${products.POMADE}::uuid FOR UPDATE`;
    }, held);
    await locked;
    const aung = await s.signIn('E004');
    const posted = run(post(count));
    const used = run(usage(products.POMADE, aung));
    await waiters(2);
    release();
    await holding;
    const [postRes, usageRes] = await Promise.all([posted, used]);
    expect([postRes.status, usageRes.status]).toStrictEqual([200, 201]);
    // One short at the post and one bottle used: both are in the ledger and the cache is their sum.
    expect(await quantity(branches.B3, products.POMADE)).toBe(pomade - 2);
    expect(await drift()).toStrictEqual([]);
  });

  it('Scenario: A soak of entries, posts and usages on two branches — nothing answers 5xx, no level drifts', async () => {
    const b3 = await startCount(branches.B3);
    const b1 = await startCount(branches.B1, who.zaw);
    s.clock?.set(at('10:40:00'));
    const aung = await s.signIn('E004');
    const htet = await s.signIn('E006');
    const level = async (branch: string) => ({
      [products.POMADE]: await quantity(branch, products.POMADE),
    });
    const b3Level = await level(branches.B3);
    const b1Level = await level(branches.B1);
    const calls: Test[] = [];
    for (let round = 0; round < 4; round += 1) {
      calls.push(
        enter(b3, { ...b3Level, [products.HAIR_COLOUR_BLACK]: 3 + round, [products.SHAMPOO]: 1 }),
        enter(
          b1,
          { ...b1Level, [products.HAIR_COLOUR_BLACK]: 0, [products.SHAMPOO]: round },
          who.zaw,
        ),
        usage(products.POMADE, aung),
        usage(products.POMADE, htet),
      );
    }
    calls.push(post(b3), post(b1, who.zaw), post(b3, who.kyawZin), usage(products.POMADE, aung));
    expect(calls).toHaveLength(20);
    const answers = await Promise.all(calls.map((call) => run(call)));
    expect(answers.filter((res) => res.status >= 500).map((res) => res.body)).toStrictEqual([]);
    // Entries that lost to a post are 409; everything else succeeded.
    for (const res of answers) expect([200, 201, 409, 422]).toContain(res.status);
    expect(await drift()).toStrictEqual([]);
  });
});
