import { randomUUID } from 'node:crypto';

import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/common/database/prisma.service.js';
import {
  clearShifts,
  openAttendance,
  purchaseIn,
  saleOutMovement,
  scenarioOpeningStock,
  transferPair,
} from './builders/stock.js';
import { UNKNOWN_ID } from './helpers/branches.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-stock-levels-usage task 4.3 — spec "The movement ledger lists movements with the balance after each one",
// "A movement names its reference, reason and recorder" and "There is no self-undo; the barber sees what they
// recorded" (P6.STK.03 / 04 / 06 · SL5 ★ · design D7). Monday 05/Oct/2026 10:00 AM MMT; Ko Aung clocked in at B3
// since 9:02 AM; opening stock B3 Pomade 5, Hair colour black 3, Shampoo 3 (01/Oct/2026 9:00 AM); B1 Pomade 2.
const { branches, products, employees, users, stockAdjustmentReasons } = FIXTURE_IDS;
const NOW = new Date('2026-10-05T10:00:00+06:30');
const AT_11 = new Date('2026-10-05T11:00:00+06:30');

let s: SeededApp;
let prisma: PrismaService;
let aung: { cookie: string };
let min: { cookie: string };
let hnin: { cookie: string };
let zaw: { cookie: string };
let kyawZin: { cookie: string };

beforeAll(async () => {
  s = await seededApp(NOW);
  prisma = s.prisma;
  await clearShifts(prisma, '2026-10-05', NOW);
  await scenarioOpeningStock(prisma);
  await openAttendance(prisma, {
    employee: employees.E004,
    branch: branches.B3,
    since: new Date('2026-10-05T09:02:00+06:30'),
  });
  [aung, min, hnin, zaw, kyawZin] = await Promise.all([
    s.signIn('E004'),
    s.signIn('E005'),
    s.signIn('E002'),
    s.signIn('E003'),
    s.signIn('E001'),
  ]);
  // Ko Aung records "Used up" for Pomade at 10:00 AM and again at 11:00 AM.
  for (const at of [NOW, AT_11]) {
    s.clock?.set(at);
    const res = await s.http
      .post('/api/v1/stock-usages')
      .set('Cookie', aung.cookie)
      .set('Idempotency-Key', randomUUID())
      .send({ product_id: products.POMADE });
    expect(res.status).toBe(201);
  }
}, 60_000);
afterAll(() => s.close());

const get = (caller: { cookie: string }, path: string) =>
  s.http.get(`/api/v1${path}`).set('Cookie', caller.cookie);
const pomadeAtB3 = `/stock-movements?branch_id=${branches.B3}&product_id=${products.POMADE}`;
const shape = (body: {
  items: { movement_type: number; quantity_delta: number; balance_after: number }[];
}) => body.items.map((i) => [i.movement_type, i.quantity_delta, i.balance_after]);

