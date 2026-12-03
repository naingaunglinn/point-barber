import { randomUUID } from 'node:crypto';

import { ErrorCode, MovementType, businessDateOf } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { SalesStockRegistry } from '../src/modules/inventory/index.js';
import { scenarioOpeningStock } from './builders/stock.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';
import { type WalkinHttp, walkinHttp } from './helpers/walkin-http.js';

// add-product-lines tasks 6.1, 6.3 (the sale's receipt), 6.4 and 6.5 — sales-checkout spec "FINISH takes each
// sold product out of stock at the sale's branch", "The receipt prints product lines and a product sale has no
// barber line", "\"Was it saved?\" is answered by the client request id" and "Product-line and product-sale
// actions leave an audit trail" (P4.SAL.10 · P4.REQ.01 · P4-RULE-10 / 21 / 22 · P6-RULE-02 / 03 / 11 · owner D5).
// Monday 05/Oct/2026 at B3: Pomade 5 on the shelf before every scenario (the helper resets it), Ko Aung's
// Haircut 10,000, Pomade 12,000.
const { branches, products, services } = FIXTURE_IDS;
const AUNG = 'E004' as const;
const MIN = 'E005' as const;
const NOW = new Date('2026-10-05T10:42:00+06:30');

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

const setOnHand = (quantity: number) =>
  s.prisma.branch_stock_levels.updateMany({
    where: { branch_id: branches.B3, product_id: products.POMADE },
    data: { quantity_on_hand: quantity },
  });
const onHand = async (): Promise<number> =>
  (
    await s.prisma.branch_stock_levels.findFirstOrThrow({
      where: { branch_id: branches.B3, product_id: products.POMADE },
    })
  ).quantity_on_hand;
const saleOutRows = async (saleId: string) => {
  const items = await s.prisma.sale_items.findMany({ where: { sale_id: saleId } });
  return s.prisma.stock_movements.findMany({
    where: {
      movement_type: MovementType.SALE_OUT,
      sale_item_id: { in: items.map((item) => item.id) },
    },
  });
};
const pomadeLine = { line_type: 2, product_id: products.POMADE };

/** A visit sale of `who`: Haircut 10,000 and Pomade `quantity`, COMPLETED, paid in full in cash. */
async function paidVisitSale(quantity: number, who: typeof AUNG | typeof MIN = AUNG) {
  const visit = await api.start(who, [services.HAIRCUT]);
  const added = await api.post(who, `/sales/${visit.sale.id}/items`, { ...pomadeLine, quantity });
  expect(added.status).toBe(200);
  await api.complete(who, visit.id);
  const total = (who === AUNG ? 10_000 : 8_000) + quantity * 12_000;
  await api.pay(who, visit.sale.id, { payment_method_id: cash, amount: total });
  return { saleId: visit.sale.id as string, total };
}
const finish = (saleId: string, total: number, who: typeof AUNG | typeof MIN = AUNG) =>
  api.post(who, `/sales/${saleId}/finish`, { expected_total_amount: total });

