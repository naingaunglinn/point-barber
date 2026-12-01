import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';

import { type Mmk, MovementType, businessDateOf } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { sqlStateOf } from '../src/common/database/errors.js';
import { PrismaService } from '../src/common/database/prisma.service.js';
import { TransactionRunner } from '../src/common/database/transaction-runner.js';
import { type DomainEvent, DomainEvents } from '../src/common/events/domain-events.js';
import { BackgroundTasks } from '../src/common/http/background-tasks.js';
import {
  type MovementInput,
  StockLedger,
  assertMovementShape,
} from '../src/modules/inventory/index.js';
import { openSaleWithProduct } from './builders/inventory.js';
import { clearShifts, scenarioOpeningStock } from './builders/stock.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-stock-levels-usage tasks 2.2 / 2.3 — spec "Every stock change is one movement in an append-only ledger",
// "Stock writes lock the level rows last, in one order" and "Stock never blocks work" (P6-RULE-02 / 03 / 12 ·
// D-STK-06 · design D4 · D5 · CG-DB-06): one movement per input, the level row created at 0, the cache moved,
// the warnings per touched row, `source` of the first movement, a double reference → 409, the append-only
// trigger, events only on commit, the lock order under a soak, the archive race. Monday 05/Oct/2026 10:00 AM MMT;
// opening stock B3 Pomade 5, Hair colour black 3, Shampoo 3; B1 Pomade 2 (design "Scenario rows"). The ledger
// is append-only, so rows accumulate in this file's database: each test reads its own (branch, product) pair
// or the difference.
const { branches, products, users, stockAdjustmentReasons } = FIXTURE_IDS;
const NOW = new Date('2026-10-05T10:00:00+06:30');

let s: SeededApp;
let prisma: PrismaService;
let runner: TransactionRunner;
let ledger: StockLedger;
let events: DomainEvents;
let background: BackgroundTasks;
const changed: DomainEvent[] = [];

beforeAll(async () => {
  s = await seededApp(NOW, { poolSize: 16 });
  prisma = s.prisma;
  runner = s.app.get(TransactionRunner);
  ledger = s.app.get(StockLedger);
  events = s.app.get(DomainEvents);
  background = s.app.get(BackgroundTasks);
  events.on('stock.changed', (event) => {
    changed.push(event);
  });
  await clearShifts(prisma, '2026-10-05', NOW);
  await scenarioOpeningStock(prisma);
}, 60_000);
afterAll(() => s.close());

const usage = (branch: string, product: string, quantity: number, at = NOW): MovementInput => ({
  branch_id: branch,
  product_id: product,
  movement_type: MovementType.USAGE_OUT,
  quantity_delta: -quantity,
  occurred_at: at,
});
const adjust = (
  branch: string,
  product: string,
  delta: number,
  at = NOW,
  reason: string = stockAdjustmentReasons.ENTRY_ERROR,
): MovementInput => ({
  branch_id: branch,
  product_id: product,
  movement_type: MovementType.MANUAL_ADJUST,
  quantity_delta: delta,
  adjustment_reason_id: reason,
  occurred_at: at,
});
const post = (...movements: MovementInput[]) =>
  runner.run((tx) => ledger.post(tx, users.E001, movements));
const level = (branch: string, product: string) =>
  prisma.branch_stock_levels.findFirstOrThrow({
    where: { branch_id: branch, product_id: product },
  });
const movementsOf = (branch: string, product: string) =>
  prisma.stock_movements.findMany({
    where: { branch_id: branch, product_id: product },
    orderBy: { created_at: 'asc' },
  });

