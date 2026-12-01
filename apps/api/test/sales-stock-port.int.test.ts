import { randomUUID } from 'node:crypto';

import type { Mmk } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/common/database/prisma.service.js';
import { SalesStockRegistry } from '../src/modules/inventory/index.js';
import { openSaleWithProduct } from './builders/inventory.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-stock-levels-usage task 1.2 — `SalesStockPort { openProductSales, referenceLabels }` declared in
// `inventory`, implemented by `sales` (`SalesStockAdapter`) and registered at start-up (design D1 · SL4 ★ ·
// CG-ARCH-04). Rows of sales and refunds come from builders (the writers are #57 and #26).
const { branches, products } = FIXTURE_IDS;

let s: SeededApp;
let prisma: PrismaService;
let registry: SalesStockRegistry;

beforeAll(async () => {
  s = await seededApp(new Date('2026-10-05T10:00:00+06:30'));
  prisma = s.prisma;
  registry = s.app.get(SalesStockRegistry);
}, 60_000);
afterAll(() => s.close());

describe('SalesStockPort.openProductSales', () => {
  it('counts the OPEN sales that hold a line of the product, and nothing for another product', async () => {
    expect(await registry.sales.openProductSales(prisma, products.POMADE)).toBe(0);
    await openSaleWithProduct(prisma, {
      branch: branches.B3,
      product: products.POMADE,
      listPrice: 12_000n as Mmk,
    });
    const second = await openSaleWithProduct(prisma, {
      branch: branches.B1,
      product: products.POMADE,
      listPrice: 12_000n as Mmk,
    });
    expect(await registry.sales.openProductSales(prisma, products.POMADE)).toBe(2);
    expect(await registry.sales.openProductSales(prisma, products.SHAMPOO)).toBe(0);
    // A removed line no longer holds the product (the line is kept with `removed_at` — D-DAT-05).
    await prisma.sale_items.update({
      where: { id: second.itemId },
      data: {
        removed_at: new Date('2026-10-05T10:00:00+06:30'),
        removed_by_user_id: FIXTURE_IDS.users.E001,
        removed_reason: 'wrong product',
      },
    });
    expect(await registry.sales.openProductSales(prisma, products.POMADE)).toBe(1);
  });
});

describe('SalesStockPort.referenceLabels', () => {
  it('answers a sale item with its sale and a null label until the receipt number exists', async () => {
    const { saleId, itemId } = await openSaleWithProduct(prisma, {
      branch: branches.B3,
      product: products.POMADE,
      listPrice: 12_000n as Mmk,
    });
    const labels = await registry.sales.referenceLabels(prisma, {
      sale_item_ids: [itemId, randomUUID()],
      refund_item_ids: [],
    });
    expect([...labels]).toStrictEqual([[itemId, { id: saleId, label: null }]]);
  });

  it('asks nothing of the database for no ids', async () => {
    const labels = await registry.sales.referenceLabels(prisma, {
      sale_item_ids: [],
      refund_item_ids: [],
    });
    expect(labels.size).toBe(0);
  });
});
