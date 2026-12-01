import { randomUUID } from 'node:crypto';

import { FIXTURE_IDS } from '@point/shared/testing';
import type { Test } from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/common/database/prisma.service.js';
import { clearShifts, openAttendance, scenarioOpeningStock, shift } from './builders/stock.js';
import { UNKNOWN_ID } from './helpers/branches.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-stock-levels-usage task 3.1 — spec "The usage branch is the clock-in branch, else the single shift
// branch, else the only assigned branch" (P6-RULE-06 · SL1 ★ · independent review R2-13 · design D9) with the
// builders of the scenario: Ko Aung (clocked in at B3), Ko Min (a shift at B3 today, no record), Ko Htet
// (assigned to B1 only) and U Kyaw Zin (assigned to B1, B2 and B3; no record and no shift unless a scenario
// gives him one). Monday 05/Oct/2026 10:00 AM MMT; the generated shifts of the day are archived first.
const { branches, products, employees } = FIXTURE_IDS;
const NOW = new Date('2026-10-05T10:00:00+06:30');
const TODAY = '2026-10-05';

let s: SeededApp;
let prisma: PrismaService;
let kyawZin: { cookie: string };
let aung: { cookie: string };
let min: { cookie: string };
let htet: { cookie: string };

beforeAll(async () => {
  s = await seededApp(NOW);
  prisma = s.prisma;
  await clearShifts(prisma, TODAY, NOW);
  await scenarioOpeningStock(prisma);
  [kyawZin, aung, min, htet] = await Promise.all([
    s.signIn('E001'),
    s.signIn('E004'),
    s.signIn('E005'),
    s.signIn('E006'),
  ]);
}, 60_000);
afterAll(() => s.close());

const send = (caller: { cookie: string }, body: object, key = randomUUID()): Test =>
  s.http
    .post('/api/v1/stock-usages')
    .set('Cookie', caller.cookie)
    .set('Idempotency-Key', key)
    .send(body);
const quantity = async (branch: string, product: string): Promise<number | null> =>
  (
    await prisma.branch_stock_levels.findFirst({
      where: { branch_id: branch, product_id: product },
    })
  )?.quantity_on_hand ?? null;
const movements = () => prisma.stock_movements.count();

describe('add-stock-levels-usage · inventory · The usage branch is the clock-in branch, else the single shift branch, else the only assigned branch', () => {
  it("Scenario: The clock-in branch — Ko Aung's open record at B3", async () => {
    await openAttendance(prisma, {
      employee: employees.E004,
      branch: branches.B3,
      since: new Date('2026-10-05T09:02:00+06:30'),
    });
    const res = await send(aung, { product_id: products.SHAMPOO });
    expect(res.status).toBe(201);
    expect(res.body.movement.branch_id).toBe(branches.B3);
    expect(await quantity(branches.B3, products.SHAMPOO)).toBe(2);
  });

  it("Scenario: Today's shift — Ko Min has a shift at B3 and no record", async () => {
    await shift(prisma, { employee: employees.E005, branch: branches.B3, date: TODAY });
    const res = await send(min, { product_id: products.POMADE });
    expect(res.status).toBe(201);
    expect(res.body.movement.branch_id).toBe(branches.B3);
  });

  it('Scenario: The only assigned branch — Ko Htet, assigned to B1 only, uses Pomade (2 → 1)', async () => {
    const res = await send(htet, { product_id: products.POMADE });
    expect(res.status).toBe(201);
    expect(res.body.movement.branch_id).toBe(branches.B1);
    expect(await quantity(branches.B1, products.POMADE)).toBe(1);
  });

  it('Scenario: Several branches, none chosen — 422 branch_required with B1, B2, B3 in branch-code order; nothing written', async () => {
    const before = await movements();
    const res = await send(kyawZin, { product_id: products.SHAMPOO });
    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({
      code: 'branch_required',
      context: { branch_ids: [branches.B1, branches.B2, branches.B3] },
    });
    expect(await movements()).toBe(before);
  });

  it("Scenario: Today's shift at one branch — U Kyaw Zin, a shift at B1 and no record, uses Pomade", async () => {
    await shift(prisma, { employee: employees.E001, branch: branches.B1, date: TODAY });
    const before = await quantity(branches.B1, products.POMADE);
    const res = await send(kyawZin, { product_id: products.POMADE });
    expect(res.status).toBe(201);
    expect(res.body.movement.branch_id).toBe(branches.B1);
    expect(await quantity(branches.B1, products.POMADE)).toBe((before ?? 0) - 1);
  });

  it('Scenario: The clock-in wins over the shift — a B1 shift and an open record at B2; Shampoo at B2 has no row before', async () => {
    expect(await quantity(branches.B2, products.SHAMPOO)).toBeNull();
    const record = await openAttendance(prisma, {
      employee: employees.E001,
      branch: branches.B2,
      since: new Date('2026-10-05T09:00:00+06:30'),
    });
    const key = randomUUID();
    const res = await send(kyawZin, { product_id: products.SHAMPOO }, key);
    expect(res.status).toBe(201);
    expect(res.body.movement.branch_id).toBe(branches.B2);
    expect(await quantity(branches.B2, products.SHAMPOO)).toBe(-1);

    // Scenario: A clock-out between tap and retry — resolving again would now answer 422, the replay does not.
    await prisma.attendance_records.update({
      where: { id: record },
      data: { clock_out_at: NOW, clock_out_source: 1 },
    });
    await clearShifts(prisma, TODAY, NOW);
    const written = await movements();
    const again = await send(kyawZin, { product_id: products.SHAMPOO }, key);
    expect(again.status).toBe(200);
    expect(again.headers['idempotent-replayed']).toBe('true');
    expect(again.body.movement.id).toBe(res.body.movement.id);
    expect(again.body.movement.branch_id).toBe(branches.B2);
    expect(await movements()).toBe(written);
    const fresh = await send(kyawZin, { product_id: products.SHAMPOO });
    expect(fresh.status).toBe(422);
    expect(fresh.body).toMatchObject({ code: 'branch_required' });
  });

  it('Scenario: A branch outside the grant — Ko Aung sends B1: 403 out_of_scope, nothing written', async () => {
    const before = await movements();
    const res = await send(aung, { product_id: products.SHAMPOO, branch_id: branches.B1 });
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ code: 'out_of_scope' });
    expect(await movements()).toBe(before);
  });

  it('a branch that does not exist — 404 for a caller whose grant covers every branch', async () => {
    const before = await movements();
    const res = await send(kyawZin, { product_id: products.SHAMPOO, branch_id: UNKNOWN_ID });
    expect(res.status).toBe(404);
    expect(await movements()).toBe(before);
  });
});
