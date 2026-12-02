import { randomUUID } from 'node:crypto';

import { DailyClosingStatus, ErrorCode, PayrollRunStatus, SaleStatus } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { scenarioOpeningStock } from './builders/stock.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';
import { type WalkinHttp, walkinHttp } from './helpers/walkin-http.js';

// add-product-lines tasks 4.1, 4.3, 5.1 and 5.2 — sales-checkout spec "A product-only sale is created at the
// counter", "The creator works a product-only sale; anyone else needs the sale codes", "A product-only sale is
// finished with its lines, without a visit" and "An OPEN product-only sale is cancelled with a reason"
// (P4.SAL.03 / 10 / 11 · P4-RULE-03 / 10 / 12 / 22 · owner PL1 = A). Monday 05/Oct/2026, 11:00 AM at B3; Pomade
// 12,000. Money is integer MMK, so every sum is checked exactly.
const { branches, products, employees } = FIXTURE_IDS;
const AUNG = 'E004' as const;
const MIN = 'E005' as const;
const HNIN = 'E002' as const;
const HTET = 'E006' as const;
const KYAW_ZIN = 'E001' as const;
const NOW = new Date('2026-10-05T11:00:00+06:30');

let s: SeededApp;
let api: WalkinHttp;
let cash: string;

beforeAll(async () => {
  s = await seededApp(NOW);
  api = walkinHttp(s);
  await scenarioOpeningStock(s.prisma);
  cash = (await s.prisma.payment_methods.findFirstOrThrow({ where: { code: 'CASH' } })).id;
}, 60_000);
afterAll(() => s.close());

type Who = typeof AUNG | typeof MIN | typeof HNIN | typeof HTET | typeof KYAW_ZIN;
const POMADE_ONE = { product_id: products.POMADE, quantity: 1 };
const createSale = (who: Who, body: object, key: string = randomUUID()) =>
  api.post(who, '/sales', body, key);
const pomadeSale = async (who: Who = AUNG, quantity = 1) => {
  const res = await createSale(who, {
    branch_id: branches.B3,
    items: [{ product_id: products.POMADE, quantity }],
  });
  expect(res.status).toBe(201);
  return res.body.id as string;
};
const pay = (who: Who, saleId: string, amount: number) =>
  api.post(who, `/sales/${saleId}/payments`, { payment_method_id: cash, amount }, randomUUID());
const finish = (who: Who, saleId: string, body: object) =>
  api.post(who, `/sales/${saleId}/finish`, body);
const pomadeOnHand = async (): Promise<number> =>
  (
    await s.prisma.branch_stock_levels.findFirstOrThrow({
      where: { branch_id: branches.B3, product_id: products.POMADE },
    })
  ).quantity_on_hand;
const productSales = () => s.prisma.sales.count({ where: { visit_id: null } });
const forbidden = (required: string) => ({
  code: ErrorCode.FORBIDDEN,
  context: { required },
});

describe('FINISH of a product-only sale (P4.SAL.10 · P4-RULE-10 · P4-RULE-12)', () => {
  it('Scenario: Pomade paid in cash — 200, status 2, B3-2026-OCT-00001, visit_id null, product_only', async () => {
    const saleId = await pomadeSale();
    expect((await pay(AUNG, saleId, 12_000)).status).toBe(201);
    const res = await finish(AUNG, saleId, { expected_total_amount: 12_000 });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      status: SaleStatus.FINISHED,
      receipt_number: 'B3-2026-OCT-00001',
      business_date: '2026-10-05',
      visit_id: null,
      kind: 'product_only',
      total_amount: 12_000,
      paid_amount: 12_000,
    });
  });

  it('Scenario: Nothing to finish — an empty sale answers 422 no_lines and takes no receipt number', async () => {
    const empty = await createSale(AUNG, { branch_id: branches.B3 });
    expect(empty.status).toBe(201);
    expect(empty.body).toMatchObject({ total_amount: 0, items: [] });
    const res = await finish(AUNG, empty.body.id, { expected_total_amount: 0 });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe(ErrorCode.NO_LINES);
    // The next sale finished takes the very next number: 00002, none was spent on the refusal.
    const next = await pomadeSale();
    await pay(AUNG, next, 12_000);
    const done = await finish(AUNG, next, { expected_total_amount: 12_000 });
    expect(done.body.receipt_number).toBe('B3-2026-OCT-00002');
  });

  it('Scenario: The only line was removed — 422 no_lines', async () => {
    const saleId = await pomadeSale();
    const line = (await s.prisma.sale_items.findFirstOrThrow({ where: { sale_id: saleId } })).id;
    const removed = await api.post(AUNG, `/sales/${saleId}/items/${line}/remove`, {
      reason: 'Customer changed his mind',
    });
    expect(removed.status).toBe(200);
    expect(removed.body.total_amount).toBe(0);
    const res = await finish(AUNG, saleId, { expected_total_amount: 0 });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe(ErrorCode.NO_LINES);
  });

  it('Scenario: Paid less than the total — 24,000 with 12,000 paid answers 422 amount_mismatch, remaining 12,000', async () => {
    const saleId = await pomadeSale(AUNG, 2);
    expect((await pay(AUNG, saleId, 12_000)).status).toBe(201);
    const res = await finish(AUNG, saleId, { expected_total_amount: 24_000 });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe(ErrorCode.AMOUNT_MISMATCH);
    expect(res.body.context).toMatchObject({ remaining_amount: 12_000 });
  });
});

