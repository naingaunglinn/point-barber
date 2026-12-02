import { randomUUID } from 'node:crypto';

import {
  type Mmk,
  MovementType,
  PurchaseStatus,
  StockCountStatus,
  StockTransferStatus,
  businessDateOf,
} from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';

import type { PrismaService } from '../../src/common/database/prisma.service.js';
import { openSaleWithProduct } from './inventory.js';
import { mmt } from './report-scenario.js';

// add-reports-operations task 1.7 (design "Scenario rows" — stock) — rows P1, P2, T1, T2, U1 – U3, K1, M1 and B1S
// written directly (a POSTED purchase and its PURCHASE_IN lines, a RECEIVED and a SENT transfer with their movements,
// usage, a POSTED count, a manual adjustment, a B1 sale), so the report ⑩ tests start from the levels of the design:
// B3 Pomade 12 · Hair colour black 2 · Shampoo 0, B1 Pomade −1, T2 in transit. There is NO opening count here (the
// levels of this change assume none — unlike `scenarioOpeningStock` of add-stock-levels-usage). Each movement moves
// its level row as `StockLedger.post` would; the rows meet the DB Part 6 checks (`stock_movements_business_date_chk`:
// a movement's date is the date of its `occurred_at`). Test data only, never seeded.

const { users, branches, products, suppliers, stockAdjustmentReasons } = FIXTURE_IDS;
const { B1, B3 } = branches;
const ADMIN = users.E001;
const dateColumn = (at: Date): Date => new Date(`${businessDateOf(at)}T00:00:00Z`);

interface Refs {
  purchase_item_id?: string;
  stock_transfer_item_id?: string;
  sale_item_id?: string;
  stock_count_item_id?: string;
  adjustment_reason_id?: string;
}

/** One ledger row at `at` and the level row it moves (created at 0 when missing). */
export async function move(
  prisma: PrismaService,
  spec: {
    readonly branch: string;
    readonly product: string;
    readonly type: number;
    readonly delta: number;
    readonly at: Date;
    readonly by?: string;
    readonly refs?: Refs;
  },
): Promise<string> {
  const id = randomUUID();
  await prisma.stock_movements.create({
    data: {
      id,
      branch_id: spec.branch,
      product_id: spec.product,
      movement_type: spec.type,
      quantity_delta: spec.delta,
      occurred_at: spec.at,
      business_date: dateColumn(spec.at),
      recorded_by_user_id: spec.by ?? ADMIN,
      ...spec.refs,
    },
  });
  await prisma.branch_stock_levels.upsert({
    where: { branch_id_product_id: { branch_id: spec.branch, product_id: spec.product } },
    create: {
      id: randomUUID(),
      branch_id: spec.branch,
      product_id: spec.product,
      quantity_on_hand: spec.delta,
      updated_at: spec.at,
    },
    update: { quantity_on_hand: { increment: spec.delta }, updated_at: spec.at },
  });
  return id;
}

export interface PurchaseLine {
  readonly branch: string;
  readonly product: string;
  readonly quantity: number;
  readonly unitCost: number;
}

/**
 * A POSTED purchase: `purchased_at` is the purchase date (and the date of its PURCHASE_IN movements — owner
 * OP-M5 = A), `postedAt` the day it was posted by U Kyaw Zin (P2 is dated 30/Sep and posted 02/Oct).
 */
export async function postedPurchase(
  prisma: PrismaService,
  spec: { readonly purchasedAt: Date; readonly postedAt: Date; readonly lines: readonly PurchaseLine[] },
): Promise<{ purchaseId: string; itemIds: string[] }> {
  const company = await prisma.companies.findFirstOrThrow({ select: { id: true } });
  const total = spec.lines.reduce((sum, line) => sum + BigInt(line.quantity * line.unitCost), 0n);
  const purchaseId = randomUUID();
  await prisma.purchases.create({
    data: {
      id: purchaseId,
      company_id: company.id,
      supplier_id: suppliers.SHWE_HLA,
      status: PurchaseStatus.POSTED,
      total_amount: total,
      purchased_at: spec.purchasedAt,
      business_date: dateColumn(spec.purchasedAt),
      posted_at: spec.postedAt,
      posted_by_user_id: ADMIN,
      created_by_user_id: ADMIN,
    },
  });
  const itemIds: string[] = [];
  for (const line of spec.lines) {
    const itemId = randomUUID();
    itemIds.push(itemId);
    await prisma.purchase_items.create({
      data: {
        id: itemId,
        purchase_id: purchaseId,
        branch_id: line.branch,
        product_id: line.product,
        quantity: line.quantity,
        unit_cost_amount: BigInt(line.unitCost),
      },
    });
    await move(prisma, {
      branch: line.branch,
      product: line.product,
      type: MovementType.PURCHASE_IN,
      delta: line.quantity,
      at: spec.purchasedAt,
      refs: { purchase_item_id: itemId },
    });
  }
  return { purchaseId, itemIds };
}