describe('FINISH takes each sold product out of stock (step 16 · P6-RULE-02 · owner D5)', () => {
  it('Scenario: Two Pomade leave the shelf — one SALE_OUT of −2, Pomade 3, the Haircut posts nothing, the list shows the receipt label', async () => {
    const { saleId, total } = await paidVisitSale(2);
    expect(total).toBe(34_000);
    const res = await finish(saleId, total);
    expect(res.status).toBe(200);
    expect(res.body.receipt_number).toBe('B3-2026-OCT-00001');
    const sale = await s.prisma.sales.findUniqueOrThrow({ where: { id: saleId } });
    const line = await s.prisma.sale_items.findFirstOrThrow({
      where: { sale_id: saleId, line_type: 2 },
    });
    const movements = await saleOutRows(saleId);
    expect(movements).toHaveLength(1);
    expect(movements[0]).toMatchObject({
      movement_type: MovementType.SALE_OUT,
      branch_id: branches.B3,
      product_id: products.POMADE,
      quantity_delta: -2,
      sale_item_id: line.id,
      recorded_by_user_id: FIXTURE_IDS.users.E004,
    });
    expect(movements[0]?.occurred_at).toStrictEqual(sale.finished_at);
    expect(businessDateOf(movements[0]?.business_date ?? new Date(0))).toBe('2026-10-05');
    expect(await onHand()).toBe(3);
    // The movements list (P6.STK.03) is add-stock-levels-usage A4 and is not on `main` yet; its reference label
    // comes from this change's side of the port, which is checked here (Departures).
    const labels = await s.app.get(SalesStockRegistry).sales.referenceLabels(s.prisma, {
      sale_item_ids: [line.id],
      refund_item_ids: [],
    });
    expect(labels.get(line.id)).toStrictEqual({ id: saleId, label: 'B3-2026-OCT-00001' });
  });

  it('Scenario: FINISH twice — 200 with the same number and still exactly one SALE_OUT; Pomade stays at 3', async () => {
    await setOnHand(5);
    const { saleId, total } = await paidVisitSale(2);
    const first = await finish(saleId, total);
    const again = await finish(saleId, total);
    expect(again.status).toBe(200);
    expect(again.body.receipt_number).toBe(first.body.receipt_number);
    expect(await saleOutRows(saleId)).toHaveLength(1);
    expect(await onHand()).toBe(3);
  });

  it('Scenario: Below zero — 6 from a shelf of 5 leaves −1 and the response warns negative_stock −1', async () => {
    await setOnHand(5);
    const { saleId, total } = await paidVisitSale(6);
    expect(total).toBe(82_000);
    const res = await finish(saleId, total);
    expect(res.status).toBe(200);
    expect(await onHand()).toBe(-1);
    expect(res.body.warnings).toContainEqual({
      code: 'negative_stock',
      params: { branch_id: branches.B3, product_id: products.POMADE, quantity_on_hand: -1 },
    });
  });

  it('Scenario: A removed line posts nothing — Pomade 2 and a removed Pomade 1 write one SALE_OUT of −2', async () => {
    await setOnHand(5);
    const visit = await api.start(AUNG, [services.HAIRCUT]);
    await api.post(AUNG, `/sales/${visit.sale.id}/items`, { ...pomadeLine, quantity: 2 });
    const extra = await api.post(AUNG, `/sales/${visit.sale.id}/items`, {
      ...pomadeLine,
      quantity: 1,
    });
    const removedId = extra.body.items.at(-1).id as string;
    const removed = await api.post(AUNG, `/sales/${visit.sale.id}/items/${removedId}/remove`, {
      reason: 'Changed his mind',
    });
    expect(removed.body.total_amount).toBe(34_000);
    await api.complete(AUNG, visit.id);
    await api.pay(AUNG, visit.sale.id, { payment_method_id: cash, amount: 34_000 });
    expect((await finish(visit.sale.id, 34_000)).status).toBe(200);
    const movements = await saleOutRows(visit.sale.id);
    expect(movements.map((movement) => movement.quantity_delta)).toStrictEqual([-2]);
    expect(await onHand()).toBe(3);
  });

  it('Scenario: A refused FINISH moves nothing — amount_mismatch leaves Pomade at 5', async () => {
    await setOnHand(5);
    const visit = await api.start(AUNG, [services.HAIRCUT]);
    await api.post(AUNG, `/sales/${visit.sale.id}/items`, pomadeLine);
    await api.complete(AUNG, visit.id);
    await api.pay(AUNG, visit.sale.id, { payment_method_id: cash, amount: 10_000 });
    const res = await finish(visit.sale.id, 22_000);
    expect(res.status).toBe(422);
    expect(res.body.code).toBe(ErrorCode.AMOUNT_MISMATCH);
    expect(await saleOutRows(visit.sale.id)).toHaveLength(0);
    expect(await onHand()).toBe(5);
    // Close the visit so Ko Aung's next START is not blocked by an unpaid one.
    await api.pay(AUNG, visit.sale.id, { payment_method_id: cash, amount: 12_000 });
    expect((await finish(visit.sale.id, 22_000)).status).toBe(200);
  });

  it('Scenario: A product sale — one SALE_OUT of −1 at B3, Pomade 4; its receipt has no barber', async () => {
    await setOnHand(5);
    const created = await api.post(
      AUNG,
      '/sales',
      { branch_id: branches.B3, items: [{ product_id: products.POMADE }] },
      randomUUID(),
    );
    expect(created.status).toBe(201);
    const saleId = created.body.id as string;
    await api.pay(AUNG, saleId, { payment_method_id: cash, amount: 12_000 });
    const res = await finish(saleId, 12_000);
    expect(res.status).toBe(200);
    expect((await saleOutRows(saleId)).map((movement) => movement.quantity_delta)).toStrictEqual([
      -1,
    ]);
    expect(await onHand()).toBe(4);
    const receipt = await api.get(AUNG, `/sales/${saleId}/receipt?format=json`);
    expect(receipt.status).toBe(200);
    expect(receipt.body.barbers).toStrictEqual([]);
    expect(receipt.body.lines).toHaveLength(1);
    expect(receipt.body.lines[0]).toMatchObject({
      description_en: 'Pomade',
      performer: null,
      quantity: 1,
      unit_price_amount: 12_000,
      amount: 12_000,
    });
  });

  it('Scenario: Two sales at the same moment — Pomade 2 and 1 finished together leave 2, no deadlock', async () => {
    await setOnHand(5);
    const first = await paidVisitSale(2, AUNG);
    const second = await paidVisitSale(1, MIN);
    const [a, b] = await Promise.all([
      finish(first.saleId, first.total, AUNG),
      finish(second.saleId, second.total, MIN),
    ]);
    expect([a.status, b.status]).toStrictEqual([200, 200]);
    expect(await saleOutRows(first.saleId)).toHaveLength(1);
    expect(await saleOutRows(second.saleId)).toHaveLength(1);
    expect(await onHand()).toBe(2);
  });
});

