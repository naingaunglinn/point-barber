import { type Mmk, RefundKind, saleSchema } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { CHANGE_RETURN_REASON } from '../src/modules/sales/index.js';
import { insertRefund } from './builders/refunds.js';
import type { FixturePerson, SeededApp } from './helpers/seeded.js';
import { seededApp } from './helpers/seeded.js';
import { type WalkinHttp, walkinHttp } from './helpers/walkin-http.js';

// add-refunds tasks 2.5 – 2.6 — the Sale view after refunds (P4.SAL.02 · P4-RULE-14 · D-VIS-08 · recorded
// reading 6): the refunded amount of each line and of the sale, `actions.refund` for the holder of
// `sale.refund` only, `automatic_change` by the three-part rule, and the sale itself unchanged.
// 05/Oct/2026 at B3: SA = Ko Aung's Haircut, Shave, Hair wash, cash; SC = Ko Min's Haircut 8,000 paid KBZPay
// 10,000, the change 2,000 returned in cash.
const { services } = FIXTURE_IDS;
const AUNG: FixturePerson = 'E004';
const MIN: FixturePerson = 'E005';
const ADMIN: FixturePerson = 'E001';
const HNIN: FixturePerson = 'E002';
const at = (time: string) => new Date(`2026-10-05T${time}:00+06:30`);
const mmk = (value: number): Mmk => BigInt(value) as Mmk;

let s: SeededApp;
let api: WalkinHttp;
let saleA: string;
let saleC: string;
let shaveLine: string;
let finishedC: Date;
let before: unknown;

const sale = async (who: FixturePerson, id: string) => {
  const res = await api.get(who, `/sales/${id}`);
  expect(res.status).toBe(200);
  return saleSchema.parse(res.body);
};

beforeAll(async () => {
  s = await seededApp(at('10:42'));
  api = walkinHttp(s);
  const cash = (await s.prisma.payment_methods.findFirstOrThrow({ where: { code: 'CASH' } })).id;
  const kbzpay = (await s.prisma.payment_methods.findFirstOrThrow({ where: { code: 'KBZPAY' } }))
    .id;

  const a = await api.start(AUNG, [services.HAIRCUT, services.SHAVE, services.HAIR_WASH]);
  await api.complete(AUNG, a.id);
  await api.pay(AUNG, a.sale.id, { payment_method_id: cash, amount: a.sale.total_amount });
  const doneA = await api.finish(AUNG, a.sale.id, { expected_total_amount: a.sale.total_amount });
  saleA = doneA.id;
  shaveLine = doneA.items.find((item) => item.service_id === services.SHAVE)?.id ?? '';

  const c = await api.start(MIN, [services.HAIRCUT]);
  await api.complete(MIN, c.id);
  await api.pay(MIN, c.sale.id, {
    payment_method_id: kbzpay,
    amount: c.sale.total_amount + 2_000,
    external_reference: 'KBZ0001234568',
  });
  const doneC = await api.finish(MIN, c.sale.id, { expected_total_amount: c.sale.total_amount });
  saleC = doneC.id;
  finishedC = new Date(doneC.finished_at ?? '');

  before = await sale(ADMIN, saleA);
  await insertRefund(s.prisma, {
    saleId: saleA,
    branch: FIXTURE_IDS.branches.B3,
    kind: RefundKind.SALE_REFUND,
    amount: mmk(3_000),
    receipt: 'B3-RF-2026-OCT-00002',
    items: [{ saleItemId: shaveLine, quantity: 1, amount: mmk(3_000) }],
  });
  // A manual kind 2 return at the very instant SC was finished, with another reason.
  await insertRefund(s.prisma, {
    saleId: saleC,
    branch: FIXTURE_IDS.branches.B3,
    kind: RefundKind.OVERPAYMENT_RETURN,
    amount: mmk(500),
    receipt: 'B3-RF-2026-OCT-00003',
    at: finishedC,
    reason: 'Duplicate transfer returned',
    reference: 'KBZ0001234569',
  });
}, 180_000);
afterAll(() => s.close());

describe('Sale after refunds (task 2.5)', () => {
  it('Scenario: After a partial refund — the Shave line 3,000, the others 0, the sale 3,000', async () => {
    const view = await sale(ADMIN, saleA);
    for (const item of view.items) {
      expect(item.refunded_amount, item.description_mm).toBe(item.id === shaveLine ? 3_000 : 0);
    }
    expect(view.refunded_amount).toBe(3_000);
    expect(view.refunds).toMatchObject([
      { kind: 1, amount: 3_000, refund_receipt_number: 'B3-RF-2026-OCT-00002' },
    ]);
  });

  it('Scenario: A refund changes nothing else — total, receipt number and lines stay', async () => {
    const view = await sale(ADMIN, saleA);
    const was = before as typeof view;
    expect(view.total_amount).toBe(was.total_amount);
    expect(view.receipt_number).toBe(was.receipt_number);
    expect(view.status).toBe(was.status);
    expect(view.paid_amount).toBe(was.paid_amount);
    expect(view.updated_at).toBe(was.updated_at);
    expect(view.items.map((item) => item.line_total_amount)).toStrictEqual(
      was.items.map((item) => item.line_total_amount),
    );
  });

  it('Scenario: The automatic change is flagged; a manual return at the same instant is not', async () => {
    const view = await sale(ADMIN, saleC);
    const change = view.refunds.find((refund) => refund.amount === 2_000);
    const manual = view.refunds.find((refund) => refund.amount === 500);
    expect(change).toMatchObject({ kind: 2, automatic_change: true });
    expect(manual).toMatchObject({ kind: 2, automatic_change: false });
    expect(manual?.refunded_at).toBe(change?.refunded_at);
    expect(view.refunded_amount).toBe(0);
    const reasons = await s.prisma.refunds.findMany({
      where: { sale_id: saleC },
      select: { reason: true },
    });
    expect(reasons.map((row) => row.reason)).toContain(CHANGE_RETURN_REASON);
  });

  it('Scenario: Who sees the action — U Kyaw Zin yes, Ma Hnin no, an OPEN sale no', async () => {
    expect((await sale(ADMIN, saleA)).actions.refund).toBe(true);
    expect((await sale(HNIN, saleA)).actions.refund).toBe(false);
    expect((await sale(AUNG, saleA)).actions.refund).toBe(false);
    const open = await api.start(AUNG, [services.HAIRCUT]);
    expect((await sale(ADMIN, open.sale.id)).actions.refund).toBe(false);
  });
});
