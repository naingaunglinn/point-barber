import { randomUUID } from 'node:crypto';

import { PaymentMethodKind, SaleAdjustmentType, SaleItemLineType, SaleStatus } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { Tx } from '../src/common/database/transaction-runner.js';
import { EffectiveSale } from '../src/modules/sales/index.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-sale-adjustments task 1.8 — "EffectiveSale reads the sale after its ledger" (P4-RULE-15 ·
// design D5) on a real PostgreSQL 16: SA, SB and SC of the refunds spec built with their ledger rows,
// the effective method, collector and performer, the bounded number of reads for a set, and the 501 ids.
const { branches, employees, users } = FIXTURE_IDS;
const KO_AUNG = employees.E004;
const KO_MIN = employees.E005;

let s: SeededApp;
let effective: EffectiveSale;
let cash: string;
let kbzpay: string;
let wave: string;

interface LineSpec {
  readonly type: SaleItemLineType;
  readonly price: bigint;
  readonly performer: string | null;
  readonly service?: string;
}
interface PaymentSpec {
  readonly method: () => string;
  readonly amount: bigint;
  readonly reference?: string;
  readonly collector: string;
}

/** A FINISHED sale at B3 built the way FINISH leaves it: lines and payments first, then status 2. */
async function sale(spec: {
  receipt: number;
  lines: readonly LineSpec[];
  payments: readonly PaymentSpec[];
}): Promise<{ saleId: string; items: string[]; payments: string[] }> {
  const saleId = randomUUID();
  const { prisma } = s;
  await prisma.sales.create({
    data: { id: saleId, client_request_id: randomUUID(), branch_id: branches.B3 },
  });
  const items: string[] = [];
  let sort = 0;
  for (const line of spec.lines) {
    const id = randomUUID();
    items.push(id);
    await prisma.sale_items.create({
      data: {
        id,
        sale_id: saleId,
        sort_order: (sort += 1),
        line_type: line.type,
        service_id: line.service ?? null,
        performed_by_employee_id: line.performer,
        description_mm: 'Test line',
        quantity: 1,
        list_price_amount: line.price,
        unit_price_amount: line.price,
      },
    });
  }
  const payments: string[] = [];
  for (const payment of spec.payments) {
    const id = randomUUID();
    payments.push(id);
    await prisma.payments.create({
      data: {
        id,
        client_request_id: randomUUID(),
        sale_id: saleId,
        payment_method_id: payment.method(),
        amount: payment.amount,
        external_reference: payment.reference ?? null,
        collected_by_employee_id: payment.collector,
        received_at: new Date('2026-10-05T10:41:00+06:30'),
        recorded_by_user_id: users.E004,
      },
    });
  }
  const total = spec.lines.reduce((sum, line) => sum + line.price, 0n);
  await prisma.sales.update({
    where: { id: saleId },
    data: {
      status: SaleStatus.FINISHED,
      subtotal_amount: total,
      total_amount: total,
      receipt_number: `B3-2026-OCT-${String(spec.receipt).padStart(5, '0')}`,
      receipt_year: 2026,
      receipt_month: 10,
      receipt_seq: spec.receipt,
      finished_at: new Date('2026-10-05T10:42:00+06:30'),
      finished_by_user_id: users.E004,
      business_date: new Date('2026-10-05T00:00:00Z'),
    },
  });
  return { saleId, items, payments };
}