describe('a product-only sale is created at the counter (P4.SAL.03)', () => {
  const K21 = randomUUID();

  it('Scenario: Ko Aung sells one Pomade — 201, OPEN, no visit, product_only, 12,000', async () => {
    const res = await createSale(AUNG, { branch_id: branches.B3, items: [POMADE_ONE] }, K21);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      status: SaleStatus.OPEN,
      visit_id: null,
      kind: 'product_only',
      branch_id: branches.B3,
      subtotal_amount: 12_000,
      total_amount: 12_000,
    });
    expect(res.body.items).toHaveLength(1);
    expect(res.body.items[0]).toMatchObject({
      line_type: 2,
      product_id: products.POMADE,
      quantity: 1,
      unit_price_amount: 12_000,
      line_total_amount: 12_000,
      performed_by: null,
    });
  });

  it('Scenario: The same tap twice — 200, Idempotent-Replayed, the same sale, one sale from that tap', async () => {
    const before = await productSales();
    const again = await createSale(AUNG, { branch_id: branches.B3, items: [POMADE_ONE] }, K21);
    expect(again.status).toBe(200);
    expect(again.headers['idempotent-replayed']).toBe('true');
    const stored = await s.prisma.sales.findMany({ where: { client_request_id: K21 } });
    expect(stored).toHaveLength(1);
    expect(again.body.id).toBe(stored[0]?.id);
    expect(await productSales()).toBe(before);
  });

  it('Scenario: The same key for another branch — 422 idempotency_mismatch', async () => {
    // U Kyaw Zin covers every branch, so the guard lets him through to the key check.
    const key = randomUUID();
    expect((await createSale(KYAW_ZIN, { branch_id: branches.B3 }, key)).status).toBe(201);
    const res = await createSale(KYAW_ZIN, { branch_id: branches.B1 }, key);
    expect(res.status).toBe(422);
    expect(res.body.code).toBe(ErrorCode.IDEMPOTENCY_MISMATCH);
  });

  it('Scenario: A missing key — 400 idempotency_key_required', async () => {
    const res = await api.post(AUNG, '/sales', { branch_id: branches.B3 });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe(ErrorCode.IDEMPOTENCY_KEY_REQUIRED);
  });

  it('Scenario: A shop-use item refuses the whole request — 422 product_not_sellable, no sale created', async () => {
    const before = await productSales();
    const res = await createSale(AUNG, {
      branch_id: branches.B3,
      items: [{ product_id: products.POMADE }, { product_id: products.HAIR_COLOUR_BLACK }],
    });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe(ErrorCode.PRODUCT_NOT_SELLABLE);
    expect(await productSales()).toBe(before);
  });

  it('Scenario: Another branch — Ko Htet (B1 only) is 403 with required sale.create', async () => {
    const res = await createSale(HTET, { branch_id: branches.B3 });
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject(forbidden('sale.create'));
  });

  it('Scenario: A service on a product sale — 422 service_requires_visit, the sale keeps Pomade only', async () => {
    const saleId = await pomadeSale();
    const res = await api.post(AUNG, `/sales/${saleId}/items`, {
      line_type: 1,
      service_id: FIXTURE_IDS.services.HAIRCUT,
    });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe(ErrorCode.SERVICE_REQUIRES_VISIT);
    expect((await api.get(AUNG, `/sales/${saleId}`)).body.items).toHaveLength(1);
  });

  it('a line add and a quantity change work on a product-only sale for its creator', async () => {
    const saleId = await pomadeSale();
    const added = await api.post(AUNG, `/sales/${saleId}/items`, {
      line_type: 2,
      product_id: products.POMADE,
      quantity: 2,
    });
    expect(added.status).toBe(200);
    expect(added.body.total_amount).toBe(36_000);
    const line = added.body.items[1].id as string;
    const changed = await api.patch(AUNG, `/sales/${saleId}/items/${line}`, { quantity: 3 });
    expect(changed.status).toBe(200);
    expect(changed.body.total_amount).toBe(48_000);
    const removed = await api.post(AUNG, `/sales/${saleId}/items/${line}/remove`, {
      reason: 'Changed his mind',
    });
    expect(removed.status).toBe(200);
    expect(removed.body.total_amount).toBe(12_000);
  });
});

