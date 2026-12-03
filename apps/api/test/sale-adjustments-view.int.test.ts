import { randomUUID } from 'node:crypto';

import { SaleAdjustmentType, SaleItemLineType, saleSchema } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { type SeededApp, seededApp } from './helpers/seeded.js';
import { type WalkinHttp, walkinHttp } from './helpers/walkin-http.js';
import { SA_LINES, adjustableSale } from './builders/adjustable-sale.js';

// add-sale-adjustments tasks 2.1 / 2.2 — "The sale shows its adjustments, the effective figures and what
// the caller may do" (P4.SAL.02 · P4-RULE-15 · AD-PERM-02) through GET /v1/sales/{id}: the ledger oldest
// first, the effective members next to the stored ones, `actions.adjust` and `kind`. 05/Oct/2026 at B3.
const { employees, users } = FIXTURE_IDS;
const KO_AUNG = employees.E004;
const KO_MIN = employees.E005;

let s: SeededApp;
let api: WalkinHttp;
let kbzpay: string;

beforeAll(async () => {
  s = await seededApp(new Date('2026-10-05T15:00:00+06:30'));
  api = walkinHttp(s);
  kbzpay = (await s.prisma.payment_methods.findFirstOrThrow({ where: { code: 'KBZPAY' } })).id;
});
afterAll(() => s.close());

const read = async (who: 'E001' | 'E002' | 'E004', saleId: string) => {
  const res = await api.get(who, `/sales/${saleId}`);
  expect(res.status).toBe(200);
  return saleSchema.parse(res.body);
};

const ledger = (
  saleId: string,
  at: string,
  type: SaleAdjustmentType,
  members: {
    payment_id?: string;
    sale_item_id?: string;
    new_payment_method_id?: string;
    new_employee_id?: string;
  } = {},
) =>
  s.prisma.sale_adjustments.create({
    data: {
      id: randomUUID(),
      sale_id: saleId,
      adjustment_type: type,
      reason: 'Counter mistake',
      adjusted_by_user_id: users.E001,
      adjusted_at: new Date(`2026-10-05T${at}+06:30`),
      payment_id: members.payment_id ?? null,
      sale_item_id: members.sale_item_id ?? null,
      new_payment_method_id: members.new_payment_method_id ?? null,
      new_employee_id: members.new_employee_id ?? null,
    },
  });

const sa = () =>
  adjustableSale(s.prisma, {
    lines: SA_LINES,
    payments: [{ method: 'CASH', amount: 15_000n, collector: KO_AUNG }],
  });

describe('GET /v1/sales/{id} after a ledger', () => {
  it('Scenario: After a performer change — performed_by stays, effective_performed_by follows', async () => {
    const built = await sa();
    await ledger(built.saleId, '14:00:00', SaleAdjustmentType.PERFORMER, {
      sale_item_id: built.items[1],
      new_employee_id: KO_MIN,
    });
    const sale = await read('E001', built.saleId);
    const shave = sale.items[1];
    expect(shave?.performed_by?.id).toBe(KO_AUNG);
    expect(shave?.effective_performed_by?.id).toBe(KO_MIN);
    expect(sale.items[0]?.effective_performed_by?.id).toBe(KO_AUNG);
    expect(sale.adjustments).toHaveLength(1);
    expect(sale.adjustments[0]).toMatchObject({
      adjustment_type: SaleAdjustmentType.PERFORMER,
      sale_id: built.saleId,
      sale_item_id: built.items[1],
      payment_id: null,
      new_employee: { id: KO_MIN },
      new_payment_method: null,
      adjusted_by: { user_id: users.E001 },
      reason: 'Counter mistake',
      difference_sale_id: null,
    });
    expect(sale.total_amount).toBe(15_000);
  });

  it('Scenario: A payment moved to KBZPay and another collector — stored members unchanged', async () => {
    const built = await sa();
    const paymentId = built.payments[0] as string;
    await ledger(built.saleId, '14:00:00', SaleAdjustmentType.PAYMENT_METHOD, {
      payment_id: paymentId,
      new_payment_method_id: kbzpay,
    });
    await ledger(built.saleId, '14:05:00', SaleAdjustmentType.COLLECTED_BY, {
      payment_id: paymentId,
      new_employee_id: KO_MIN,
    });
    const payment = (await read('E001', built.saleId)).payments[0];
    expect(payment?.payment_method.code).toBe('CASH');
    expect(payment?.effective_payment_method.code).toBe('KBZPAY');
    expect(payment?.collected_by.id).toBe(KO_AUNG);
    expect(payment?.effective_collected_by.id).toBe(KO_MIN);
    expect(payment?.amount).toBe(15_000);
  });

  it('Scenario: The oldest row first — a type 3 row at 3:15 PM, then a type 9 row at 3:20 PM', async () => {
    const built = await sa();
    // Written in the reverse order: the read orders by adjusted_at, not by insertion.
    await ledger(built.saleId, '15:20:00', SaleAdjustmentType.OTHER);
    await ledger(built.saleId, '15:15:00', SaleAdjustmentType.COLLECTED_BY, {
      payment_id: built.payments[0] as string,
      new_employee_id: KO_MIN,
    });
    const sale = await read('E001', built.saleId);
    expect(sale.adjustments.map((row) => row.adjustment_type)).toStrictEqual([3, 9]);
  });

  it('Scenario: A sale without adjustments — empty list, effective members equal the stored ones', async () => {
    const built = await sa();
    const sale = await read('E001', built.saleId);
    expect(sale.adjustments).toStrictEqual([]);
    for (const item of sale.items)
      expect(item.effective_performed_by).toStrictEqual(item.performed_by);
    for (const payment of sale.payments) {
      expect(payment.effective_payment_method).toStrictEqual(payment.payment_method);
      expect(payment.effective_collected_by).toStrictEqual(payment.collected_by);
    }
  });
});

describe('Sale.actions.adjust and Sale.kind', () => {
  it('Scenario: Who sees the action — U Kyaw Zin yes, Ma Hnin and Ko Aung no', async () => {
    const built = await sa();
    expect((await read('E001', built.saleId)).actions.adjust).toBe(true);
    expect((await read('E002', built.saleId)).actions.adjust).toBe(false);
    expect((await read('E004', built.saleId)).actions.adjust).toBe(false);
  });

  it('Scenario: An OPEN sale — false for U Kyaw Zin too', async () => {
    const open = (await api.start('E004')).sale;
    expect((await read('E001', open.id)).actions.adjust).toBe(false);
  });

  it('Scenario: A sale of a visit is a service sale, a visit-less one with a SERVICE line is a difference', async () => {
    const service = await sa();
    expect((await read('E001', service.saleId)).kind).toBe('service');
    const difference = await adjustableSale(s.prisma, {
      visit: false,
      lines: [
        {
          type: SaleItemLineType.SERVICE,
          price: 3_000n,
          performer: KO_AUNG,
          service: FIXTURE_IDS.services.HAIRCUT,
        },
      ],
      payments: [],
    });
    const sale = await read('E001', difference.saleId);
    expect(sale).toMatchObject({ kind: 'difference', visit_id: null });
  });
});