/**
 * A transfer of one product: SENT (the stock left the sender — TRANSFER_OUT) or RECEIVED with `received` units
 * (TRANSFER_IN at the receiver, as received) and the difference reason a short or over receipt needs.
 */
export async function movedTransfer(
  prisma: PrismaService,
  spec: {
    readonly from: string;
    readonly to: string;
    readonly product: string;
    readonly quantity: number;
    readonly sentAt: Date;
    readonly received?: { readonly quantity: number; readonly at: Date; readonly reason?: string };
  },
): Promise<{ transferId: string; itemId: string }> {
  const transferId = randomUUID();
  const itemId = randomUUID();
  const { received } = spec;
  await prisma.stock_transfers.create({
    data: {
      id: transferId,
      from_branch_id: spec.from,
      to_branch_id: spec.to,
      status: received === undefined ? StockTransferStatus.SENT : StockTransferStatus.RECEIVED,
      receiver_type: 2,
      created_by_user_id: ADMIN,
      created_at: spec.sentAt,
      updated_at: spec.sentAt,
      sent_at: spec.sentAt,
      sent_by_user_id: ADMIN,
      ...(received === undefined
        ? {}
        : { received_at: received.at, received_by_user_id: ADMIN }),
    },
  });
  await prisma.stock_transfer_items.create({
    data: {
      id: itemId,
      stock_transfer_id: transferId,
      product_id: spec.product,
      quantity_sent: spec.quantity,
      ...(received === undefined
        ? {}
        : { quantity_received: received.quantity, difference_reason: received.reason ?? null }),
    },
  });
  await move(prisma, {
    branch: spec.from,
    product: spec.product,
    type: MovementType.TRANSFER_OUT,
    delta: -spec.quantity,
    at: spec.sentAt,
    refs: { stock_transfer_item_id: itemId },
  });
  if (received !== undefined && received.quantity > 0) {
    await move(prisma, {
      branch: spec.to,
      product: spec.product,
      type: MovementType.TRANSFER_IN,
      delta: received.quantity,
      at: received.at,
      refs: { stock_transfer_item_id: itemId },
    });
  }
  return { transferId, itemId };
}

export interface StockScenario {
  readonly p1: { purchaseId: string; itemIds: string[] };
  readonly p2: { purchaseId: string; itemIds: string[] };
  readonly t1: { transferId: string; itemId: string };
  readonly t2: { transferId: string; itemId: string };
  readonly k1: { countId: string; reasonId: string };
  readonly m1MovementId: string;
}

/**
 * The stock rows of design.md "Scenario rows" on the fixture products, supplier and people. `s5ItemId` is the
 * sale item of S5 (Pomade, B3, 05/Oct 2:00 PM — row 66's `seedSalesScenario`), which gets its SALE_OUT.
 */