describe('add-stock-levels-usage · inventory · Every stock change is one movement in an append-only ledger', () => {
  it('Scenario: A usage writes one movement and moves the cache (Shampoo at B3, 3 − 1)', async () => {
    const result = await post(usage(branches.B3, products.SHAMPOO, 1));
    expect(result.movements).toHaveLength(1);
    const rows = await movementsOf(branches.B3, products.SHAMPOO);
    const written = rows.find((row) => row.id === result.movements[0]?.id);
    expect(written).toMatchObject({
      movement_type: 6,
      quantity_delta: -1,
      recorded_by_user_id: users.E001,
    });
    expect(businessDateOf(written?.business_date ?? NOW)).toBe('2026-10-05');
    expect((await level(branches.B3, products.SHAMPOO)).quantity_on_hand).toBe(2);
  });

  it('Scenario: The first movement of a pair creates its level row (Shampoo at B2 +4 → 4)', async () => {
    expect(
      await prisma.branch_stock_levels.count({
        where: { branch_id: branches.B2, product_id: products.SHAMPOO },
      }),
    ).toBe(0);
    await post(adjust(branches.B2, products.SHAMPOO, 4));
    expect((await level(branches.B2, products.SHAMPOO)).quantity_on_hand).toBe(4);
  });

  it('Scenario: A movement late in the evening keeps its Myanmar date', async () => {
    const late = await post(
      adjust(branches.B2, products.HAIR_COLOUR_BLACK, 1, new Date('2026-10-05T23:59:00+06:30')),
    );
    const next = await post(
      adjust(branches.B2, products.HAIR_COLOUR_BLACK, 1, new Date('2026-10-06T00:00:00+06:30')),
    );
    const dates = await Promise.all(
      [late, next].map(async (result) => {
        const row = await prisma.stock_movements.findUniqueOrThrow({
          where: { id: result.movements[0]?.id ?? '' },
        });
        return businessDateOf(row.business_date);
      }),
    );
    expect(dates).toStrictEqual(['2026-10-05', '2026-10-06']);
  });

  it('Scenario: The ledger refuses an update and a delete (trigger stock_movements_no_update)', async () => {
    const [row] = await movementsOf(branches.B3, products.SHAMPOO);
    const id = row?.id ?? '';
    await expect(
      prisma.$executeRaw`UPDATE stock_movements SET quantity_delta = -9 WHERE id = ${id}::uuid`,
    ).rejects.toThrow(/append-only/);
    // hard-delete: D-DAT-05 — the immutability test: the trigger must refuse this statement
    const deleting = prisma.$executeRaw`DELETE FROM stock_movements WHERE id = ${id}::uuid`;
    await expect(deleting).rejects.toThrow(/append-only/);
    expect((await prisma.stock_movements.findUniqueOrThrow({ where: { id } })).quantity_delta).toBe(
      row?.quantity_delta,
    );
  });

  it('one movement per input, in input order; two movements of one pair add up', async () => {
    const before = (await level(branches.B3, products.HAIR_COLOUR_BLACK)).quantity_on_hand;
    const result = await post(
      usage(branches.B3, products.HAIR_COLOUR_BLACK, 1),
      adjust(branches.B3, products.HAIR_COLOUR_BLACK, 3),
    );
    expect(result.movements.map((movement) => movement.quantity_delta)).toStrictEqual([-1, 3]);
    expect(result.levels).toHaveLength(1);
    expect(result.levels[0]?.quantity_on_hand).toBe(before + 2);
    expect((await level(branches.B3, products.HAIR_COLOUR_BLACK)).quantity_on_hand).toBe(
      before + 2,
    );
  });

  it('an unknown product is 404 and nothing is written', async () => {
    const before = await prisma.stock_movements.count();
    await expect(post(usage(branches.B3, randomUUID(), 1))).rejects.toMatchObject({
      code: 'not_found',
      status: 404,
    });
    expect(await prisma.stock_movements.count()).toBe(before);
  });

  it('a movement the database would refuse is a bug (not a client answer) and writes nothing', async () => {
    const before = await prisma.stock_movements.count();
    await expect(
      post({ ...usage(branches.B3, products.SHAMPOO, 1), quantity_delta: 1 }),
    ).rejects.toThrow(/stock movement shape/);
    expect(await prisma.stock_movements.count()).toBe(before);
  });
});

