import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/common/database/prisma.service.js';
import { ReconcileLevelsJob } from '../src/modules/inventory/stock/reconcile-levels-job.js';
import { clearShifts, corruptLevel, scenarioOpeningStock } from './builders/stock.js';
import { UNKNOWN_ID } from './helpers/branches.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-stock-levels-usage tasks 5.1 and 5.2 — spec "A holder of `stock.update` recomputes the cached quantities
// from the ledger" and "A nightly job compares the cached quantities with the ledger" (P6.STK.08 · P6-RULE-14 ·
// ADR-002 · design D4 · D11). Monday 05/Oct/2026 10:00 AM MMT; opening stock B3 Pomade 5, Hair colour black 3,
// Shampoo 3; B1 Pomade 2. The notification of a mismatch (task 5.5) waits for #18.
const { branches, products } = FIXTURE_IDS;
const NOW = new Date('2026-10-05T10:00:00+06:30');

let s: SeededApp;
let prisma: PrismaService;
let hnin: { cookie: string };
let zaw: { cookie: string };
let aung: { cookie: string };
let kyawZin: { cookie: string };

beforeAll(async () => {
  s = await seededApp(NOW);
  prisma = s.prisma;
  await clearShifts(prisma, '2026-10-05', NOW);
  await scenarioOpeningStock(prisma);
  [hnin, zaw, aung, kyawZin] = await Promise.all([
    s.signIn('E002'),
    s.signIn('E003'),
    s.signIn('E004'),
    s.signIn('E001'),
  ]);
}, 60_000);
afterAll(() => s.close());

const recompute = (caller: { cookie: string }, body: Record<string, unknown>) =>
  s.http.post('/api/v1/stock-levels/recompute').set('Cookie', caller.cookie).send(body);
const quantity = async (branch: string, product: string) =>
  (
    await prisma.branch_stock_levels.findFirstOrThrow({
      where: { branch_id: branch, product_id: product },
    })
  ).quantity_on_hand;
const audits = () => prisma.audit_events.count({ where: { action: 'stock.levels_recomputed' } });

describe('add-stock-levels-usage · inventory · A holder of stock.update recomputes the cached quantities', () => {
  it('Scenario: The manager repairs B3 — fixed 1, the cache set to the ledger, no movement, one audit row', async () => {
    await corruptLevel(prisma, { branch: branches.B3, product: products.POMADE, quantity: 7 });
    const movements = await prisma.stock_movements.count();
    const res = await recompute(hnin, { branch_id: branches.B3 });
    expect(res.status).toBe(200);
    expect(res.body).toStrictEqual({
      checked: 3,
      fixed: 1,
      mismatches: [
        {
          branch_id: branches.B3,
          product_id: products.POMADE,
          cached_quantity: 7,
          ledger_quantity: 5,
        },
      ],
    });
    expect(await quantity(branches.B3, products.POMADE)).toBe(5);
    expect(await prisma.stock_movements.count()).toBe(movements);
    const rows = await prisma.audit_events.findMany({
      where: { action: 'stock.levels_recomputed' },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      branch_id: branches.B3,
      before_data: { levels: [{ product_id: products.POMADE, quantity_on_hand: 7 }] },
      after_data: { levels: [{ product_id: products.POMADE, quantity_on_hand: 5 }] },
    });
  });

  it('Scenario: Nothing to fix — fixed 0, and no audit row', async () => {
    const res = await recompute(hnin, { branch_id: branches.B3 });
    expect(res.status).toBe(200);
    expect(res.body).toStrictEqual({ checked: 3, fixed: 0, mismatches: [] });
    expect(await audits()).toBe(1);
  });

  it('Scenario: A barber cannot recompute; another branch’s manager is refused; an unknown branch is 404', async () => {
    await corruptLevel(prisma, { branch: branches.B3, product: products.POMADE, quantity: 9 });
    for (const caller of [aung, zaw]) {
      const res = await recompute(caller, { branch_id: branches.B3 });
      expect(res.status).toBe(403);
      expect(res.body).toMatchObject({ code: 'forbidden', context: { required: 'stock.update' } });
    }
    expect(await quantity(branches.B3, products.POMADE)).toBe(9);
    expect((await recompute(kyawZin, { branch_id: UNKNOWN_ID })).status).toBe(404);
    expect(await audits()).toBe(1);
  });

  it('Scenario: Without branch_id every branch of the caller’s stock.update — Ma Hnin B3 only, U Kyaw Zin all', async () => {
    await corruptLevel(prisma, { branch: branches.B1, product: products.POMADE, quantity: 6 });
    const manager = await recompute(hnin, {});
    expect(manager.status).toBe(200);
    expect(manager.body).toMatchObject({ checked: 3, fixed: 1 });
    expect(await quantity(branches.B3, products.POMADE)).toBe(5);
    expect(await quantity(branches.B1, products.POMADE)).toBe(6);
    const admin = await recompute(kyawZin, { branch_id: null });
    expect(admin.body).toMatchObject({ checked: 4, fixed: 1 });
    expect(await quantity(branches.B1, products.POMADE)).toBe(2);
    const rows = await prisma.audit_events.findMany({
      where: { action: 'stock.levels_recomputed' },
      orderBy: { occurred_at: 'asc' },
    });
    expect(rows.map((row) => row.branch_id)).toStrictEqual([branches.B3, null, null]);
  });

  it('Scenario: Low stock is re-evaluated on the fixed rows — a flag set by a wrong cache is re-armed', async () => {
    await prisma.branch_stock_levels.updateMany({
      where: { branch_id: branches.B3, product_id: products.SHAMPOO },
      data: { quantity_on_hand: 1, low_stock_notified_at: NOW },
    });
    const res = await recompute(hnin, { branch_id: branches.B3 });
    expect(res.body).toMatchObject({ fixed: 1 });
    const row = await prisma.branch_stock_levels.findFirstOrThrow({
      where: { branch_id: branches.B3, product_id: products.SHAMPOO },
    });
    expect(row).toMatchObject({ quantity_on_hand: 3, low_stock_notified_at: null });
  });
});

describe('add-stock-levels-usage · inventory · A nightly job compares the cached quantities with the ledger', () => {
  const job = () => s.app.get(ReconcileLevelsJob);

  it('Scenario: All quantities agree — mismatches [] over the four rows', async () => {
    expect(await job().run()).toStrictEqual({ checked: 4, mismatches: [] });
  });

  it('Scenario: A cache that drifted — listed, and nothing is changed', async () => {
    await corruptLevel(prisma, { branch: branches.B3, product: products.POMADE, quantity: 7 });
    const movements = await prisma.stock_movements.count();
    expect(await job().run()).toStrictEqual({
      checked: 4,
      mismatches: [
        {
          branch_id: branches.B3,
          product_id: products.POMADE,
          cached_quantity: 7,
          ledger_quantity: 5,
        },
      ],
    });
    expect(await quantity(branches.B3, products.POMADE)).toBe(7);
    expect(await prisma.stock_movements.count()).toBe(movements);
  });

  it('Scenario: The queue exists with the ADR-002 policy — 3 retries, backoff, 30 days kept', async () => {
    const queues = await prisma.$queryRaw<
      { retry_limit: number; retry_backoff: boolean; deletion_seconds: number }[]
    >`SELECT retry_limit, retry_backoff, deletion_seconds FROM pgboss.queue WHERE name = 'stock.reconcile_levels'`;
    expect(queues).toStrictEqual([
      { retry_limit: 3, retry_backoff: true, deletion_seconds: 30 * 86_400 },
    ]);
  });
});
