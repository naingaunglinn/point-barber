import { ErrorCode, RefundKind, SaleStatus } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { type SeededApp, seededApp } from './helpers/seeded.js';
import { type WalkinHttp, walkinHttp } from './helpers/walkin-http.js';

// add-price-override task 2.6 — sales-checkout spec "Totals and FINISH follow the charged price" (D-VIS-07 ·
// D-PAY-05 · P4-RULE-06 / 09 / 10 #11 #12 · P4.SAL.10): after an override `paid`, `remaining` and `change_due`
// follow the new total and FINISH applies its money check to it unchanged. Monday 05/Oct/2026 at B3: Ko Aung's
// Haircut 10,000, Ko Min's 8,000; Ma Hnin (Manager · B3) changes the price. The clock moves to 10:42 AM for FINISH.
const { services, users } = FIXTURE_IDS;
const AUNG = 'E004' as const;
const MIN = 'E005' as const;
const HNIN = 'E002' as const;
const AT_OVERRIDE = new Date('2026-10-05T10:38:00+06:30');
const AT_FINISH = new Date('2026-10-05T10:42:00+06:30');

let s: SeededApp;
let api: WalkinHttp;
let cash: string;
let kbzpay: string;

beforeAll(async () => {
  s = await seededApp(AT_OVERRIDE);
  api = walkinHttp(s);
  cash = (await s.prisma.payment_methods.findFirstOrThrow({ where: { code: 'CASH' } })).id;
  kbzpay = (await s.prisma.payment_methods.findFirstOrThrow({ where: { code: 'KBZPAY' } })).id;
}, 60_000);
afterAll(() => s.close());

const lower = (saleId: string, itemId: string, price: number, who: 'E002' = HNIN) =>
  api.post(who, `/sales/${saleId}/items/${itemId}/price`, {
    unit_price_amount: price,
    reason: 'Customer complaint — uneven fringe',
  });
const finish = (who: 'E004' | 'E005', saleId: string, expected: number) =>
  api.post(who, `/sales/${saleId}/finish`, { expected_total_amount: expected });

describe('totals and FINISH follow the charged price (P4-RULE-06 · P4-RULE-10)', () => {
  it('Scenario: Cash already taken, then the price goes down — FINISH 422 amount_mismatch; void, Cash 8,000, FINISH 200', async () => {
    s.clock?.set(AT_OVERRIDE);
    const visit = await api.start(AUNG, [services.HAIRCUT]);
    const item = visit.sale.items[0]?.id ?? '';
    const paid = await api.pay(AUNG, visit.sale.id, { payment_method_id: cash, amount: 10_000 });
    const res = await lower(visit.sale.id, item, 8_000);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      total_amount: 8_000,
      paid_amount: 10_000,
      remaining_amount: 0,
      change_due_amount: 2_000,
    });
    await api.complete(AUNG, visit.id);
    s.clock?.set(AT_FINISH);
    const refused = await finish(AUNG, visit.sale.id, 8_000);
    expect(refused.status).toBe(422);
    expect(refused.body.code).toBe(ErrorCode.AMOUNT_MISMATCH);
    expect((await s.prisma.sales.findUniqueOrThrow({ where: { id: visit.sale.id } })).status).toBe(
      SaleStatus.OPEN,
    );
    const voided = await api.post(AUNG, `/payments/${paid.payments[0]?.id}/void`, {
      reason: 'Wrong amount taken',
    });
    expect(voided.status).toBe(200);
    await api.pay(AUNG, visit.sale.id, { payment_method_id: cash, amount: 8_000 });
    const done = await finish(AUNG, visit.sale.id, 8_000);
    expect(done.status).toBe(200);
    expect(done.body).toMatchObject({ status: SaleStatus.FINISHED, total_amount: 8_000 });
  });

  it('Scenario: KBZPay already taken, then the price goes down — change 2,000, FINISH returns it as B3-RF-2026-OCT-00001', async () => {
    s.clock?.set(AT_OVERRIDE);
    const visit = await api.start(AUNG, [services.HAIRCUT]);
    await api.pay(AUNG, visit.sale.id, {
      payment_method_id: kbzpay,
      amount: 10_000,
      external_reference: 'KBZ0001234567',
    });
    const res = await lower(visit.sale.id, visit.sale.items[0]?.id ?? '', 8_000);
    expect(res.body).toMatchObject({ total_amount: 8_000, change_due_amount: 2_000 });
    await api.complete(AUNG, visit.id);
    s.clock?.set(AT_FINISH);
    const done = await finish(AUNG, visit.sale.id, 8_000);
    expect(done.status).toBe(200);
    expect(done.body.refunds).toMatchObject([
      {
        kind: RefundKind.OVERPAYMENT_RETURN,
        amount: 2_000,
        refund_receipt_number: 'B3-RF-2026-OCT-00001',
        automatic_change: true,
      },
    ]);
  });

  it('Scenario: The price goes up after payment — remaining 1,000, FINISH 422 amount_mismatch with remaining_amount 1,000', async () => {
    s.clock?.set(AT_OVERRIDE);
    const visit = await api.start(MIN, [services.HAIRCUT]);
    await api.pay(MIN, visit.sale.id, { payment_method_id: cash, amount: 8_000 });
    const res = await api.post(
      HNIN,
      `/sales/${visit.sale.id}/items/${visit.sale.items[0]?.id}/price`,
      {
        unit_price_amount: 9_000,
        reason: 'Very long hair',
      },
    );
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ total_amount: 9_000, remaining_amount: 1_000 });
    await api.complete(MIN, visit.id);
    s.clock?.set(AT_FINISH);
    const refused = await finish(MIN, visit.sale.id, 9_000);
    expect(refused.status).toBe(422);
    expect(refused.body).toMatchObject({
      code: ErrorCode.AMOUNT_MISMATCH,
      context: { remaining_amount: 1_000 },
    });
  });

  it('Scenario: The Finish step still shows the old total — 409 total_changed with 8,000, the sale OPEN with no receipt number; then 200', async () => {
    s.clock?.set(AT_OVERRIDE);
    const visit = await api.start(AUNG, [services.HAIRCUT]);
    await api.pay(AUNG, visit.sale.id, {
      payment_method_id: kbzpay,
      amount: 10_000,
      external_reference: 'KBZ0001234568',
    });
    await api.complete(AUNG, visit.id);
    const shown = await api.get(AUNG, `/sales/${visit.sale.id}`);
    expect(shown.body.total_amount).toBe(10_000);
    await lower(visit.sale.id, visit.sale.items[0]?.id ?? '', 8_000);
    s.clock?.set(AT_FINISH);
    const stale = await finish(AUNG, visit.sale.id, 10_000);
    expect(stale.status).toBe(409);
    expect(stale.body).toMatchObject({
      code: ErrorCode.TOTAL_CHANGED,
      context: { total_amount: 8_000 },
    });
    const row = await s.prisma.sales.findUniqueOrThrow({ where: { id: visit.sale.id } });
    expect([row.status, row.receipt_number]).toStrictEqual([SaleStatus.OPEN, null]);
    const reloaded = await api.get(AUNG, `/sales/${visit.sale.id}`);
    expect(reloaded.body).toMatchObject({ total_amount: 8_000, change_due_amount: 2_000 });
    const done = await finish(AUNG, visit.sale.id, 8_000);
    expect(done.status).toBe(200);
    expect(done.body).toMatchObject({ total_amount: 8_000, finished_by: { user_id: users.E004 } });
  });
});