describe('the creator works a product-only sale; anyone else needs the sale codes (P4-RULE-03)', () => {
  it('Scenario: The creator takes cash — 201, collected by Ko Aung, remaining 0', async () => {
    const saleId = await pomadeSale();
    const res = await pay(AUNG, saleId, 12_000);
    expect(res.status).toBe(201);
    expect(res.body.remaining_amount).toBe(0);
    expect(res.body.payments[0].collected_by).toMatchObject({ id: employees.E004 });
  });

  it('Scenario: The actions of the creator — edit, take payment, cancel; Finish only once paid', async () => {
    const saleId = await pomadeSale();
    const unpaid = await api.get(AUNG, `/sales/${saleId}`);
    expect(unpaid.body.actions).toMatchObject({
      edit_lines: true,
      take_payment: true,
      mark_incomplete: true,
      finish: false,
    });
    await pay(AUNG, saleId, 12_000);
    const paid = await api.get(AUNG, `/sales/${saleId}`);
    expect(paid.body.actions).toMatchObject({ finish: true, finish_needs_reason: false });
  });

  it('Scenario: A colleague reads it — Ko Min is 403 sale.view', async () => {
    const saleId = await pomadeSale();
    const res = await api.get(MIN, `/sales/${saleId}`);
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject(forbidden('sale.view'));
  });

  it('Scenario: A colleague adds a line — Ko Min is 403 visit.update, no line added', async () => {
    const saleId = await pomadeSale();
    const res = await api.post(MIN, `/sales/${saleId}/items`, {
      line_type: 2,
      product_id: products.POMADE,
    });
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject(forbidden('visit.update'));
    expect((await api.get(AUNG, `/sales/${saleId}`)).body.items).toHaveLength(1);
  });

  it('Scenario: A colleague takes the payment — Ko Min is 403 sale.finish_override', async () => {
    const saleId = await pomadeSale();
    const res = await pay(MIN, saleId, 12_000);
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject(forbidden('sale.finish_override'));
  });

  it('Scenario: The manager finishes for the creator — needs override_reason, finished_by Ma Hnin', async () => {
    const saleId = await pomadeSale();
    await pay(AUNG, saleId, 12_000);
    const without = await finish(HNIN, saleId, { expected_total_amount: 12_000 });
    expect(without.status).toBe(400);
    expect(without.body.code).toBe(ErrorCode.REASON_REQUIRED);
    const res = await finish(HNIN, saleId, {
      expected_total_amount: 12_000,
      override_reason: 'Ko Aung went on a break',
    });
    expect(res.status).toBe(200);
    expect(res.body.finished_by).toMatchObject({ display_name: expect.any(String) });
    const stored = await s.prisma.sales.findUniqueOrThrow({ where: { id: saleId } });
    expect(stored.finished_by_user_id).toBe(FIXTURE_IDS.users.E002);
  });
});

