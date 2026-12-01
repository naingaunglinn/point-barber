import { randomUUID } from 'node:crypto';

import { RefundKind } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { type SeededApp, seededApp } from './helpers/seeded.js';
import { walkinHttp } from './helpers/walkin-http.js';

// add-refunds task 1.7 — the migration `refund_items_quantity_zero` (DB Part 4 v1.4 · RF-7): a refund
// item with quantity 0 and amount above 0 is stored (a price-only product refund); quantity -1 and
// amount 0 are still refused by `refund_items_amount_chk`. On the seeded application (the fixture branches
// and services exist), whose database is a fresh copy of the migrated template.

let s: SeededApp;
let refundId: string;
let saleItemId: string;

beforeAll(async () => {
  const at = new Date('2026-10-05T10:42:00+06:30');
  s = await seededApp(at);
  const api = walkinHttp(s);
  // A real FINISHED sale of Ko Aung (a line cannot be added to a finished sale).
  const visit = await api.start('E004', [FIXTURE_IDS.services.SHAVE]);
  await api.complete('E004', visit.id);
  const cash = (await s.prisma.payment_methods.findFirstOrThrow({ where: { code: 'CASH' } })).id;
  await api.pay('E004', visit.sale.id, {
    payment_method_id: cash,
    amount: visit.sale.total_amount,
  });
  const sale = await api.finish('E004', visit.sale.id, {
    expected_total_amount: visit.sale.total_amount,
  });
  saleItemId = sale.items[0]?.id ?? '';
  refundId = randomUUID();
  await s.prisma.refunds.create({
    data: {
      id: refundId,
      client_request_id: randomUUID(),
      sale_id: sale.id,
      branch_id: FIXTURE_IDS.branches.B3,
      kind: RefundKind.SALE_REFUND,
      payment_method_id: cash,
      amount: 500,
      reason: 'Price corrected',
      refund_receipt_number: 'B3-RF-2026-OCT-00002',
      receipt_year: 2026,
      receipt_month: 10,
      receipt_seq: 2,
      business_date: new Date('2026-10-05T00:00:00Z'),
      refunded_at: at,
      refunded_by_user_id: FIXTURE_IDS.users.E001,
    },
  });
}, 120_000);
afterAll(() => s.close());

const insert = (quantity: number, amount: number) =>
  s.prisma.refund_items.create({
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
    const [row] = await s.prisma.$queryRaw<{ definition: string }[]>`
      SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint
      WHERE conname = 'refund_items_amount_chk'`;
    expect(row?.definition).toBe('CHECK (((quantity >= 0) AND (amount > 0)))');
  });
});
