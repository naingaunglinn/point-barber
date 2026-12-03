import { randomUUID } from 'node:crypto';

import {
  type Mmk,
  MovementType,
  ProductStatus,
  StockCountStatus,
  businessDateOf,
} from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';

import type { PrismaService } from '../../src/common/database/prisma.service.js';
import { openSaleWithProduct, sentTransfer, draftPurchase } from './inventory.js';

// add-stock-levels-usage task 1.6 (design D3 "Scenario rows"): the rows of the changes that are not on `main`
// yet — counts, transfers, sales, attendance records, shifts — inserted with SQL, so each pull request of this
// change is green on its own. `openingCount` writes what the go-live count of #60 will write through
// `StockLedger.post` (P6-RULE-16): a POSTED count, one COUNT_ADJUST per item and the level row at the counted
// quantity. Test data only.

const ADMIN = FIXTURE_IDS.users.E001;
const { branches, products } = FIXTURE_IDS;
const GO_LIVE = new Date('2026-10-01T09:00:00+06:30');

/** The MMT `date` column of an instant (CG-TIME-02). */
const dateColumn = (at: Date): Date => new Date(`${businessDateOf(at)}T00:00:00Z`);

/** Product key → counted quantity, as the scenario table writes it. */
export type Counted = Readonly<Record<string, number>>;

/**
 * The opening stock of a branch (design "Scenario rows"): a POSTED `stock_counts` row started and posted by
 * U Kyaw Zin at `at` (default 01/Oct/2026 9:00 AM) whose items expected 0, one COUNT_ADJUST per item with
 * `occurred_at` = the post time, and the level row at the counted quantity. `lowNotified` sets
 * `low_stock_notified_at` on the rows the count left low, as a real post would have (B1 Pomade).
 */
export async function openingCount(
  prisma: PrismaService,
  branch: string,
  counted: Counted,
  options: { readonly at?: Date; readonly lowNotified?: readonly string[] } = {},
): Promise<{ countId: string; itemIds: Record<string, string> }> {
  const at = options.at ?? GO_LIVE;
  const countId = randomUUID();
  await prisma.stock_counts.create({
    data: {
      id: countId,
      branch_id: branch,
      status: StockCountStatus.POSTED,
      started_at: at,
      started_by_user_id: ADMIN,
      posted_at: at,
      posted_by_user_id: ADMIN,
    },
  });
  const itemIds: Record<string, string> = {};
  for (const [product, quantity] of Object.entries(counted)) {
    const productId = productIdOf(product);
    const itemId = randomUUID();
    itemIds[product] = itemId;
    await prisma.stock_count_items.create({
      data: {
        id: itemId,
        stock_count_id: countId,
        product_id: productId,
        expected_quantity: 0,
        counted_quantity: quantity,
      },
    });
    if (quantity !== 0) {
      await prisma.stock_movements.create({
        data: {
          id: randomUUID(),
          branch_id: branch,
          product_id: productId,
          movement_type: MovementType.COUNT_ADJUST,
          quantity_delta: quantity,
          stock_count_item_id: itemId,
          occurred_at: at,
          business_date: dateColumn(at),
          recorded_by_user_id: ADMIN,
        },
      });
    }
    await prisma.branch_stock_levels.create({
      data: {
        id: randomUUID(),
        branch_id: branch,
        product_id: productId,
        quantity_on_hand: quantity,
        low_stock_notified_at: options.lowNotified?.includes(product) === true ? at : null,
        updated_at: at,
      },
    });
  }
  return { countId, itemIds };
}

/**
 * A count in progress at `branch` started at `at` by U Kyaw Zin (add-stock-counts design D3 "Scenario rows"): the
 * header (`status` 1, `stock_counts_one_in_progress` decides a second one) and one line per product of the
 * P6-RULE-10 set — ACTIVE products, and INACTIVE ones whose level is not 0, never an archived one — limited to
 * `category_ids` when given. Each line's `expected_quantity` is the branch level now (0 without a row),
 * `counted_quantity` is null, and the lines are inserted in category `sort_order`, `name_mm`, id order. No level
 * row and no movement is written, as `CountStart` does not. Test data only.
 */