describe('add-stock-levels-usage · inventory · Stock never blocks work', () => {
  it('Scenario: Below zero with a warning (Pomade at B3, 5 − 6 = −1)', async () => {
    const result = await post(usage(branches.B3, products.POMADE, 6));
    expect(result.levels[0]?.quantity_on_hand).toBe(-1);
    expect(result.warnings).toStrictEqual([
      {
        code: 'negative_stock',
        params: { branch_id: branches.B3, product_id: products.POMADE, quantity_on_hand: -1 },
      },
    ]);
  });

  it('Scenario: Low stock warns (Shampoo at B1, 0 + 3 − 1 = 2 at threshold 2)', async () => {
    await post(adjust(branches.B1, products.SHAMPOO, 3));
    const result = await post(usage(branches.B1, products.SHAMPOO, 1));
    expect(result.warnings).toStrictEqual([
      {
        code: 'low_stock',
        params: {
          branch_id: branches.B1,
          product_id: products.SHAMPOO,
          quantity_on_hand: 2,
          threshold: 2,
        },
      },
    ]);
  });

  it('Scenario: Above the threshold, no warning (Hair colour black at B1, 0 + 6 − 1 = 5)', async () => {
    await post(adjust(branches.B1, products.HAIR_COLOUR_BLACK, 6));
    const result = await post(usage(branches.B1, products.HAIR_COLOUR_BLACK, 1));
    expect(result.levels[0]?.quantity_on_hand).toBe(5);
    expect(result.warnings).toStrictEqual([]);
  });

  it('one warning per touched row, on every write that leaves it negative (SL7 ★)', async () => {
    const result = await post(
      usage(branches.B3, products.POMADE, 1),
      usage(branches.B1, products.HAIR_COLOUR_BLACK, 1),
      adjust(branches.B1, products.SHAMPOO, -1),
    );
    expect(
      result.warnings.map((warning) => [warning.code, warning.params?.product_id]),
    ).toStrictEqual([
      ['negative_stock', products.POMADE],
      ['low_stock', products.SHAMPOO],
    ]);
  });

  it('low_stock_notified_at: set at the crossing, kept while low, cleared above (design D6)', async () => {
    // Hair colour black at B2 has 2 (adjusted above) and the product default 2: low, notified at the first write.
    const pair = [branches.B2, products.HAIR_COLOUR_BLACK] as const;
    const first = await level(...pair);
    expect(first.low_stock_notified_at).not.toBeNull();
    const down = await post(usage(...pair, 1));
    expect(down.crossings).toStrictEqual([]);
    expect((await level(...pair)).low_stock_notified_at?.getTime()).toBe(
      first.low_stock_notified_at?.getTime(),
    );
    const up = await post(adjust(...pair, 10));
    expect(up.crossings).toStrictEqual([]);
    expect((await level(...pair)).low_stock_notified_at).toBeNull();
    const again = await post(usage(...pair, 10));
    expect(again.crossings).toMatchObject([
      { branch_id: branches.B2, product_id: products.HAIR_COLOUR_BLACK, threshold: 2 },
    ]);
    expect((await level(...pair)).low_stock_notified_at?.getTime()).toBe(NOW.getTime());
  });
});

describe('add-stock-levels-usage · inventory · Every stock change — references and events', () => {
  it('a second movement of one sale item is 409 invalid_transition and the first stays', async () => {
    const { itemId } = await openSaleWithProduct(prisma, {
      branch: branches.B3,
      product: products.POMADE,
      listPrice: 12_000n as Mmk,
    });
    const sale = (): MovementInput => ({
      branch_id: branches.B3,
      product_id: products.POMADE,
      movement_type: MovementType.SALE_OUT,
      quantity_delta: -1,
      ref: { sale_item_id: itemId },
      occurred_at: NOW,
    });
    const before = (await level(branches.B3, products.POMADE)).quantity_on_hand;
    await post(sale());
    await expect(post(sale())).rejects.toMatchObject({
      code: 'invalid_transition',
      status: 409,
    });
    expect(await prisma.stock_movements.count({ where: { sale_item_id: itemId } })).toBe(1);
    expect((await level(branches.B3, products.POMADE)).quantity_on_hand).toBe(before - 1);
  });

  it('collects stock.changed per touched branch with ids and the source of the first movement', async () => {
    changed.length = 0;
    await post(
      usage(branches.B3, products.SHAMPOO, 1),
      adjust(branches.B1, products.SHAMPOO, 1),
      adjust(branches.B3, products.POMADE, 1),
    );
    await background.drain();
    expect(changed.map((event) => event.payload)).toStrictEqual([
      { branch_id: branches.B3, product_ids: [products.SHAMPOO, products.POMADE], source: 'usage' },
      { branch_id: branches.B1, product_ids: [products.SHAMPOO], source: 'usage' },
    ]);
  });

  it('events are delivered only on commit: a rolled-back post collects nothing that is delivered', async () => {
    changed.length = 0;
    await expect(
      runner.run(async (tx) => {
        await ledger.post(tx, users.E001, [usage(branches.B3, products.SHAMPOO, 1)]);
        throw new Error('rolled back');
      }),
    ).rejects.toThrow('rolled back');
    await background.drain();
    expect(changed).toStrictEqual([]);
  });

  it('a rolled-back post leaves the cache and the ledger as they were', async () => {
    const before = (await level(branches.B3, products.SHAMPOO)).quantity_on_hand;
    const count = await prisma.stock_movements.count();
    await expect(
      runner.run(async (tx) => {
        await ledger.post(tx, users.E001, [usage(branches.B3, products.SHAMPOO, 1)]);
        throw new Error('rolled back');
      }),
    ).rejects.toThrow();
    expect((await level(branches.B3, products.SHAMPOO)).quantity_on_hand).toBe(before);
    expect(await prisma.stock_movements.count()).toBe(count);
  });
});

