import { randomUUID } from 'node:crypto';

import {
  ErrorCode,
  SaleStatus,
  finishRequestSchema,
  paymentCreateSchema,
  saleItemCreateSchema,
  saleSchema,
} from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/common/database/prisma.service.js';
import { ProblemException } from '../src/common/http/problem.exception.js';
import { Visits } from '../src/modules/delivery/index.js';
import { Payments, SaleLines, SaleView, SalesFinish } from '../src/modules/sales/index.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';
import { storeSetting } from './helpers/settings.js';
import { KO_MIN, as } from './helpers/walkin.js';

// add-tax-service-charge tasks 3.2a, 3.2b, 3.3a, 3.3b, 3.4 (integration) — sales-checkout spec "The
// service charge is a percentage of the net amount", "A switch that is OFF charges nothing and stores a
// rate of 0", "An OPEN sale takes the settings of its latest recompute; FINISH freezes the rates",
// "FINISH checks the total with the charges", "Charges are not part of the discount, the line amounts or
// the commission base" (D3 · D4 · D5 · P4-RULE-06 · P4-RULE-10 #11 #12 #14). The rates are typed by the
// tests (10 / 5, 15), not the shop's. B3, 05/Oct/2026; the tests run in order on one seeded database, and
// the first FINISH of the file is B3-2026-OCT-00001.
const { branches, services } = FIXTURE_IDS;
const mmt = (local: string) => new Date(`${local}+06:30`);

let s: SeededApp;
let prisma: PrismaService;
let visits: Visits;
let lines: SaleLines;
let payments: Payments;
let finisher: SalesFinish;
let saleView: SaleView;
let cash: string;
let kbzpay: string;

beforeAll(async () => {
  s = await seededApp(mmt('2026-10-05T10:00:00'));
  prisma = s.app.get(PrismaService);
  visits = s.app.get(Visits);
  lines = s.app.get(SaleLines);
  payments = s.app.get(Payments);
  finisher = s.app.get(SalesFinish);
  saleView = s.app.get(SaleView);
  cash = (await prisma.payment_methods.findFirstOrThrow({ where: { code: 'CASH' } })).id;
  kbzpay = (await prisma.payment_methods.findFirstOrThrow({ where: { code: 'KBZPAY' } })).id;
}, 60_000);
afterAll(() => s.close());

async function refusal(work: () => Promise<unknown>): Promise<ProblemException> {
  try {
    await work();
  } catch (error) {
    if (error instanceof ProblemException) return error;
    throw error;
  }
  throw new Error('expected a refusal');
}

/** The four settings as the tests need them; a switch OFF can still hold a rate. */
async function setCharges(options: {
  serviceCharge: { on: boolean; rate: number };
  tax: { on: boolean; rate: number };
}) {
  await storeSetting(s, 'sales.service_charge_enabled', options.serviceCharge.on);
  await storeSetting(s, 'sales.service_charge_rate', options.serviceCharge.rate);
  await storeSetting(s, 'sales.tax_enabled', options.tax.on);
  await storeSetting(s, 'sales.tax_rate', options.tax.rate);
}
const both = { serviceCharge: { on: true, rate: 10 }, tax: { on: true, rate: 5 } };
const off = { serviceCharge: { on: false, rate: 10 }, tax: { on: false, rate: 5 } };

async function start(items: string[]) {
  const { visit } = await as(KO_MIN, () =>
    visits.start(
      KO_MIN.viewer,
      KO_MIN.scope,
      { branch_id: branches.B3, items: items.map((service_id) => ({ service_id })) },
      randomUUID(),
    ),
  );
  return { saleId: visit.sale.id, visitId: visit.id };
}
const pay = (saleId: string, body: Record<string, unknown>) =>
  as(KO_MIN, () =>
    payments.add(KO_MIN.viewer, saleId, paymentCreateSchema.parse(body), randomUUID()),
  );
const finish = (saleId: string, expected: number) =>
  as(KO_MIN, () =>
    finisher.finish(
      KO_MIN.viewer,
      saleId,
      finishRequestSchema.parse({ expected_total_amount: expected }),
    ),
  ).then((sale) => saleSchema.parse(sale));
const get = async (saleId: string) => {
  const dto = await saleView.build(prisma, saleId, KO_MIN.viewer);
  if (dto === null) throw new Error('no sale');
  return saleSchema.parse(dto);
};
const row = async (saleId: string) => {
  const sale = await prisma.sales.findUniqueOrThrow({ where: { id: saleId } });
  return [
    sale.service_charge_rate.toNumber(),
    sale.service_charge_amount,
    sale.tax_rate.toNumber(),
    sale.tax_amount,
    sale.total_amount,
  ];
};