export async function countStarted(
  prisma: PrismaService,
  branch: string,
  options: { readonly category_ids?: readonly string[] },
  at: Date,
): Promise<{ countId: string; itemIds: Record<string, string> }> {
  const categoryIds = options.category_ids ?? [];
  const products = await prisma.products.findMany({
    where: {
      archived_at: null,
      ...(categoryIds.length > 0 ? { category_id: { in: [...categoryIds] } } : {}),
    },
    include: { product_categories: { select: { sort_order: true } } },
  });
  const levels = new Map(
    (await prisma.branch_stock_levels.findMany({ where: { branch_id: branch } })).map((row) => [
      row.product_id,
      row.quantity_on_hand,
    ]),
  );
  const lines = products
    .map((product) => ({ product, expected: levels.get(product.id) ?? 0 }))
    .filter(({ product, expected }) => product.status === ProductStatus.ACTIVE || expected !== 0)
    .sort(
      (a, b) =>
        a.product.product_categories.sort_order - b.product.product_categories.sort_order ||
        a.product.name_mm.localeCompare(b.product.name_mm) ||
        a.product.id.localeCompare(b.product.id),
    );
  const countId = randomUUID();
  await prisma.stock_counts.create({
    data: {
      id: countId,
      branch_id: branch,
      status: StockCountStatus.IN_PROGRESS,
      started_at: at,
      started_by_user_id: ADMIN,
      created_at: at,
      updated_at: at,
    },
  });
  const itemIds: Record<string, string> = {};
  for (const { product, expected } of lines) {
    const itemId = randomUUID();
    itemIds[product.id] = itemId;
    await prisma.stock_count_items.create({
      data: {
        id: itemId,
        stock_count_id: countId,
        product_id: product.id,
        expected_quantity: expected,
        created_at: at,
        updated_at: at,
      },
    });
  }
  return { countId, itemIds };
}

/** The fixture product id of a key such as `POMADE`. */
function productIdOf(key: string): string {
  const id = (products as Record<string, string | undefined>)[key];
  if (id === undefined) throw new Error(`no fixture product ${key}`);
  return id;
}

/** The scenario's opening stock: B3 Pomade 5, Hair colour black 3, Shampoo 3; B1 Pomade 2 (low, notified). */
export async function scenarioOpeningStock(prisma: PrismaService): Promise<void> {
  await openingCount(prisma, branches.B3, { POMADE: 5, HAIR_COLOUR_BLACK: 3, SHAMPOO: 3 });
  await openingCount(prisma, branches.B1, { POMADE: 2 }, { lowNotified: ['POMADE'] });
}

/**
 * Archives every generated shift of `date` (`2026-10-05`) of `300-schedule-patterns` first, as spec-fixtures
 * §10.2 does for the booking-side tests, so a scenario's shifts are only the ones it names.
 */
export async function clearShifts(prisma: PrismaService, date: string, at: Date): Promise<number> {
  const { count } = await prisma.schedule_shifts.updateMany({
    where: { shift_date: new Date(`${date}T00:00:00Z`), archived_at: null },
    data: { archived_at: at },
  });
  return count;
}

/** An open attendance record: Ko Aung at B3 since 9:02 AM on 05/Oct/2026 (a manual entry — the DB's method 2). */
export async function openAttendance(
  prisma: PrismaService,
  spec: { readonly employee: string; readonly branch: string; readonly since: Date },
): Promise<string> {
  const id = randomUUID();
  await prisma.attendance_records.create({
    data: {
      id,
      employee_id: spec.employee,
      branch_id: spec.branch,
      business_date: dateColumn(spec.since),
      clock_in_at: spec.since,
      method: 2,
      manual_reason: 1,
      entered_by_user_id: ADMIN,
    },
  });
  return id;
}

/** A `schedule_shifts` row for the employee at the branch: 9:00 AM – 6:00 PM MMT on `date` (Ko Min at B3). */
export async function shift(
  prisma: PrismaService,
  spec: { readonly employee: string; readonly branch: string; readonly date: string },
): Promise<string> {
  const id = randomUUID();
  await prisma.schedule_shifts.create({
    data: {
      id,
      employee_id: spec.employee,
      branch_id: spec.branch,
      shift_date: new Date(`${spec.date}T00:00:00Z`),
      starts_at: new Date(`${spec.date}T09:00:00+06:30`),
      ends_at: new Date(`${spec.date}T18:00:00+06:30`),
      source: 2,
    },
  });
  return id;
}

/** Sets the cached quantity without a movement — the nightly check's scenario (Pomade at B3 to 7, ledger 5). */
export async function corruptLevel(
  prisma: PrismaService,
  spec: { readonly branch: string; readonly product: string; readonly quantity: number },
): Promise<void> {
  await prisma.branch_stock_levels.updateMany({
    where: { branch_id: spec.branch, product_id: spec.product },
    data: { quantity_on_hand: spec.quantity },
  });
}

