import { randomUUID } from 'node:crypto';

import { type Mmk, RefundKind, SaleItemLineType } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/common/database/prisma.service.js';
import { finishedSale } from './builders/sales.js';
import { type FreshDatabase, freshDatabase } from './helpers/databases.js';

// add-refunds task 1.7 — the migration `refund_items_quantity_zero` (DB Part 4 v1.4 · RF-7): a refund
// item with quantity 0 and amount above 0 is stored (a price-only product refund); quantity -1 and
// amount 0 are still refused by `refund_items_amount_chk`. On a fresh copy of the migrated database.

let db: FreshDatabase;
let owner: PrismaService;
let refundId: string;
let saleItemId: string;

beforeAll(async () => {
  db = await freshDatabase();
  owner = new PrismaService({ env: { DATABASE_URL: db.ownerUrl } } as never);
  const at = new Date('2026-10-05T10:42:00+06:30');
  const { saleId } = await finishedSale(owner, {
    branch: FIXTURE_IDS.branches.B3,
    receipt: 'B3-2026-OCT-00004',
    total: 15_000n as Mmk,
    finishedAt: at,
    refunds: [
      {
        kind: RefundKind.SALE_REFUND,
        amount: 3_000n as Mmk,
        receipt: 'B3-RF-2026-OCT-00002',
        at,
      },
    ],
  });
  saleItemId = randomUUID();
  await owner.sale_items.create({
    data: {
      id: saleItemId,
      sale_id: saleId,
      sort_order: 1,
      line_type: SaleItemLineType.SERVICE,
      service_id: FIXTURE_IDS.services.SHAVE,
      performed_by_employee_id: FIXTURE_IDS.employees.E005,
      description_mm: 'Shave',
      quantity: 1,
      list_price_amount: 3_000,
      unit_price_amount: 3_000,
    },
  });
  refundId = (await owner.refunds.findFirstOrThrow({ where: { sale_id: saleId } })).id;
});
afterAll(async () => {
  await owner.$disconnect();
  await db.drop();
});

const insert = (quantity: number, amount: number) =>
  owner.refund_items.create({
    data: { id: randomUUID(), refund_id: refundId, sale_item_id: saleItemId, quantity, amount },
  });

describe('refund_items_amount_chk after the migration', () => {
  it('refuses quantity -1 and amount 0', async () => {
    await expect(insert(-1, 500)).rejects.toThrow(/refund_items_amount_chk/);
    await expect(insert(1, 0)).rejects.toThrow(/refund_items_amount_chk/);
  });

  it('stores quantity 0 with an amount above 0', async () => {
    const row = await insert(0, 500);
    expect(row).toMatchObject({ quantity: 0, amount: 500n });
  });

  it('is quantity >= 0 AND amount > 0', async () => {
    const [row] = await owner.$queryRaw<{ definition: string }[]>`
      SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint
      WHERE conname = 'refund_items_amount_chk'`;
    expect(row?.definition).toBe('CHECK (((quantity >= 0) AND (amount > 0)))');
  });
});