/** A ledger row at an explicit time (the repository's own insert leaves `adjusted_at` to the column). */
function ledger(
  saleId: string,
  at: string,
  type: SaleAdjustmentType,
  members: {
    payment_id?: string;
    sale_item_id?: string;
    new_payment_method_id?: string;
    new_employee_id?: string;
    id?: string;
  },
) {
  return s.prisma.sale_adjustments.create({
    data: {
      id: members.id ?? randomUUID(),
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
}

let sa: Awaited<ReturnType<typeof sale>>;
let sb: Awaited<ReturnType<typeof sale>>;
let sc: Awaited<ReturnType<typeof sale>>;

beforeAll(async () => {
  s = await seededApp(new Date('2026-10-05T15:00:00+06:30'));
  effective = s.app.get(EffectiveSale);
  const method = async (code: string) =>
    (await s.prisma.payment_methods.findFirstOrThrow({ where: { code }, select: { id: true } })).id;
  cash = await method('CASH');
  kbzpay = await method('KBZPAY');
  const company = await s.prisma.companies.findFirstOrThrow({ select: { id: true } });
  wave = randomUUID();
  await s.prisma.payment_methods.create({
    data: {
      id: wave,
      company_id: company.id,
      code: 'WAVE',
      name_mm: 'Wave',
      kind: PaymentMethodKind.MOBILE_WALLET,
      requires_reference: true,
      sort_order: 98,
    },
  });
  const service = (id: string, price: bigint, performer: string): LineSpec => ({
    type: SaleItemLineType.SERVICE,
    price,
    performer,
    service: id,
  });
  const { services } = FIXTURE_IDS;
  sa = await sale({
    receipt: 4,
    lines: [
      service(services.HAIRCUT, 10_000n, KO_AUNG),
      service(services.SHAVE, 3_000n, KO_AUNG),
      service(services.HAIR_WASH, 2_000n, KO_AUNG),
    ],
    payments: [{ method: () => cash, amount: 15_000n, collector: KO_AUNG }],
  });
  sb = await sale({
    receipt: 3,
    lines: [
      service(services.HAIRCUT, 8_000n, KO_MIN),
      service(services.SHAVE, 3_000n, KO_MIN),
      { type: SaleItemLineType.TRANSPORT_FEE, price: 0n, performer: null },
    ],
    payments: [
      { method: () => cash, amount: 5_000n, collector: KO_MIN },
      { method: () => kbzpay, amount: 6_000n, reference: 'KBZ0001234567', collector: KO_MIN },
    ],
  });
  sc = await sale({
    receipt: 5,
    lines: [service(services.HAIRCUT, 8_000n, KO_MIN)],
    payments: [
      { method: () => kbzpay, amount: 8_000n, reference: 'KBZ0001234568', collector: KO_MIN },
    ],
  });
  // SB's KBZPay payment: CASH at 3:15 PM, WAVE at 3:20 PM; its collector Ko Min -> Ko Aung at 3:25 PM.
  const kbz = sb.payments[1] as string;
  await ledger(sb.saleId, '15:15:00', SaleAdjustmentType.PAYMENT_METHOD, {
    payment_id: kbz,
    new_payment_method_id: cash,
  });
  await ledger(sb.saleId, '15:20:00', SaleAdjustmentType.PAYMENT_METHOD, {
    payment_id: kbz,
    new_payment_method_id: wave,
  });
  await ledger(sb.saleId, '15:25:00', SaleAdjustmentType.COLLECTED_BY, {
    payment_id: kbz,
    new_employee_id: KO_AUNG,
  });
  // SB's Shave moves Ko Min -> Ko Aung at 3:30 PM.
  await ledger(sb.saleId, '15:30:00', SaleAdjustmentType.PERFORMER, {
    sale_item_id: sb.items[1] as string,
    new_employee_id: KO_AUNG,
  });
});
afterAll(() => s.close());

const read = <T>(work: (tx: Tx) => Promise<T>) => s.prisma.$transaction((tx) => work(tx));

describe('EffectiveSale.of (task 1.8)', () => {
  it('Scenario: No row — every effective value equals the stored one', async () => {
    const figures = await read((tx) => effective.of(tx, sa.saleId));
    expect(figures.adjustments).toHaveLength(0);
    expect(figures.payments).toHaveLength(1);
    const [payment] = figures.payments;
    expect(payment?.effective_method.id).toBe(cash);
    expect(payment?.effective_collected_by_employee_id).toBe(KO_AUNG);
    expect(figures.items.map((item) => item.effective_performed_by_employee_id)).toStrictEqual([
      KO_AUNG,
      KO_AUNG,
      KO_AUNG,
    ]);
  });

  it('Scenario: Two changes of one payment — WAVE, both rows oldest first, stored still KBZPAY', async () => {
    const figures = await read((tx) => effective.of(tx, sb.saleId));
    const payment = figures.payments.find((row) => row.id === sb.payments[1]);
    expect(payment?.effective_method).toMatchObject({ id: wave, code: 'WAVE' });
    expect(payment?.method.id).toBe(kbzpay);
    expect(payment?.effective_collected_by_employee_id).toBe(KO_AUNG);
    expect(payment?.collected_by_employee_id).toBe(KO_MIN);
    expect(figures.adjustments.map((row) => row.adjustment_type)).toStrictEqual([1, 1, 3, 2]);
    expect(figures.adjustments[0]?.new_method?.code).toBe('CASH');
    // The cash payment of SB has no row of its own.
    const other = figures.payments.find((row) => row.id === sb.payments[0]);
    expect(other?.effective_method.id).toBe(cash);
    expect(other?.effective_collected_by_employee_id).toBe(KO_MIN);
  });

  it('a performer row moves the Shave line only; the stored performer stays', async () => {
    const figures = await read((tx) => effective.of(tx, sb.saleId));
    const [haircut, shave, fee] = figures.items;
    expect(haircut?.effective_performed_by_employee_id).toBe(KO_MIN);
    expect(shave?.effective_performed_by_employee_id).toBe(KO_AUNG);
    expect(shave?.performed_by_employee_id).toBe(KO_MIN);
    expect(fee?.effective_performed_by_employee_id).toBeNull();
  });

  it('Scenario: Back to the stored method — three rows, the latest wins', async () => {
    await ledger(sc.saleId, '15:15:00', SaleAdjustmentType.PAYMENT_METHOD, {
      payment_id: sc.payments[0] as string,
      new_payment_method_id: cash,
    });
    await ledger(sc.saleId, '15:20:00', SaleAdjustmentType.PAYMENT_METHOD, {
      payment_id: sc.payments[0] as string,
      new_payment_method_id: wave,
    });
    await ledger(sc.saleId, '15:40:00', SaleAdjustmentType.PAYMENT_METHOD, {
      payment_id: sc.payments[0] as string,
      new_payment_method_id: kbzpay,
    });
    const figures = await read((tx) => effective.of(tx, sc.saleId));
    expect(figures.adjustments).toHaveLength(3);
    expect(figures.payments[0]?.effective_method.id).toBe(kbzpay);
  });

  it('Scenario: Equal times — the greater id wins', async () => {
    const equal = await sale({
      receipt: 6,
      lines: [
        {
          type: SaleItemLineType.SERVICE,
          price: 1_000n,
          performer: KO_MIN,
          service: FIXTURE_IDS.services.SHAVE,
        },
      ],
      payments: [{ method: () => cash, amount: 1_000n, collector: KO_MIN }],
    });
    const payment = equal.payments[0] as string;
    await ledger(equal.saleId, '16:00:00', SaleAdjustmentType.PAYMENT_METHOD, {
      id: '0199a3f2-0000-7000-8000-000000000009',
      payment_id: payment,
      new_payment_method_id: wave,
    });
    await ledger(equal.saleId, '16:00:00', SaleAdjustmentType.PAYMENT_METHOD, {
      id: '0199a3f2-0000-7000-8000-000000000001',
      payment_id: payment,
      new_payment_method_id: kbzpay,
    });
    const figures = await read((tx) => effective.of(tx, equal.saleId));
    expect(figures.payments[0]?.effective_method.id).toBe(wave);
  });

  it('a sale without payments and lines returns empty figures', async () => {
    const figures = await read((tx) => effective.of(tx, randomUUID()));
    expect(figures).toMatchObject({ payments: [], items: [], adjustments: [] });
  });
});

describe('EffectiveSale.ofMany (task 1.8)', () => {
  /** Counts the model calls the client makes while `work` runs. */
  async function counting<T>(work: (tx: Tx) => Promise<T>): Promise<{ result: T; calls: number }> {
    let calls = 0;
    const counted = s.prisma.$extends({
      query: {
        $allModels: {
          $allOperations({ args, query }) {
            calls += 1;
            return query(args);
          },
        },
      },
    });
    const result = await counted.$transaction((tx) => work(tx as unknown as Tx));
    return { result, calls };
  }

  it('Scenario: A set — SA, SB and SC in three reads, not one per sale', async () => {
    const { result, calls } = await counting((tx) =>
      effective.ofMany(tx, [sa.saleId, sb.saleId, sc.saleId]),
    );
    expect(result.size).toBe(3);
    expect(calls).toBe(3);
    const single = await read((tx) => effective.of(tx, sb.saleId));
    expect(result.get(sb.saleId)).toStrictEqual(single);
    expect(result.get(sa.saleId)?.payments).toHaveLength(1);
    expect(result.get(sc.saleId)?.adjustments).toHaveLength(3);
  });

  it('one sale also reads three times', async () => {
    const { calls } = await counting((tx) => effective.of(tx, sa.saleId));
    expect(calls).toBe(3);
  });

  it('an id that is not a sale gets empty figures; no ids make no query', async () => {
    const missing = randomUUID();
    const { result, calls } = await counting((tx) => effective.ofMany(tx, [missing, missing]));
    expect(result.get(missing)).toMatchObject({ payments: [], items: [], adjustments: [] });
    expect(calls).toBe(3);
    const none = await counting((tx) => effective.ofMany(tx, []));
    expect(none.result.size).toBe(0);
    expect(none.calls).toBe(0);
  });

  it('Scenario: Too many ids — 501 throws before any query', async () => {
    const never = new Proxy(
      {},
      {
        get() {
          throw new Error('queried');
        },
      },
    ) as Tx;
    const ids = Array.from({ length: 501 }, () => randomUUID());
    await expect(effective.ofMany(never, ids)).rejects.toThrow(/at most 500/);
  });

  it('500 ids are accepted', async () => {
    const ids = Array.from({ length: 500 }, () => randomUUID());
    const result = await read((tx) => effective.ofMany(tx, ids));
    expect(result.size).toBe(500);
  });
});