describe('The totals are stored with the charges (tasks 3.2a, 3.4)', () => {
  it('Scenario: Both charges — 10 % / 5 % on 11,000 → 1,100, 605, 12,705', async () => {
    await setCharges(both);
    const { saleId } = await start([services.HAIRCUT, services.SHAVE]);
    expect(await row(saleId)).toStrictEqual([10, 1100n, 5, 605n, 12705n]);
    const dto = await get(saleId);
    expect([
      dto.subtotal_amount,
      dto.service_charge_amount,
      dto.tax_amount,
      dto.total_amount,
    ]).toStrictEqual([11000, 1100, 605, 12705]);
    expect([dto.service_charge_rate, dto.tax_rate]).toStrictEqual([10, 5]);
  });

  it('Scenario: A removed line leaves the base — Shave removed, service charge alone → 800 / 8,800', async () => {
    await setCharges({ serviceCharge: { on: true, rate: 10 }, tax: { on: false, rate: 5 } });
    const { saleId } = await start([services.HAIRCUT, services.SHAVE]);
    const shave = (await get(saleId)).items.find((item) => item.description_en === 'Shave');
    await as(KO_MIN, () =>
      lines.remove(KO_MIN.viewer.actor, saleId, shave?.id ?? '', 'Customer changed his mind'),
    );
    expect(await row(saleId)).toStrictEqual([10, 800n, 0, 0n, 8800n]);
  });

  it('Scenario: Both switches OFF with rates stored → rates and amounts 0', async () => {
    await setCharges(off);
    const { saleId } = await start([services.HAIRCUT, services.SHAVE]);
    expect(await row(saleId)).toStrictEqual([0, 0n, 0, 0n, 11000n]);
  });

  it('a switch ON with a rate of 0 charges 0 and stores 0 (reading 2)', async () => {
    await setCharges({ serviceCharge: { on: true, rate: 0 }, tax: { on: true, rate: 0 } });
    const { saleId } = await start([services.HAIRCUT]);
    expect(await row(saleId)).toStrictEqual([0, 0n, 0, 0n, 8000n]);
  });

  it('Scenario: Charges are not part of the lines — line amounts and line discounts stay', async () => {
    await setCharges(both);
    const { saleId } = await start([services.HAIRCUT, services.SHAVE]);
    const dto = await get(saleId);
    expect(
      dto.items.map((item) => [item.line_total_amount, item.line_discount_amount]),
    ).toStrictEqual([
      [8000, 0],
      [3000, 0],
    ]);
    expect(dto.discount_amount).toBe(0);
  });
});

describe('An OPEN sale takes the settings of its latest recompute (task 3.2b)', () => {
  it('Scenario: A rate changes under an open sale — the GET keeps 10 % / 1,100 until the next write', async () => {
    await setCharges({ serviceCharge: { on: true, rate: 10 }, tax: { on: false, rate: 0 } });
    const { saleId } = await start([services.HAIRCUT, services.SHAVE]);
    s.clock?.set(mmt('2026-10-05T10:20:00'));
    await storeSetting(s, 'sales.service_charge_rate', 15);
    s.clock?.set(mmt('2026-10-05T10:21:00'));
    const before = await get(saleId);
    expect([
      before.service_charge_rate,
      before.service_charge_amount,
      before.total_amount,
    ]).toStrictEqual([10, 1100, 12100]);
    expect((await row(saleId))[1]).toBe(1100n);
    s.clock?.set(mmt('2026-10-05T10:25:00'));
    await as(KO_MIN, () =>
      lines.add(
        KO_MIN.viewer.actor,
        saleId,
        saleItemCreateSchema.parse({ line_type: 1, service_id: services.HAIR_WASH }),
      ),
    );
    const after = await get(saleId);
    expect([
      after.subtotal_amount,
      after.service_charge_rate,
      after.service_charge_amount,
      after.total_amount,
    ]).toStrictEqual([13000, 15, 1950, 14950]);
    s.clock?.set(mmt('2026-10-05T10:42:00'));
  });
});