describe('add-stock-levels-usage · inventory · The movement ledger lists movements with the balance after each one', () => {
  it('Scenario: Pomade at B3 after two usages — 11:00 balance 3, 10:00 balance 4, the opening count 5', async () => {
    const res = await get(hnin, pomadeAtB3);
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(3);
    expect(shape(res.body)).toStrictEqual([
      [6, -1, 3],
      [6, -1, 4],
      [7, 5, 5],
    ]);
    const [latest, , opening] = res.body.items;
    expect(latest).toMatchObject({
      branch_id: branches.B3,
      product: { id: products.POMADE, sku: 'PMD-001' },
      reference: null,
      adjustment_reason: null,
      business_date: '2026-10-05',
      recorded_by: { user_id: users.E004 },
    });
    expect(latest.recorded_by.display_name).not.toBe('');
    expect(opening).toMatchObject({
      business_date: '2026-10-01',
      recorded_by: { user_id: users.E001 },
    });
    expect(opening.reference).toMatchObject({ type: 'count', label: null });
    const asc = await get(hnin, `${pomadeAtB3}&sort=occurred_at`);
    expect(shape(asc.body)).toStrictEqual([
      [7, 5, 5],
      [6, -1, 4],
      [6, -1, 3],
    ]);
  });

  it('Scenario: A backdated movement shifts later balances — a SALE_OUT at 9:30 AM, the newest balance equals the level', async () => {
    const sale = await saleOutMovement(prisma, {
      branch: branches.B3,
      product: products.POMADE,
      quantity: 1,
      at: new Date('2026-10-05T09:30:00+06:30'),
    });
    await prisma.sales.update({
      where: { id: sale.saleId },
      data: {
        status: 2,
        receipt_number: 'B3-2026-OCT-00001',
        receipt_year: 2026,
        receipt_month: 10,
        receipt_seq: 1,
        finished_at: new Date('2026-10-05T09:30:00+06:30'),
        finished_by_user_id: users.E001,
        business_date: new Date('2026-10-05T00:00:00Z'),
      },
    });
    const res = await get(hnin, pomadeAtB3);
    expect(shape(res.body)).toStrictEqual([
      [6, -1, 2],
      [6, -1, 3],
      [4, -1, 4],
      [7, 5, 5],
    ]);
    const level = await prisma.branch_stock_levels.findFirstOrThrow({
      where: { branch_id: branches.B3, product_id: products.POMADE },
    });
    expect(res.body.items[0].balance_after).toBe(level.quantity_on_hand);
    expect(res.body.items[2].reference).toStrictEqual({
      type: 'sale',
      id: sale.saleId,
      item_id: sale.itemId,
      label: 'B3-2026-OCT-00001',
    });
  });

  it('Scenario: A transfer names its route and a purchase its invoice reference', async () => {
    const transfer = await transferPair(prisma, {
      from: branches.B1,
      to: branches.B3,
      product: products.POMADE,
      quantity: 1,
      at: new Date('2026-10-05T09:40:00+06:30'),
    });
    const purchase = await purchaseIn(prisma, {
      branch: branches.B3,
      product: products.HAIR_COLOUR_BLACK,
      quantity: 5,
      at: new Date('2026-10-05T09:45:00+06:30'),
    });
    await prisma.purchases.update({
      where: { id: purchase.purchaseId },
      data: { invoice_reference: 'INV-0042' },
    });
    const out = await get(kyawZin, `/stock-movements/${transfer.movementId}`);
    expect(out.status).toBe(200);
    expect(out.body.reference).toStrictEqual({
      type: 'transfer',
      id: transfer.transferId,
      item_id: transfer.itemId,
      label: 'B1 → B3',
    });
    const bought = await get(hnin, `/stock-movements/${purchase.movementId}`);
    expect(bought.body.reference).toStrictEqual({
      type: 'purchase',
      id: purchase.purchaseId,
      item_id: purchase.itemId,
      label: 'INV-0042',
    });
    expect(bought.body.balance_after).toBe(8);
  });

  it('Scenario: A count adjustment reads its reason from the count line', async () => {
    const item = await prisma.stock_count_items.findFirstOrThrow({
      where: { product_id: products.SHAMPOO, stock_counts: { branch_id: branches.B3 } },
    });
    await prisma.stock_count_items.update({
      where: { id: item.id },
      data: { adjustment_reason_id: stockAdjustmentReasons.LOST },
    });
    const res = await get(
      hnin,
      `/stock-movements?branch_id=${branches.B3}&product_id=${products.SHAMPOO}`,
    );
    expect(res.body.items).toHaveLength(1);
    expect(res.body.items[0].adjustment_reason).toMatchObject({
      id: stockAdjustmentReasons.LOST,
      name_en: 'Lost',
    });
  });

  it('Scenario: A manual adjustment names its reason, note and recorder', async () => {
    const made = await s.http
      .post('/api/v1/stock-adjustments')
      .set('Cookie', hnin.cookie)
      .set('Idempotency-Key', randomUUID())
      .send({
        branch_id: branches.B3,
        product_id: products.SHAMPOO,
        quantity_delta: 5,
        reason_id: stockAdjustmentReasons.ENTRY_ERROR,
        note: 'Box found in the store room',
      });
    expect(made.status).toBe(201);
    const res = await get(hnin, `/stock-movements/${made.body.movement.id}`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      movement_type: 8,
      reference: null,
      adjustment_reason: { name_en: 'Entry error' },
      note: 'Box found in the store room',
      recorded_by: { user_id: users.E002 },
      balance_after: 8,
    });
  });

  it('Scenario: Filter by type and date — only the usages of 05/Oct/2026 at B3', async () => {
    const res = await get(
      hnin,
      `/stock-movements?branch_id=${branches.B3}&type=6&from=2026-10-05&to=2026-10-05`,
    );
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(2);
    expect(res.body.items.every((i: { movement_type: number }) => i.movement_type === 6)).toBe(
      true,
    );
    const twoTypes = await get(hnin, `/stock-movements?branch_id=${branches.B3}&type=6&type=4`);
    expect(twoTypes.body.total).toBe(3);
    const byUser = await get(hnin, `/stock-movements?recorded_by_user_id=${users.E004}`);
    expect(byUser.body.total).toBe(2);
  });

  it('Scenario: Dates in the wrong order — 400 validation end_before_start on to', async () => {
    const res = await get(hnin, '/stock-movements?from=2026-10-05&to=2026-10-04');
    expect(res.status).toBe(400);
    expect(res.body.errors[0]).toMatchObject({ field: 'to', code: 'end_before_start' });
  });

  it('Scenario: Paging — limit=3 walks the four Pomade movements newest first; a bad cursor is 400', async () => {
    const first = await get(hnin, `${pomadeAtB3}&limit=3`);
    expect(first.body.items).toHaveLength(3);
    expect(first.body.total).toBe(4);
    const second = await get(hnin, `${pomadeAtB3}&limit=3&cursor=${first.body.next_cursor}`);
    expect(second.body.items).toHaveLength(1);
    expect(second.body.next_cursor).toBeNull();
    const ids = [...first.body.items, ...second.body.items].map((i: { id: string }) => i.id);
    expect(new Set(ids).size).toBe(4);
    expect((await get(hnin, '/stock-movements?cursor=zzz')).status).toBe(400);
  });

  it('Scenario: Reach — Ma Hnin sees B3 only, Ko Zaw gets an empty page for B3 and 404 for one movement', async () => {
    const own = await get(hnin, '/stock-movements?limit=100');
    expect(own.body.items.every((i: { branch_id: string }) => i.branch_id === branches.B3)).toBe(
      true,
    );
    const other = await get(zaw, `/stock-movements?branch_id=${branches.B3}`);
    expect(other.body).toStrictEqual({ items: [], next_cursor: null, total: 0 });
    const one = (await get(hnin, pomadeAtB3)).body.items[0].id;
    expect((await get(zaw, `/stock-movements/${one}`)).status).toBe(404);
    expect((await get(kyawZin, `/stock-movements/${UNKNOWN_ID}`)).status).toBe(404);
  });
});

