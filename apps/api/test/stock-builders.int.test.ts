import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  clearShifts,
  corruptLevel,
  countStarted,
  openAttendance,
  openingCount,
  purchaseIn,
  saleOutMovement,
  scenarioOpeningStock,
  shift,
  transferPair,
} from './builders/stock.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-stock-levels-usage task 1.6 — the test builders of design D3 "Scenario rows" insert rows the DB Part 6 /
// Part 5 / Part 2 checks accept, and the opening stock equals the ledger it stands for (P6-RULE-16: B3 Pomade 5,
// Hair colour black 3, Shampoo 3; B1 Pomade 2, low from the start and notified at 9:00 AM).
const { branches, products, employees } = FIXTURE_IDS;
let s: SeededApp;

beforeAll(async () => {
  s = await seededApp(new Date('2026-10-05T10:00:00+06:30'));
}, 60_000);
afterAll(() => s.close());

const level = (branch: string, product: string) =>
  s.prisma.branch_stock_levels.findFirstOrThrow({
    where: { branch_id: branch, product_id: product },
  });
const ledgerSum = async (branch: string, product: string) =>
  (
    await s.prisma.stock_movements.aggregate({
      where: { branch_id: branch, product_id: product },
      _sum: { quantity_delta: true },
    })
  )._sum.quantity_delta;

describe('stock builders', () => {
  it('openingCount: the scenario stock equals its COUNT_ADJUST ledger; B1 Pomade is notified at 9:00 AM', async () => {
    await scenarioOpeningStock(s.prisma);
    for (const [branch, product, quantity] of [
      [branches.B3, products.POMADE, 5],
      [branches.B3, products.HAIR_COLOUR_BLACK, 3],
      [branches.B3, products.SHAMPOO, 3],
      [branches.B1, products.POMADE, 2],
    ] as const) {
      expect((await level(branch, product)).quantity_on_hand).toBe(quantity);
      expect(await ledgerSum(branch, product)).toBe(quantity);
    }
    expect((await level(branches.B1, products.POMADE)).low_stock_notified_at?.toISOString()).toBe(
      new Date('2026-10-01T09:00:00+06:30').toISOString(),
    );
    expect((await level(branches.B3, products.SHAMPOO)).low_stock_notified_at).toBeNull();
    expect(
      await s.prisma.stock_counts.count({ where: { status: 2, branch_id: branches.B3 } }),
    ).toBe(1);
    // B2 has no level row (design "Scenario rows").
    expect(await s.prisma.branch_stock_levels.count({ where: { branch_id: branches.B2 } })).toBe(0);
  });

  it('openingCount rejects a product key that is no fixture product', async () => {
    await expect(openingCount(s.prisma, branches.B2, { NOPE: 1 })).rejects.toThrow(
      /no fixture product/,
    );
  });

  it('clearShifts archives the shifts of the day and shift adds one of its own', async () => {
    // The shift job has not run on a fresh database: a shift Ko Htet would have from his pattern stands for it.
    await shift(s.prisma, { employee: employees.E006, branch: branches.B1, date: '2026-10-05' });
    const archived = await clearShifts(
      s.prisma,
      '2026-10-05',
      new Date('2026-10-05T10:00:00+06:30'),
    );
    expect(archived).toBe(1);
    expect(
      await s.prisma.schedule_shifts.count({
        where: { archived_at: null, shift_date: new Date('2026-10-05T00:00:00Z') },
      }),
    ).toBe(0);
    await shift(s.prisma, { employee: employees.E005, branch: branches.B3, date: '2026-10-05' });
    expect(
      await s.prisma.schedule_shifts.count({
        where: { archived_at: null, shift_date: new Date('2026-10-05T00:00:00Z') },
      }),
    ).toBe(1);
  });

  it('openAttendance: Ko Aung has an open record at B3 since 9:02 AM', async () => {
    await openAttendance(s.prisma, {
      employee: employees.E004,
      branch: branches.B3,
      since: new Date('2026-10-05T09:02:00+06:30'),
    });
    const rows = await s.prisma.attendance_records.findMany({
      where: { employee_id: employees.E004, clock_out_at: null, voided_at: null },
    });
    expect(rows.map((row) => row.branch_id)).toStrictEqual([branches.B3]);
  });

  it('corruptLevel changes the cache and no movement', async () => {
    await corruptLevel(s.prisma, { branch: branches.B3, product: products.POMADE, quantity: 7 });
    expect((await level(branches.B3, products.POMADE)).quantity_on_hand).toBe(7);
    expect(await ledgerSum(branches.B3, products.POMADE)).toBe(5);
    await corruptLevel(s.prisma, { branch: branches.B3, product: products.POMADE, quantity: 5 });
  });

  it('saleOutMovement, transferPair and purchaseIn write a movement with its reference and move the cache', async () => {
    const sale = await saleOutMovement(s.prisma, {
      branch: branches.B3,
      product: products.POMADE,
      quantity: 1,
      at: new Date('2026-10-05T09:30:00+06:30'),
    });
    const pair = await transferPair(s.prisma, {
      from: branches.B1,
      to: branches.B3,
      product: products.POMADE,
      quantity: 2,
      at: new Date('2026-10-05T09:40:00+06:30'),
    });
    const purchase = await purchaseIn(s.prisma, {
      branch: branches.B3,
      product: products.HAIR_COLOUR_BLACK,
      quantity: 5,
      at: new Date('2026-10-05T09:50:00+06:30'),
    });
    const movements = await s.prisma.stock_movements.findMany({
      where: { id: { in: [sale.movementId, pair.movementId, purchase.movementId] } },
      orderBy: { movement_type: 'asc' },
    });
    // PURCHASE_IN (1) +5, TRANSFER_OUT (2) −2, SALE_OUT (4) −1.
    expect(movements.map((row) => [row.movement_type, row.quantity_delta])).toStrictEqual([
      [1, 5],
      [2, -2],
      [4, -1],
    ]);
    for (const [branch, product] of [
      [branches.B3, products.POMADE],
      [branches.B1, products.POMADE],
      [branches.B3, products.HAIR_COLOUR_BLACK],
    ] as const) {
      expect((await level(branch, product)).quantity_on_hand).toBe(
        await ledgerSum(branch, product),
      );
    }
  });
});