describe('MovementInput shape ⇔ stock_movements_type_refs_chk (design D5 step 2)', () => {
  const REFS = [
    null,
    'purchase_item_id',
    'stock_transfer_item_id',
    'sale_item_id',
    'refund_item_id',
    'stock_count_item_id',
  ] as const;

  /**
   * Every (type × sign × reference × reason) is inserted inside one transaction that is rolled back at the
   * end (the ledger is append-only, so nothing may be left), each attempt behind a savepoint. A random foreign
   * key makes a row the CHECK accepts fail later (23503) — or insert, for the two types without a reference;
   * a row the CHECK refuses fails first with 23514.
   */
  it('accepts exactly the combinations the database accepts', async () => {
    const mismatches: string[] = [];
    const Rollback = new Error('rollback');
    await expect(
      prisma.$transaction(
        async (tx) => {
          for (const type of Object.values(MovementType)) {
            for (const delta of [-2, 2]) {
              for (const ref of REFS) {
                for (const reason of [false, true]) {
                  const input: MovementInput = {
                    branch_id: branches.B3,
                    product_id: products.POMADE,
                    movement_type: type,
                    quantity_delta: delta,
                    ...(ref === null
                      ? {}
                      : { ref: { [ref]: randomUUID() } as MovementInput['ref'] }),
                    ...(reason ? { adjustment_reason_id: stockAdjustmentReasons.LOST } : {}),
                    occurred_at: NOW,
                  };
                  let ours = true;
                  try {
                    assertMovementShape(input);
                  } catch {
                    ours = false;
                  }
                  const refId = (column: string) => (ref === column ? randomUUID() : null);
                  await tx.$executeRaw`SAVEPOINT shape`;
                  let database = true;
                  try {
                    await tx.$executeRaw`
                      INSERT INTO stock_movements (id, branch_id, product_id, movement_type, quantity_delta,
                        purchase_item_id, stock_transfer_item_id, sale_item_id, refund_item_id,
                        stock_count_item_id, adjustment_reason_id, occurred_at, business_date,
                        recorded_by_user_id)
                      VALUES (${randomUUID()}::uuid, ${branches.B3}::uuid, ${products.POMADE}::uuid, ${type},
                        ${delta}, ${refId('purchase_item_id')}::uuid, ${refId('stock_transfer_item_id')}::uuid,
                        ${refId('sale_item_id')}::uuid, ${refId('refund_item_id')}::uuid,
                        ${refId('stock_count_item_id')}::uuid,
                        ${reason ? stockAdjustmentReasons.LOST : null}::uuid, ${NOW}, '2026-10-05'::date,
                        ${users.E001}::uuid)`;
                  } catch (error) {
                    database = sqlStateOf(error) !== '23514';
                  }
                  await tx.$executeRaw`ROLLBACK TO SAVEPOINT shape`;
                  if (ours !== database) mismatches.push(`${type}/${delta}/${ref}/${reason}`);
                }
              }
            }
          }
          throw Rollback;
        },
        { timeout: 50_000 },
      ),
    ).rejects.toBe(Rollback);
    expect(mismatches).toStrictEqual([]);
  }, 60_000);
});