describe('an OPEN product-only sale is cancelled with a reason (owner PL1 = A · P4.SAL.11)', () => {
  const cancel = (who: Who, saleId: string, reason: string) =>
    api.post(who, `/sales/${saleId}/cancel`, { reason });
  const cancelAudits = (saleId: string) =>
    s.prisma.audit_events.count({ where: { action: 'sale.cancel', entity_id: saleId } });

  it('Scenario: The customer changed his mind — 200, status 0, cancelled_at, stock unchanged', async () => {
    const saleId = await pomadeSale();
    // The finished sales above took Pomade off the shelf; a cancel moves nothing.
    const onHand = await pomadeOnHand();
    const movements = await s.prisma.stock_movements.count();
    const res = await cancel(AUNG, saleId, 'Customer changed his mind');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe(SaleStatus.CANCELLED);
    expect(res.body.cancelled_at).not.toBeNull();
    expect(res.body.items).toHaveLength(1);
    expect(await pomadeOnHand()).toBe(onHand);
    expect(await s.prisma.stock_movements.count()).toBe(movements);
    const [audit] = await s.prisma.audit_events.findMany({
      where: { action: 'sale.cancel', entity_id: saleId },
    });
    expect(audit).toMatchObject({
      reason: 'Customer changed his mind',
      actor_user_id: FIXTURE_IDS.users.E004,
      branch_id: branches.B3,
    });
  });

  it('Scenario: Money was taken — 422 payments_exist and the sale stays OPEN', async () => {
    const saleId = await pomadeSale();
    await pay(AUNG, saleId, 12_000);
    const res = await cancel(AUNG, saleId, 'Customer changed his mind');
    expect(res.status).toBe(422);
    expect(res.body.code).toBe(ErrorCode.PAYMENTS_EXIST);
    expect((await api.get(AUNG, `/sales/${saleId}`)).body.status).toBe(SaleStatus.OPEN);
  });

  it('Scenario: No reason — 400 reason_required', async () => {
    const saleId = await pomadeSale();
    const res = await cancel(AUNG, saleId, '');
    expect(res.status).toBe(400);
    expect(res.body.code).toBe(ErrorCode.REASON_REQUIRED);
  });

  it('Scenario: A sale with a visit — 422 use_visit_incomplete', async () => {
    // Design D2: `sale.creator` is none for a sale with a visit, so the guard needs `sale.delete` (Ma Hnin);
    // the spec scenario names Ko Aung, whom the guard answers 403 first (Departures).
    const visit = await api.start(AUNG, []);
    const res = await cancel(HNIN, visit.sale.id, 'Customer left');
    expect(res.status).toBe(422);
    expect(res.body.code).toBe(ErrorCode.USE_VISIT_INCOMPLETE);
  });

  it('Scenario: The manager cancels a colleague’s sale — Ko Min 403 sale.delete, Ma Hnin 200', async () => {
    const saleId = await pomadeSale();
    const denied = await cancel(MIN, saleId, 'Left open by mistake');
    expect(denied.status).toBe(403);
    expect(denied.body).toMatchObject(forbidden('sale.delete'));
    const res = await cancel(HNIN, saleId, 'Left open by mistake');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe(SaleStatus.CANCELLED);
  });

  it('Scenario: Cancel twice — 200 with status 0 and no second audit row', async () => {
    const saleId = await pomadeSale();
    await cancel(AUNG, saleId, 'Customer changed his mind');
    const again = await cancel(AUNG, saleId, 'Customer changed his mind');
    expect(again.status).toBe(200);
    expect(again.body.status).toBe(SaleStatus.CANCELLED);
    expect(await cancelAudits(saleId)).toBe(1);
  });

  it('Scenario: A finished sale — 409 invalid_transition, status 2, no correction_path', async () => {
    const saleId = await pomadeSale();
    await pay(AUNG, saleId, 12_000);
    expect((await finish(AUNG, saleId, { expected_total_amount: 12_000 })).status).toBe(200);
    const res = await cancel(AUNG, saleId, 'Too late');
    expect(res.status).toBe(409);
    expect(res.body.code).toBe(ErrorCode.INVALID_TRANSITION);
    expect(res.body.context).toStrictEqual({ status: SaleStatus.FINISHED });
  });
});

describe('the day and payroll locks of a product-only sale', () => {
  it('Scenario: A finalized payroll period does not stop a product sale — 200', async () => {
    const company = await s.prisma.companies.findFirstOrThrow();
    const at = new Date('2026-11-01T09:00:00+06:30');
    await s.prisma.payroll_runs.create({
      data: {
        id: randomUUID(),
        company_id: company.id,
        period_start: new Date('2026-10-01T00:00:00Z'),
        period_end: new Date('2026-10-31T00:00:00Z'),
        status: PayrollRunStatus.FINALIZED,
        calculated_at: at,
        calculated_by_user_id: FIXTURE_IDS.users.E001,
        rules_snapshot: {},
        finalized_at: at,
        finalized_by_user_id: FIXTURE_IDS.users.E001,
        created_by_user_id: FIXTURE_IDS.users.E001,
      },
    });
    const saleId = await pomadeSale();
    await pay(AUNG, saleId, 12_000);
    const res = await finish(AUNG, saleId, { expected_total_amount: 12_000 });
    expect(res.status).toBe(200);
  });

  it('Scenario: A closed day — 422 day_closed with business_date and correction_path reopen, no sale created', async () => {
    await s.prisma.daily_closings.create({
      data: {
        id: randomUUID(),
        branch_id: branches.B3,
        business_date: new Date('2026-10-05T00:00:00Z'),
        status: DailyClosingStatus.CLOSED,
        counted_cash_amount: 0n,
        closed_at: new Date('2026-10-05T10:59:00+06:30'),
        closed_by_user_id: FIXTURE_IDS.users.E001,
      },
    });
    const before = await productSales();
    const res = await createSale(AUNG, { branch_id: branches.B3, items: [POMADE_ONE] });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe(ErrorCode.DAY_CLOSED);
    expect(res.body.context).toMatchObject({
      business_date: '2026-10-05',
      correction_path: 'reopen',
    });
    expect(await productSales()).toBe(before);
  });
});