// add-stock-counts task 1.5 — `countStarted` writes what `CountStart` writes (design D3 · D5): the header and one
// line per product of the P6-RULE-10 set, expected = the level now, nothing counted, no level row, no movement.
describe('countStarted', () => {
  const countedBefore = async () => ({
    levels: await s.prisma.branch_stock_levels.count(),
    movements: await s.prisma.stock_movements.count(),
  });

  it('a whole-branch count at B2 (no level row) lists the three products at 0 in category order', async () => {
    const before = await countedBefore();
    const { countId, itemIds } = await countStarted(
      s.prisma,
      branches.B2,
      {},
      new Date('2026-10-05T10:00:00+06:30'),
    );
    const lines = await s.prisma.stock_count_items.findMany({
      where: { stock_count_id: countId },
      orderBy: { created_at: 'asc' },
    });
    expect(Object.keys(itemIds)).toStrictEqual([
      products.POMADE,
      products.HAIR_COLOUR_BLACK,
      products.SHAMPOO,
    ]);
    expect(lines).toHaveLength(3);
    for (const line of lines) {
      expect(line.expected_quantity).toBe(0);
      expect(line.counted_quantity).toBeNull();
    }
    const header = await s.prisma.stock_counts.findUniqueOrThrow({ where: { id: countId } });
    expect(header).toMatchObject({ status: 1, posted_at: null, cancelled_at: null });
    expect(await countedBefore()).toStrictEqual(before);
  });

  it('a second count in progress at the branch is refused by the partial unique index', async () => {
    await expect(
      countStarted(s.prisma, branches.B2, {}, new Date('2026-10-05T10:01:00+06:30')),
    ).rejects.toThrow(/stock_counts_one_in_progress|Unique constraint/);
  });

  it('chosen categories limit the lines; the expected quantity is the level now', async () => {
    const { itemIds } = await countStarted(
      s.prisma,
      branches.B3,
      { category_ids: [FIXTURE_IDS.productCategories.HAIR_CARE] },
      new Date('2026-10-05T10:00:00+06:30'),
    );
    expect(Object.keys(itemIds)).toStrictEqual([products.SHAMPOO]);
    const line = await s.prisma.stock_count_items.findUniqueOrThrow({
      where: { id: itemIds[products.SHAMPOO] ?? '' },
    });
    expect(line.expected_quantity).toBe(
      (await level(branches.B3, products.SHAMPOO)).quantity_on_hand,
    );
  });

  it('an INACTIVE product at 0 and an archived product are out of the set', async () => {
    await s.prisma.products.update({
      where: { id: products.HAIR_COLOUR_BLACK },
      data: { status: 0 },
    });
    const { itemIds } = await countStarted(
      s.prisma,
      branches.B1,
      {},
      new Date('2026-10-05T10:00:00+06:30'),
    );
    await s.prisma.products.update({
      where: { id: products.HAIR_COLOUR_BLACK },
      data: { status: 1 },
    });
    expect(Object.keys(itemIds)).toStrictEqual([products.POMADE, products.SHAMPOO]);
  });
});