describe('a visit receipt prints a product line without a performer (AD-RCPT-01 · D-PAY-06)', () => {
  it('Haircut with its barber, Pomade with none — barbers lists Ko Aung only', async () => {
    await setOnHand(5);
    const { saleId, total } = await paidVisitSale(2);
    await finish(saleId, total);
    const receipt = await api.get(AUNG, `/sales/${saleId}/receipt?format=json`);
    expect(receipt.status).toBe(200);
    expect(receipt.body.barbers).toHaveLength(1);
    const [haircut, pomade] = receipt.body.lines;
    expect(haircut.performer).toBe(receipt.body.barbers[0]);
    expect(pomade).toMatchObject({
      description_en: 'Pomade',
      performer: null,
      quantity: 2,
      amount: 24_000,
    });
  });
});

describe('"Was it saved?" is answered by the client request id (P4.REQ.01 · P4-RULE-22)', () => {
  it('a product-only sale is found by its key for its creator, and not for anyone else', async () => {
    const key = randomUUID();
    const created = await api.post(AUNG, '/sales', { branch_id: branches.B3 }, key);
    expect(created.status).toBe(201);
    const found = await api.get(AUNG, `/me/requests/${key}`);
    expect(found.status).toBe(200);
    expect(found.body).toStrictEqual({
      client_request_id: key,
      resource_type: 'sale',
      id: created.body.id,
      sale_id: created.body.id,
      visit_id: null,
    });
    const other = await api.get('E005', `/me/requests/${key}`);
    expect(other.status).toBe(404);
  });
});

describe('product-line and product-sale actions leave an audit trail (P4-RULE-21)', () => {
  const rows = (saleId: string, action: string) =>
    s.prisma.audit_events.findMany({ where: { entity_id: saleId, action } });

  it('sale.create, sale.item_add, sale.item_update and sale.cancel carry actor and branch; a replay and an unchanged quantity add none', async () => {
    const key = randomUUID();
    const created = await api.post(AUNG, '/sales', { branch_id: branches.B3 }, key);
    const saleId = created.body.id as string;
    expect(await rows(saleId, 'sale.create')).toMatchObject([
      { actor_user_id: FIXTURE_IDS.users.E004, branch_id: branches.B3 },
    ]);
    await api.post(AUNG, '/sales', { branch_id: branches.B3 }, key);
    expect(await rows(saleId, 'sale.create')).toHaveLength(1);

    const added = await api.post(AUNG, `/sales/${saleId}/items`, pomadeLine);
    const itemId = added.body.items[0].id as string;
    expect(await rows(saleId, 'sale.item_add')).toMatchObject([
      { actor_user_id: FIXTURE_IDS.users.E004, branch_id: branches.B3 },
    ]);

    const changed = await api.patch(AUNG, `/sales/${saleId}/items/${itemId}`, { quantity: 2 });
    expect(changed.status).toBe(200);
    expect(await rows(saleId, 'sale.item_update')).toMatchObject([
      { before_data: { quantity: 1 }, after_data: { quantity: 2 } },
    ]);
    await api.patch(AUNG, `/sales/${saleId}/items/${itemId}`, { quantity: 2 });
    expect(await rows(saleId, 'sale.item_update')).toHaveLength(1);

    await api.post(AUNG, `/sales/${saleId}/cancel`, { reason: 'Customer changed his mind' });
    await api.post(AUNG, `/sales/${saleId}/cancel`, { reason: 'Customer changed his mind' });
    expect(await rows(saleId, 'sale.cancel')).toMatchObject([
      { reason: 'Customer changed his mind', actor_user_id: FIXTURE_IDS.users.E004 },
    ]);
  });
});