export async function seedStockScenario(
  prisma: PrismaService,
  input: { readonly s5ItemId: string },
): Promise<StockScenario> {
  const { POMADE, HAIR_COLOUR_BLACK, SHAMPOO } = products;
  // P2 — dated 30/Sep, posted 02/Oct: its PURCHASE_IN is a September movement.
  const p2 = await postedPurchase(prisma, {
    purchasedAt: mmt('2026-09-30', '16:00'),
    postedAt: mmt('2026-10-02', '10:00'),
    lines: [{ branch: B3, product: HAIR_COLOUR_BLACK, quantity: 5, unitCost: 9_000 }],
  });
  // P1 — posted 01/Oct: B3 Pomade 10 × 6,000, Shampoo 4 × 3,000; B1 Pomade 5 × 6,000 = 102,000.
  const p1 = await postedPurchase(prisma, {
    purchasedAt: mmt('2026-10-01', '10:00'),
    postedAt: mmt('2026-10-01', '10:05'),
    lines: [
      { branch: B3, product: POMADE, quantity: 10, unitCost: 6_000 },
      { branch: B3, product: SHAMPOO, quantity: 4, unitCost: 3_000 },
      { branch: B1, product: POMADE, quantity: 5, unitCost: 6_000 },
    ],
  });
  // T1 — B1 → B3 Pomade 4, received as 3 ("Broken in bag").
  const t1 = await movedTransfer(prisma, {
    from: B1,
    to: B3,
    product: POMADE,
    quantity: 4,
    sentAt: mmt('2026-10-02', '11:00'),
    received: { quantity: 3, at: mmt('2026-10-03', '10:00'), reason: 'Broken in bag' },
  });
  // U1 – U3 — usage: Ko Aung, Ko Min, Ko Aung.
  await move(prisma, {
    branch: B3,
    product: HAIR_COLOUR_BLACK,
    type: MovementType.USAGE_OUT,
    delta: -1,
    at: mmt('2026-10-03', '11:00'),
    by: users.E004,
  });
  await move(prisma, {
    branch: B3,
    product: SHAMPOO,
    type: MovementType.USAGE_OUT,
    delta: -1,
    at: mmt('2026-10-04', '10:00'),
    by: users.E005,
  });
  // B1S — a B1 sale of Pomade 2 on 04/Oct 12:00 (B1 Pomade 5 − 4 − 2 = −1).
  const b1Sale = await openSaleWithProduct(prisma, {
    branch: B1,
    product: POMADE,
    quantity: 2,
    listPrice: 12_000n as Mmk,
  });
  await move(prisma, {
    branch: B1,
    product: POMADE,
    type: MovementType.SALE_OUT,
    delta: -2,
    at: mmt('2026-10-04', '12:00'),
    refs: { sale_item_id: b1Sale.itemId },
  });
  // K1 — Ma Hnin's whole-branch count of B3, posted 04/Oct 4:00 PM: Hair colour black expected 4 counted 3
  // ("Missing" — a reason typed for this scenario), Pomade 13 / 13, Shampoo 3 / 3.
  const company = await prisma.companies.findFirstOrThrow({ select: { id: true } });
  const reasonId = randomUUID();
  await prisma.stock_adjustment_reasons.create({
    data: { id: reasonId, company_id: company.id, name_mm: 'Missing', name_en: 'Missing' },
  });
  const countId = randomUUID();
  const countedAt = mmt('2026-10-04', '16:00');
  await prisma.stock_counts.create({
    data: {
      id: countId,
      branch_id: B3,
      status: StockCountStatus.POSTED,
      started_at: mmt('2026-10-04', '15:30'),
      started_by_user_id: users.E002,
      posted_at: countedAt,
      posted_by_user_id: users.E002,
    },
  });
  const lines = [
    { product: HAIR_COLOUR_BLACK, expected: 4, counted: 3, reason: reasonId },
    { product: POMADE, expected: 13, counted: 13, reason: null },
    { product: SHAMPOO, expected: 3, counted: 3, reason: null },
  ];
  for (const line of lines) {
    const itemId = randomUUID();
    await prisma.stock_count_items.create({
      data: {
        id: itemId,
        stock_count_id: countId,
        product_id: line.product,
        expected_quantity: line.expected,
        counted_quantity: line.counted,
        adjustment_reason_id: line.reason,
      },
    });
    if (line.counted !== line.expected) {
      await move(prisma, {
        branch: B3,
        product: line.product,
        type: MovementType.COUNT_ADJUST,
        delta: line.counted - line.expected,
        at: countedAt,
        by: users.E002,
        refs: { stock_count_item_id: itemId },
      });
    }
  }
  // S5's Pomade line (row 66) leaves the shelf on 05/Oct 2:00 PM.
  await move(prisma, {
    branch: B3,
    product: POMADE,
    type: MovementType.SALE_OUT,
    delta: -1,
    at: mmt('2026-10-05', '14:00'),
    refs: { sale_item_id: input.s5ItemId },
  });
  await move(prisma, {
    branch: B3,
    product: SHAMPOO,
    type: MovementType.USAGE_OUT,
    delta: -1,
    at: mmt('2026-10-05', '15:00'),
    by: users.E004,
  });
  // M1 — Ma Hnin writes Hair colour black −1 off as "Damaged" on 05/Oct 4:30 PM.
  const m1MovementId = await move(prisma, {
    branch: B3,
    product: HAIR_COLOUR_BLACK,
    type: MovementType.MANUAL_ADJUST,
    delta: -1,
    at: mmt('2026-10-05', '16:30'),
    by: users.E002,
    refs: { adjustment_reason_id: stockAdjustmentReasons.DAMAGED },
  });
  // T2 — B3 → B1 Shampoo 2, sent 05/Oct 5:00 PM and still in transit.
  const t2 = await movedTransfer(prisma, {
    from: B3,
    to: B1,
    product: SHAMPOO,
    quantity: 2,
    sentAt: mmt('2026-10-05', '17:00'),
  });
  return { p1, p2, t1, t2, k1: { countId, reasonId }, m1MovementId };
}