describe('FINISH checks the total with the charges (task 3.3a)', () => {
  it('Scenario: A charge is switched on after the total was shown — 409, the stored sale repaired, then 200', async () => {
    await setCharges(off);
    const { saleId, visitId } = await start([services.HAIRCUT, services.SHAVE]);
    await pay(saleId, { payment_method_id: cash, amount: 11000 });
    await as(KO_MIN, () => visits.complete(KO_MIN.viewer, visitId));
    await setCharges({ serviceCharge: { on: true, rate: 10 }, tax: { on: false, rate: 0 } });

    const error = await refusal(() => finish(saleId, 11000));
    expect([error.code, error.status, error.options.context]).toStrictEqual([
      ErrorCode.TOTAL_CHANGED,
      409,
      { total_amount: 12100 },
    ]);
    const open = await prisma.sales.findUniqueOrThrow({ where: { id: saleId } });
    expect([open.status, open.receipt_number]).toStrictEqual([SaleStatus.OPEN, null]);
    // The 409 rolled FINISH back; the repair kept the new total, so the GET shows it.
    const dto = await get(saleId);
    expect([dto.total_amount, dto.remaining_amount]).toStrictEqual([12100, 1100]);

    const short = await refusal(() => finish(saleId, 12100));
    expect([short.code, short.status, short.options.context]).toStrictEqual([
      ErrorCode.AMOUNT_MISMATCH,
      422,
      { remaining_amount: 1100 },
    ]);
    await pay(saleId, { payment_method_id: cash, amount: 1100 });
    const done = await finish(saleId, 12100);
    expect([done.status, done.receipt_number, done.total_amount]).toStrictEqual([
      SaleStatus.FINISHED,
      'B3-2026-OCT-00001',
      12100,
    ]);
  });

  it('Scenario: Split payment on 12,705 — Cash 5,000 + KBZPay 7,705 → 200', async () => {
    await setCharges(both);
    const { saleId, visitId } = await start([services.HAIRCUT, services.SHAVE]);
    await pay(saleId, { payment_method_id: cash, amount: 5000 });
    await pay(saleId, {
      payment_method_id: kbzpay,
      amount: 7705,
      external_reference: 'KBZ0001234567',
    });
    await as(KO_MIN, () => visits.complete(KO_MIN.viewer, visitId));
    const done = await finish(saleId, 12705);
    expect([done.status, done.total_amount, done.paid_amount, done.refunds]).toStrictEqual([
      SaleStatus.FINISHED,
      12705,
      12705,
      [],
    ]);
  });

  it('Scenario: A transfer above the total — KBZPay 15,000 on 12,705 → change 2,295 returned', async () => {
    await setCharges(both);
    const { saleId, visitId } = await start([services.HAIRCUT, services.SHAVE]);
    await pay(saleId, {
      payment_method_id: kbzpay,
      amount: 15000,
      external_reference: 'KBZ0001234568',
    });
    await as(KO_MIN, () => visits.complete(KO_MIN.viewer, visitId));
    const done = await finish(saleId, 12705);
    expect(
      done.refunds.map((refund) => [refund.amount, refund.refund_receipt_number]),
    ).toStrictEqual([[2295, 'B3-RF-2026-OCT-00001']]);
  });
});

describe('FINISH freezes the rates (task 3.3b)', () => {
  it('Scenario: A finished sale never moves — the rate and a switch change after FINISH', async () => {
    await setCharges(both);
    const { saleId, visitId } = await start([services.HAIRCUT, services.SHAVE]);
    await pay(saleId, { payment_method_id: cash, amount: 12705 });
    await as(KO_MIN, () => visits.complete(KO_MIN.viewer, visitId));
    await finish(saleId, 12705);
    const rowBefore = await row(saleId);
    const dtoBefore = await get(saleId);
    expect(rowBefore).toStrictEqual([10, 1100n, 5, 605n, 12705n]);

    await storeSetting(s, 'sales.service_charge_rate', 15);
    await storeSetting(s, 'sales.tax_enabled', false);

    expect(await row(saleId)).toStrictEqual(rowBefore);
    expect(await get(saleId)).toStrictEqual(dtoBefore);
    // FINISH again (idempotent by state) shows the same finished sale.
    expect(await finish(saleId, 12705)).toStrictEqual(dtoBefore);
  });
});

// Last in the file: the refused FINISH leaves a completed, unpaid-out visit, which blocks Ko Min's next START.
describe('FINISH refuses a change above the limit (task 3.3a)', () => {
  it('Scenario: KBZPay 25,000 on 12,705 → 422 change_too_large 12,295 / 10,000', async () => {
    await setCharges(both);
    const { saleId, visitId } = await start([services.HAIRCUT, services.SHAVE]);
    await pay(saleId, {
      payment_method_id: kbzpay,
      amount: 25000,
      external_reference: 'KBZ0001234569',
    });
    await as(KO_MIN, () => visits.complete(KO_MIN.viewer, visitId));
    const error = await refusal(() => finish(saleId, 12705));
    expect([error.code, error.status, error.options.context]).toStrictEqual([
      ErrorCode.CHANGE_TOO_LARGE,
      422,
      { change_due_amount: 12295, max_change_amount: 10000 },
    ]);
  });
});