/**
 * A SALE_OUT movement for a product line of an OPEN sale, at `at` (a backdated one shifts the balances after
 * it — S7: 9:30 AM, quantity 1); it moves the level as `StockLedger.post` would.
 */
export async function saleOutMovement(
  prisma: PrismaService,
  spec: {
    readonly branch: string;
    readonly product: string;
    readonly quantity: number;
    readonly at: Date;
    readonly listPrice?: Mmk;
  },
): Promise<{ movementId: string; saleId: string; itemId: string }> {
  const { saleId, itemId } = await openSaleWithProduct(prisma, {
    branch: spec.branch,
    product: spec.product,
    quantity: spec.quantity,
    listPrice: spec.listPrice ?? (12_000n as Mmk),
  });
  const movementId = randomUUID();
  await prisma.stock_movements.create({
    data: {
      id: movementId,
      branch_id: spec.branch,
      product_id: spec.product,
      movement_type: MovementType.SALE_OUT,
      quantity_delta: -spec.quantity,
      sale_item_id: itemId,
      occurred_at: spec.at,
      business_date: dateColumn(spec.at),
      recorded_by_user_id: ADMIN,
    },
  });
  await prisma.branch_stock_levels.updateMany({
    where: { branch_id: spec.branch, product_id: spec.product },
    data: { quantity_on_hand: { decrement: spec.quantity } },
  });
  return { movementId, saleId, itemId };
}

/**
 * A SENT transfer B1 → B3 carrying 2 Pomade with its TRANSFER_OUT movement at the sender (the receiving side
 * is written at RECEIVE): the movement label `B1 → B3` and the `incoming_quantity` at B3.
 */
export async function transferPair(
  prisma: PrismaService,
  spec: {
    readonly from: string;
    readonly to: string;
    readonly product: string;
    readonly quantity: number;
    readonly at: Date;
  },
): Promise<{ transferId: string; itemId: string; movementId: string }> {
  const { transferId, itemIds } = await sentTransfer(prisma, {
    from: spec.from,
    to: spec.to,
    items: [{ product: spec.product, quantity: spec.quantity }],
    at: spec.at,
  });
  const itemId = itemIds[0] ?? '';
  const movementId = randomUUID();
  await prisma.stock_movements.create({
    data: {
      id: movementId,
      branch_id: spec.from,
      product_id: spec.product,
      movement_type: MovementType.TRANSFER_OUT,
      quantity_delta: -spec.quantity,
      stock_transfer_item_id: itemId,
      occurred_at: spec.at,
      business_date: dateColumn(spec.at),
      recorded_by_user_id: ADMIN,
    },
  });
  await prisma.branch_stock_levels.updateMany({
    where: { branch_id: spec.from, product_id: spec.product },
    data: { quantity_on_hand: { decrement: spec.quantity } },
  });
  return { transferId, itemId, movementId };
}

/** A PURCHASE_IN movement of a DRAFT purchase line (Hair colour black × 5 at B3 — the invoice reference label). */
export async function purchaseIn(
  prisma: PrismaService,
  spec: {
    readonly branch: string;
    readonly product: string;
    readonly quantity: number;
    readonly at: Date;
  },
): Promise<{ purchaseId: string; itemId: string; movementId: string }> {
  const { purchaseId, itemIds } = await draftPurchase(prisma, {
    lines: [
      {
        branch: spec.branch,
        product: spec.product,
        quantity: spec.quantity,
        unitCost: 9_000n as Mmk,
      },
    ],
    purchasedAt: spec.at,
  });
  const itemId = itemIds[0] ?? '';
  const movementId = randomUUID();
  await prisma.stock_movements.create({
    data: {
      id: movementId,
      branch_id: spec.branch,
      product_id: spec.product,
      movement_type: MovementType.PURCHASE_IN,
      quantity_delta: spec.quantity,
      purchase_item_id: itemId,
      occurred_at: spec.at,
      business_date: dateColumn(spec.at),
      recorded_by_user_id: ADMIN,
    },
  });
  await prisma.branch_stock_levels.updateMany({
    where: { branch_id: spec.branch, product_id: spec.product },
    data: { quantity_on_hand: { increment: spec.quantity } },
  });
  return { purchaseId, itemId, movementId };
}