describe('add-stock-levels-usage · inventory · There is no self-undo; the barber sees what they recorded', () => {
  it('Scenario: My usage today — newest first and no movement of Ko Min', async () => {
    const res = await get(aung, '/me/stock-usages');
    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(2);
    expect(
      res.body.items.map((i: { occurred_at: string }) => i.occurred_at.slice(11, 16)),
    ).toStrictEqual(['11:00', '10:00']);
    expect(res.body).not.toHaveProperty('next_cursor');
    expect((await get(min, '/me/stock-usages')).body.items).toStrictEqual([]);
  });

  it('Scenario: The default window — 06/Sep/2026 is in, 05/Sep/2026 is out; from and to widen it', async () => {
    for (const [day, at] of [
      ['2026-09-05', '2026-09-05T09:00:00+06:30'],
      ['2026-09-06', '2026-09-06T09:00:00+06:30'],
    ] as const) {
      await prisma.stock_movements.create({
        data: {
          id: randomUUID(),
          branch_id: branches.B3,
          product_id: products.SHAMPOO,
          movement_type: 6,
          quantity_delta: -1,
          occurred_at: new Date(at),
          business_date: new Date(`${day}T00:00:00Z`),
          recorded_by_user_id: users.E004,
        },
      });
    }
    const res = await get(aung, '/me/stock-usages');
    const days = res.body.items.map((i: { business_date: string }) => i.business_date);
    expect(days).toContain('2026-09-06');
    expect(days).not.toContain('2026-09-05');
    const wide = await get(aung, '/me/stock-usages?from=2026-09-01&to=2026-09-30');
    expect(wide.body.items).toHaveLength(2);
    expect((await get(aung, '/me/stock-usages?from=2026-09-30&to=2026-09-01')).status).toBe(400);
  });
});