describe('add-stock-levels-usage · inventory · Stock writes lock the level rows last, in one order', () => {
  it('Scenario: Mixed writes on the same rows never deadlock (30 calls, two branches)', async () => {
    const pairs = [
      [branches.B3, products.POMADE],
      [branches.B3, products.SHAMPOO],
      [branches.B1, products.POMADE],
      [branches.B1, products.SHAMPOO],
    ] as const;
    const before = await Promise.all(pairs.map(([b, p]) => level(b, p)));
    const calls = Array.from({ length: 30 }, (_, index) => {
      const [b1, p1] = pairs[index % 4] ?? pairs[0];
      const [b2, p2] = pairs[(index + 1) % 4] ?? pairs[0];
      if (index % 3 === 0) return [usage(b1, p1, 1)];
      if (index % 3 === 1) return [adjust(b1, p1, 2)];
      // A two-pair call in the opposite order of the next call's: the sort makes both take one order.
      return index % 2 === 0
        ? [usage(b1, p1, 1), adjust(b2, p2, 1)]
        : [adjust(b2, p2, 1), usage(b1, p1, 1)];
    });
    const results = await Promise.allSettled(calls.map((movements) => post(...movements)));
    const failed = results.filter((result) => result.status === 'rejected');
    expect(failed.map((result) => sqlStateOf(result.reason))).not.toContain('40P01');
    expect(failed).toHaveLength(0);
    const expected = new Map<string, number>();
    for (const movement of calls.flat()) {
      const key = `${movement.branch_id}:${movement.product_id}`;
      expected.set(key, (expected.get(key) ?? 0) + movement.quantity_delta);
    }
    for (const [index, [branch, product]] of pairs.entries()) {
      const after = await level(branch, product);
      expect(after.quantity_on_hand - (before[index]?.quantity_on_hand ?? 0)).toBe(
        expected.get(`${branch}:${product}`),
      );
    }
  }, 60_000);
});

describe('StockLedger.lock', () => {
  it('returns the rows in the order given, and locking twice in one transaction is harmless', async () => {
    const pairs = [
      { branch_id: branches.B3, product_id: products.SHAMPOO },
      { branch_id: branches.B1, product_id: products.SHAMPOO },
    ];
    const [once, twice] = await runner.run(async (tx) => {
      const first = await ledger.lock(tx, pairs);
      const second = await ledger.lock(tx, pairs);
      return [first, second] as const;
    });
    expect(once.map((row) => row.branch_id)).toStrictEqual([branches.B3, branches.B1]);
    expect(twice.map((row) => row.id)).toStrictEqual(once.map((row) => row.id));
    expect(once.map((row) => row.created)).toStrictEqual([false, false]);
  });

  it('hands over the product facts read under its lock: status, archive state, default threshold', async () => {
    const [row] = await runner.run((tx) =>
      ledger.lock(tx, [{ branch_id: branches.B3, product_id: products.SHAMPOO }]),
    );
    expect(row).toMatchObject({
      product_status: 1,
      product_archived_at: null,
      default_low_stock_threshold: 2,
    });
  });
});

// Last in the file: it archives Pomade.
describe('add-stock-levels-usage · inventory · An archive and a usage race (design D4 · Dev 2 review of #51)', () => {
  it('Scenario: An archive and a usage on a pair without a level row serialise on the product row', async () => {
    // The archive of add-product-catalogue takes the product FOR UPDATE and then the level rows FOR SHARE (its
    // design D4); the ledger takes the product FOR SHARE first, so the two meet on the product row even where
    // the pair has no level row yet: Pomade at B2, the one pair no earlier test of this file wrote.
    const pair = { branch_id: branches.B2, product_id: products.POMADE };
    expect(await prisma.branch_stock_levels.count({ where: pair })).toBe(0);
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let archiverHolds: () => void = () => undefined;
    const holding = new Promise<void>((resolve) => {
      archiverHolds = resolve;
    });
    const archiver = prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM products WHERE id = ${pair.product_id}::uuid FOR UPDATE`;
        archiverHolds();
        await held;
        await tx.$executeRaw`UPDATE products SET archived_at = ${NOW} WHERE id = ${pair.product_id}::uuid`;
      },
      { timeout: 20_000 },
    );
    await holding;
    let resolved = false;
    const locking = runner
      .run((tx) => ledger.lock(tx, [pair]))
      .then((rows) => {
        resolved = true;
        return rows;
      });
    await sleep(500);
    expect(resolved).toBe(false);
    release();
    await archiver;
    const [row] = await locking;
    // The level row was created at 0 by the lock, and the caller reads the archive after its locks and
    // answers 422 `product_archived` (task 3.3) — the usage never commits against an archived product.
    expect(row?.created).toBe(true);
    expect(row?.product_archived_at).not.toBeNull();
  }, 30_000);
});
