import { randomUUID } from 'node:crypto';

import { AuditSource, ErrorCode, SaleItemLineType, saleSchema } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { type DomainEvent, DomainEvents } from '../src/common/events/domain-events.js';
import { scenarioOpeningStock } from './builders/stock.js';
import { SA_LINES, adjustableSale } from './builders/adjustable-sale.js';
import { homeVisitSale, openDifferenceSale } from './builders/open-sale.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';
import { type WalkinHttp, walkinHttp } from './helpers/walkin-http.js';

// add-price-override tasks 2.1, 2.4, 2.5, 3.2, 3.3 — sales-checkout spec "A holder of `sale.override_price` sets
// the charged price of a line, with a reason", "Sending the list price back resets the override", "A price is
// changed only on an active line of an open sale", "The transport fee line takes a price override like any
// line" and "A price change writes one audit row" (P4.SAL.07 · D-SVC-04 · P4-RULE-01 / 03 / 04 / 05 / 12 / 21 /
// 22 · owner PO-A = A, PO-B = A). Monday 05/Oct/2026 at B3, 10:38 AM: Ko Aung's Haircut 10,000 (his barber
// price), Ko Min's 8,000; Ma Hnin (Manager · B3), Ko Zaw (Manager · B1), U Kyaw Zin (Admin). Money is whole kyats.
const { branches, products, services, users } = FIXTURE_IDS;
const AUNG = 'E004' as const;
const MIN = 'E005' as const;
const HNIN = 'E002' as const;
const ZAW = 'E003' as const;
const ZIN = 'E001' as const;
const NOW = new Date('2026-10-05T10:38:00+06:30');
const COMPLAINT = 'Customer complaint — uneven fringe';

let s: SeededApp;
let api: WalkinHttp;
let cash: string;
const updated: DomainEvent[] = [];

beforeAll(async () => {
  s = await seededApp(NOW);
  api = walkinHttp(s);
  await scenarioOpeningStock(s.prisma);
  cash = (await s.prisma.payment_methods.findFirstOrThrow({ where: { code: 'CASH' } })).id;
  s.app.get(DomainEvents).on('sale.updated', (event) => {
    updated.push(event);
  });
}, 60_000);
afterAll(() => s.close());

interface Line {
  readonly id: string;
  readonly service_id: string | null;
  readonly line_type: number;
  readonly list_price_amount: number;
  readonly unit_price_amount: number;
  readonly price_overridden: boolean;
  readonly price_override_reason: string | null;
  readonly price_override_by: { user_id: string } | null;
  readonly performed_by: { id: string } | null;
  readonly removed_at: string | null;
}
const setPrice = (
  who: 'E001' | 'E002' | 'E003' | 'E004',
  saleId: string,
  itemId: string,
  body: object,
) => api.post(who, `/sales/${saleId}/items/${itemId}/price`, body);
const linesOf = (body: { items: Line[] }) => body.items;
const first = (visit: { sale: { items: readonly unknown[] } }) => visit.sale.items[0] as Line;
const priceAudits = (saleId: string) =>
  s.prisma.audit_events.findMany({
    where: { action: 'sale.price_override', entity_id: saleId },
    orderBy: [{ occurred_at: 'asc' }, { id: 'asc' }],
  });
const triggerRows = (itemId: string) =>
  s.prisma.audit_events.count({
    where: { entity_type: 'sale_items', entity_id: itemId, source: AuditSource.DB_TRIGGER },
  });
// Rows tie on `occurred_at` at one fixed clock instant, so a test that asserts the order of two audited writes
// moves the clock between them (the audit-order rule of the coding rules).
const tick = () => s.clock?.set(new Date(s.clock.now().getTime() + 1_000));
const stored = (itemId: string) => s.prisma.sale_items.findUniqueOrThrow({ where: { id: itemId } });
const saleOf = async (who: 'E001' | 'E002' | 'E004', saleId: string) => {
  const res = await api.get(who, `/sales/${saleId}`);
  expect(res.status).toBe(200);
  return saleSchema.parse(res.body);
};

describe('a holder of sale.override_price sets the charged price of a line (P4.SAL.07)', () => {
  it('Scenario: The manager lowers a haircut — list kept, reason, by, total 8,000', async () => {
    const visit = await api.start(AUNG, [services.HAIRCUT]);
    const res = await setPrice(HNIN, visit.sale.id, first(visit).id, {
      unit_price_amount: 8_000,
      reason: COMPLAINT,
    });
    expect(res.status).toBe(200);
    expect(linesOf(res.body)[0]).toMatchObject({
      list_price_amount: 10_000,
      unit_price_amount: 8_000,
      price_overridden: true,
      price_override_reason: COMPLAINT,
      price_override_by: { user_id: users.E002 },
      performed_by: { id: FIXTURE_IDS.employees.E004 },
      description_en: 'Haircut',
    });
    expect(res.body).toMatchObject({ subtotal_amount: 8_000, total_amount: 8_000 });
    const row = await stored(first(visit).id);
    expect([row.list_price_amount, row.unit_price_amount, row.price_override_reason]).toStrictEqual(
      [10_000n, 8_000n, COMPLAINT],
    );
  });

  it('Scenario: A price above the list — Ko Min 8,000 → 9,000', async () => {
    const visit = await api.start(MIN, [services.HAIRCUT]);
    const res = await setPrice(HNIN, visit.sale.id, first(visit).id, {
      unit_price_amount: 9_000,
      reason: 'Very long hair',
    });
    expect(res.status).toBe(200);
    expect(linesOf(res.body)[0]).toMatchObject({
      list_price_amount: 8_000,
      unit_price_amount: 9_000,
    });
    expect(res.body.total_amount).toBe(9_000);
  });

  it('Scenario: One line of two — Shave 3,000 → 2,000, total 12,000, the Haircut unchanged', async () => {
    const visit = await api.start(AUNG, [services.HAIRCUT, services.SHAVE]);
    expect(visit.sale.total_amount).toBe(13_000);
    const shave = (visit.sale.items as unknown as Line[]).find(
      (line) => line.service_id === services.SHAVE,
    );
    const res = await setPrice(HNIN, visit.sale.id, shave?.id ?? '', {
      unit_price_amount: 2_000,
      reason: 'Short beard',
    });
    expect(res.status).toBe(200);
    expect(res.body.total_amount).toBe(12_000);
    const haircut = linesOf(res.body).find((line) => line.service_id === services.HAIRCUT);
    expect(haircut).toMatchObject({ unit_price_amount: 10_000, price_overridden: false });
  });

  it('Scenario: A product line — Pomade 2 × 12,000 → unit 10,000, line total 20,000, list 12,000', async () => {
    const created = await api.post(
      AUNG,
      '/sales',
      { branch_id: branches.B3, items: [{ product_id: products.POMADE, quantity: 2 }] },
      randomUUID(),
    );
    expect(created.status).toBe(201);
    expect(created.body.total_amount).toBe(24_000);
    const res = await setPrice(HNIN, created.body.id, created.body.items[0].id, {
      unit_price_amount: 10_000,
      reason: 'Damaged box',
    });
    expect(res.status).toBe(200);
    expect(linesOf(res.body)[0]).toMatchObject({
      line_type: SaleItemLineType.PRODUCT,
      quantity: 2,
      list_price_amount: 12_000,
      unit_price_amount: 10_000,
      line_total_amount: 20_000,
    });
    expect(res.body.total_amount).toBe(20_000);
  });

  it('Scenario: Zero is a price — 200, total 0', async () => {
    const visit = await api.start(AUNG, [services.HAIRCUT]);
    const res = await setPrice(HNIN, visit.sale.id, first(visit).id, {
      unit_price_amount: 0,
      reason: 'Redo of a cut from yesterday',
    });
    expect(res.status).toBe(200);
    expect(linesOf(res.body)[0]).toMatchObject({ unit_price_amount: 0, price_overridden: true });
    expect(res.body.total_amount).toBe(0);
  });

  it('Scenario: Below zero or not whole kyats — each 400 validation on unit_price_amount, the line unchanged', async () => {
    const visit = await api.start(AUNG, [services.HAIRCUT]);
    const id = first(visit).id;
    for (const price of [-1, 8_000.5, '8000', 2 ** 53]) {
      const res = await setPrice(HNIN, visit.sale.id, id, {
        unit_price_amount: price,
        reason: 'x',
      });
      expect(res.status, String(price)).toBe(400);
      expect(res.body.code).toBe(ErrorCode.VALIDATION);
      expect(res.body.errors[0].field).toBe('unit_price_amount');
    }
    expect((await stored(id)).unit_price_amount).toBe(10_000n);
  });

  it('Scenario: No reason — missing, null, blank: each 400 reason_required, the line keeps 10,000', async () => {
    const visit = await api.start(AUNG, [services.HAIRCUT]);
    const id = first(visit).id;
    for (const body of [
      { unit_price_amount: 8_000 },
      { unit_price_amount: 8_000, reason: null },
      { unit_price_amount: 8_000, reason: '   ' },
    ]) {
      const res = await setPrice(HNIN, visit.sale.id, id, body);
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect(res.body.code).toBe(ErrorCode.REASON_REQUIRED);
    }
    expect((await stored(id)).unit_price_amount).toBe(10_000n);
    expect(await priceAudits(visit.sale.id)).toHaveLength(0);
  });

  it('Scenario: A reason is stored trimmed; one over 1,000 characters is 400 validation', async () => {
    const visit = await api.start(AUNG, [services.HAIRCUT]);
    const id = first(visit).id;
    const tooLong = await setPrice(HNIN, visit.sale.id, id, {
      unit_price_amount: 9_000,
      reason: 'r'.repeat(1_001),
    });
    expect(tooLong.status).toBe(400);
    expect(tooLong.body.errors[0].field).toBe('reason');
    const res = await setPrice(HNIN, visit.sale.id, id, {
      unit_price_amount: 9_000,
      reason: '  Spaces around  ',
    });
    expect(res.status).toBe(200);
    expect(linesOf(res.body)[0]?.price_override_reason).toBe('Spaces around');
  });

  it('Scenario: The performer without the code — 403 forbidden, context.required sale.override_price, nothing changes', async () => {
    const visit = await api.start(AUNG, [services.HAIRCUT]);
    const id = first(visit).id;
    const res = await setPrice(AUNG, visit.sale.id, id, { unit_price_amount: 8_000, reason: 'x' });
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({
      code: ErrorCode.FORBIDDEN,
      context: { required: 'sale.override_price' },
    });
    expect((await stored(id)).unit_price_amount).toBe(10_000n);
    expect((await saleOf(AUNG, visit.sale.id)).actions.override_price).toBe(false);
  });

  it('Scenario: A manager of another branch — Ko Zaw (B1) is 403 on a B3 sale', async () => {
    const visit = await api.start(AUNG, [services.HAIRCUT]);
    const id = first(visit).id;
    const res = await setPrice(ZAW, visit.sale.id, id, { unit_price_amount: 8_000, reason: 'x' });
    expect(res.status).toBe(403);
    expect((await stored(id)).unit_price_amount).toBe(10_000n);
  });

  it('Scenario: A holder changes the price of his own line — U Kyaw Zin 8,000 → 6,000', async () => {
    const visit = await api.start(ZIN, [services.HAIRCUT]);
    expect(first(visit).list_price_amount).toBe(8_000);
    const res = await setPrice(ZIN, visit.sale.id, first(visit).id, {
      unit_price_amount: 6_000,
      reason: 'Staff family',
    });
    expect(res.status).toBe(200);
    expect(linesOf(res.body)[0]).toMatchObject({
      unit_price_amount: 6_000,
      price_override_by: { user_id: users.E001 },
    });
    expect((await saleOf(ZIN, visit.sale.id)).actions.override_price).toBe(true);
  });

  it('a request without a session is 401; an item id that is not a UUID is 404', async () => {
    const visit = await api.start(AUNG, [services.HAIRCUT]);
    const anonymous = await s.http
      .post(`/api/v1/sales/${visit.sale.id}/items/${first(visit).id}/price`)
      .send({ unit_price_amount: 1, reason: 'x' });
    expect(anonymous.status).toBe(401);
    const res = await setPrice(HNIN, visit.sale.id, 'not-a-uuid', {
      unit_price_amount: 8_000,
      reason: 'x',
    });
    expect(res.status).toBe(404);
  });
});

describe('Sale.actions.override_price follows the code and the state', () => {
  it('Ma Hnin true on an OPEN sale; Ko Aung false; false for both after FINISH', async () => {
    const visit = await api.start(AUNG, [services.HAIRCUT]);
    expect((await saleOf(HNIN, visit.sale.id)).actions.override_price).toBe(true);
    expect((await saleOf(AUNG, visit.sale.id)).actions.override_price).toBe(false);
    await api.pay(AUNG, visit.sale.id, { payment_method_id: cash, amount: 10_000 });
    await api.complete(AUNG, visit.id);
    await api.finish(AUNG, visit.sale.id, { expected_total_amount: 10_000 });
    expect((await saleOf(HNIN, visit.sale.id)).actions.override_price).toBe(false);
  });
});

describe('sending the list price back resets the override (F-P4-03 · P4-RULE-22)', () => {
  it('Scenario: Back to the list price — NULL reason and person, total 10,000, a reset audit row without a reason', async () => {
    const visit = await api.start(AUNG, [services.HAIRCUT]);
    const id = first(visit).id;
    await setPrice(HNIN, visit.sale.id, id, { unit_price_amount: 8_000, reason: COMPLAINT });
    tick();
    const res = await setPrice(HNIN, visit.sale.id, id, { unit_price_amount: 10_000 });
    expect(res.status).toBe(200);
    expect(linesOf(res.body)[0]).toMatchObject({
      unit_price_amount: 10_000,
      price_overridden: false,
      price_override_reason: null,
      price_override_by: null,
    });
    expect(res.body.total_amount).toBe(10_000);
    const row = await stored(id);
    expect([row.price_override_reason, row.price_override_by_user_id]).toStrictEqual([null, null]);
    const audits = await priceAudits(visit.sale.id);
    expect(audits).toHaveLength(2);
    expect(audits[1]).toMatchObject({
      before_data: { item_id: id, unit_price_amount: 8_000 },
      after_data: { item_id: id, unit_price_amount: 10_000 },
      reason: null,
    });
  });

  it('a reason sent with the list price is ignored', async () => {
    const visit = await api.start(AUNG, [services.HAIRCUT]);
    const id = first(visit).id;
    await setPrice(HNIN, visit.sale.id, id, { unit_price_amount: 8_000, reason: COMPLAINT });
    tick();
    const res = await setPrice(HNIN, visit.sale.id, id, {
      unit_price_amount: 10_000,
      reason: 'ignored',
    });
    expect(res.status).toBe(200);
    expect(linesOf(res.body)[0]?.price_override_reason).toBeNull();
    expect((await priceAudits(visit.sale.id))[1]?.reason).toBeNull();
  });

  it('Scenario: The same price again — 200, the first reason kept, no audit row, no table write', async () => {
    const visit = await api.start(AUNG, [services.HAIRCUT]);
    const id = first(visit).id;
    await setPrice(HNIN, visit.sale.id, id, { unit_price_amount: 8_000, reason: COMPLAINT });
    const rows = await triggerRows(id);
    const res = await setPrice(HNIN, visit.sale.id, id, {
      unit_price_amount: 8_000,
      reason: 'Another reason',
    });
    expect(res.status).toBe(200);
    expect(linesOf(res.body)[0]).toMatchObject({ price_override_reason: COMPLAINT });
    expect(await priceAudits(visit.sale.id)).toHaveLength(1);
    expect(await triggerRows(id)).toBe(rows);
    const list = await setPrice(HNIN, visit.sale.id, id, { unit_price_amount: 10_000 });
    expect(list.status).toBe(200);
    const again = await setPrice(HNIN, visit.sale.id, id, { unit_price_amount: 10_000 });
    expect(again.status).toBe(200);
    expect(await priceAudits(visit.sale.id)).toHaveLength(2);
  });

  it('Scenario: A second override — U Kyaw Zin replaces the price, the reason and the person', async () => {
    const visit = await api.start(AUNG, [services.HAIRCUT]);
    const id = first(visit).id;
    await setPrice(HNIN, visit.sale.id, id, { unit_price_amount: 8_000, reason: COMPLAINT });
    const res = await setPrice(ZIN, visit.sale.id, id, {
      unit_price_amount: 7_000,
      reason: 'Owner approved',
    });
    expect(res.status).toBe(200);
    expect(linesOf(res.body)[0]).toMatchObject({
      list_price_amount: 10_000,
      unit_price_amount: 7_000,
      price_override_reason: 'Owner approved',
      price_override_by: { user_id: users.E001 },
    });
    expect(res.body.total_amount).toBe(7_000);
  });
});

describe('a price is changed only on an active line of an open sale (P4-RULE-01 · P4-RULE-12)', () => {
  const finishedHaircut = async () => {
    const visit = await api.start(AUNG, [services.HAIRCUT]);
    await api.pay(AUNG, visit.sale.id, { payment_method_id: cash, amount: 10_000 });
    await api.complete(AUNG, visit.id);
    await api.finish(AUNG, visit.sale.id, { expected_total_amount: 10_000 });
    return { saleId: visit.sale.id, itemId: first(visit).id };
  };

  it('Scenarios: FINISHED Haircut 10,000 — 8,000 → refund, 12,000 → difference_sale, 10,000 → no path; the line keeps 10,000', async () => {
    const { saleId, itemId } = await finishedHaircut();
    const lower = await setPrice(HNIN, saleId, itemId, {
      unit_price_amount: 8_000,
      reason: 'Complaint the next morning',
    });
    expect(lower.status).toBe(409);
    expect(lower.body).toMatchObject({
      code: ErrorCode.INVALID_TRANSITION,
      context: { status: 2, correction_path: 'refund' },
    });
    const higher = await setPrice(HNIN, saleId, itemId, {
      unit_price_amount: 12_000,
      reason: 'Charged too little',
    });
    expect(higher.status).toBe(409);
    expect(higher.body.context).toStrictEqual({ status: 2, correction_path: 'difference_sale' });
    const equal = await setPrice(HNIN, saleId, itemId, { unit_price_amount: 10_000 });
    expect(equal.status).toBe(409);
    expect(equal.body.context).toStrictEqual({ status: 2 });
    expect((await stored(itemId)).unit_price_amount).toBe(10_000n);
    expect(await priceAudits(saleId)).toHaveLength(0);
  });

  it('Scenario: FINISHED product Pomade 12,000 — 14,000 → 409 with no path; 10,000 → refund', async () => {
    const created = await api.post(
      AUNG,
      '/sales',
      { branch_id: branches.B3, items: [{ product_id: products.POMADE, quantity: 1 }] },
      randomUUID(),
    );
    const saleId = created.body.id as string;
    await api.pay(AUNG, saleId, { payment_method_id: cash, amount: 12_000 });
    await api.finish(AUNG, saleId, { expected_total_amount: 12_000 });
    const itemId = created.body.items[0].id as string;
    const higher = await setPrice(HNIN, saleId, itemId, {
      unit_price_amount: 14_000,
      reason: 'Old price used',
    });
    expect(higher.status).toBe(409);
    expect(higher.body.context).toStrictEqual({ status: 2 });
    const lower = await setPrice(HNIN, saleId, itemId, {
      unit_price_amount: 10_000,
      reason: 'Damaged box',
    });
    expect(lower.body.context).toStrictEqual({ status: 2, correction_path: 'refund' });
  });

  it('Scenario: A cancelled sale — 409 with status 0 and no correction_path', async () => {
    const visit = await api.start(AUNG, [services.HAIRCUT]);
    const incomplete = await api.post(AUNG, `/visits/${visit.id}/incomplete`, {
      reason: 'Customer left',
    });
    expect(incomplete.status).toBe(200);
    const res = await setPrice(HNIN, visit.sale.id, first(visit).id, {
      unit_price_amount: 8_000,
      reason: 'x',
    });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      code: ErrorCode.INVALID_TRANSITION,
      context: { status: 0 },
    });
    expect(res.body.context.correction_path).toBeUndefined();
  });

  it('Scenario: A removed line — 200, the line keeps 3,000, no audit row', async () => {
    const visit = await api.start(AUNG, [services.HAIRCUT, services.SHAVE]);
    const shave = (visit.sale.items as unknown as Line[]).find(
      (line) => line.service_id === services.SHAVE,
    );
    await api.post(AUNG, `/sales/${visit.sale.id}/items/${shave?.id}/remove`, {
      reason: 'Added by mistake',
    });
    const res = await setPrice(HNIN, visit.sale.id, shave?.id ?? '', {
      unit_price_amount: 2_000,
      reason: 'Short beard',
    });
    expect(res.status).toBe(200);
    expect(linesOf(res.body).find((line) => line.id === shave?.id)).toMatchObject({
      unit_price_amount: 3_000,
    });
    expect(res.body.total_amount).toBe(10_000);
    expect(await priceAudits(visit.sale.id)).toHaveLength(0);
  });

  it('Scenario: A line of another sale — 404 not_found; an unknown item likewise', async () => {
    const one = await api.start(AUNG, [services.HAIRCUT]);
    const other = await api.start(MIN, [services.HAIRCUT]);
    const res = await setPrice(HNIN, one.sale.id, first(other).id, {
      unit_price_amount: 8_000,
      reason: 'x',
    });
    expect(res.status).toBe(404);
    expect(res.body.code).toBe(ErrorCode.NOT_FOUND);
    expect(
      (await setPrice(HNIN, one.sale.id, randomUUID(), { unit_price_amount: 1, reason: 'x' }))
        .status,
    ).toBe(404);
    expect(
      (await setPrice(HNIN, randomUUID(), randomUUID(), { unit_price_amount: 1, reason: 'x' }))
        .status,
    ).toBe(404);
  });

  it('Scenario: A difference sale — 422 difference_line_type, the line keeps 3,000', async () => {
    const built = await openDifferenceSale(s.prisma);
    const res = await setPrice(HNIN, built.saleId, built.items[0] ?? '', {
      unit_price_amount: 2_000,
      reason: 'Wrong amount',
    });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe(ErrorCode.DIFFERENCE_LINE_TYPE);
    expect((await stored(built.items[0] ?? '')).unit_price_amount).toBe(3_000n);
  });

  it('a FINISHED difference sale answers 409 first (the state before the line type)', async () => {
    const built = await adjustableSale(s.prisma, {
      visit: false,
      lines: SA_LINES.slice(1, 2),
      payments: [],
    });
    const res = await setPrice(HNIN, built.saleId, built.items[0] ?? '', {
      unit_price_amount: 2_000,
      reason: 'x',
    });
    expect(res.status).toBe(409);
    expect(res.body.context).toStrictEqual({ status: 2, correction_path: 'refund' });
  });
});

describe('the transport fee line takes a price override like any line (D-SVC-06 · P4-RULE-05)', () => {
  it('Scenario: The shop pays half the transport — 6,000 → 3,000, total 11,000 (8,000 + 3,000)', async () => {
    const built = await homeVisitSale(s.prisma);
    const fee = built.items[1] ?? '';
    const res = await setPrice(HNIN, built.saleId, fee, {
      unit_price_amount: 3_000,
      reason: 'Customer lives nearby',
    });
    expect(res.status).toBe(200);
    expect(linesOf(res.body).find((line) => line.id === fee)).toMatchObject({
      line_type: SaleItemLineType.TRANSPORT_FEE,
      list_price_amount: 6_000,
      unit_price_amount: 3_000,
      price_overridden: true,
    });
    expect(res.body.total_amount).toBe(11_000);
  });

  it('Scenario: A longer trip — 6,000 → 8,000, total 16,000 (8,000 + 8,000); the reset gives 14,000', async () => {
    const built = await homeVisitSale(s.prisma);
    const fee = built.items[1] ?? '';
    const res = await setPrice(HNIN, built.saleId, fee, {
      unit_price_amount: 8_000,
      reason: 'Far township',
    });
    expect(res.status).toBe(200);
    expect(res.body.total_amount).toBe(16_000);
    const reset = await setPrice(HNIN, built.saleId, fee, { unit_price_amount: 6_000 });
    expect(reset.body.total_amount).toBe(14_000);
  });

  it('FINISHED transport fee: lower → refund, higher → difference_sale (owner PO-B = A)', async () => {
    const built = await adjustableSale(s.prisma, {
      lines: [
        ...SA_LINES.slice(0, 1),
        { type: SaleItemLineType.TRANSPORT_FEE, price: 6_000n, performer: null },
      ],
      payments: [],
    });
    const fee = built.items[1] ?? '';
    const lower = await setPrice(HNIN, built.saleId, fee, {
      unit_price_amount: 3_000,
      reason: 'x',
    });
    expect(lower.body.context).toStrictEqual({ status: 2, correction_path: 'refund' });
    const higher = await setPrice(HNIN, built.saleId, fee, {
      unit_price_amount: 9_000,
      reason: 'x',
    });
    expect(higher.body.context).toStrictEqual({ status: 2, correction_path: 'difference_sale' });
  });
});

describe('a price change writes one audit row (P4-RULE-21 · API-AUD-01)', () => {
  it('Scenarios: The override is audited, then the reset without a reason; one trigger row of sale_items per write', async () => {
    const visit = await api.start(AUNG, [services.HAIRCUT]);
    const id = first(visit).id;
    const before = await triggerRows(id);
    await setPrice(HNIN, visit.sale.id, id, { unit_price_amount: 8_000, reason: COMPLAINT });
    const [override] = await priceAudits(visit.sale.id);
    expect(override).toMatchObject({
      source: AuditSource.APP,
      actor_user_id: users.E002,
      branch_id: branches.B3,
      entity_type: 'sales',
      before_data: { item_id: id, unit_price_amount: 10_000 },
      after_data: { item_id: id, unit_price_amount: 8_000 },
      reason: COMPLAINT,
    });
    expect(await triggerRows(id)).toBe(before + 1);
    tick();
    await setPrice(HNIN, visit.sale.id, id, { unit_price_amount: 10_000 });
    expect(await priceAudits(visit.sale.id)).toHaveLength(2);
    expect(await triggerRows(id)).toBe(before + 2);
  });

  it('a refusal writes no audit row and no line row', async () => {
    const visit = await api.start(AUNG, [services.HAIRCUT]);
    const id = first(visit).id;
    const before = await triggerRows(id);
    await setPrice(HNIN, visit.sale.id, id, { unit_price_amount: 8_000 });
    await setPrice(AUNG, visit.sale.id, id, { unit_price_amount: 8_000, reason: 'x' });
    await setPrice(HNIN, visit.sale.id, id, { unit_price_amount: -5, reason: 'x' });
    expect(await priceAudits(visit.sale.id)).toHaveLength(0);
    expect(await triggerRows(id)).toBe(before);
  });

  it('Scenario: Two managers on one line — both 200 in turn, two audit rows in a chain, the last price kept, no deadlock', async () => {
    const visit = await api.start(AUNG, [services.HAIRCUT]);
    const id = first(visit).id;
    const [a, b] = await Promise.all([
      setPrice(HNIN, visit.sale.id, id, { unit_price_amount: 8_000, reason: 'First manager' }),
      setPrice(ZIN, visit.sale.id, id, { unit_price_amount: 7_000, reason: 'Second manager' }),
    ]);
    expect([a.status, b.status]).toStrictEqual([200, 200]);
    const audits = await priceAudits(visit.sale.id);
    expect(audits).toHaveLength(2);
    const afters = audits.map(
      (row) => (row.after_data as { unit_price_amount: number }).unit_price_amount,
    );
    const befores = audits.map(
      (row) => (row.before_data as { unit_price_amount: number }).unit_price_amount,
    );
    // The sale row lock orders the two writes: one starts at 10,000, the other at the first one's result.
    expect(befores).toContain(10_000);
    const chained = befores.find((price) => price !== 10_000);
    expect(afters).toContain(chained);
    const last = afters.find((price) => price !== chained);
    expect((await stored(id)).unit_price_amount).toBe(BigInt(last ?? -1));
    expect((await saleOf(ZIN, visit.sale.id)).total_amount).toBe(last);
  });
});

describe('sale.updated change lines is collected after the commit (task 3.3 · API-RT-02)', () => {
  it('one event with ids and the change only, none for the same price or a refusal', async () => {
    const visit = await api.start(AUNG, [services.HAIRCUT]);
    const id = first(visit).id;
    updated.length = 0;
    await setPrice(HNIN, visit.sale.id, id, { unit_price_amount: 8_000, reason: COMPLAINT });
    await setPrice(HNIN, visit.sale.id, id, { unit_price_amount: 8_000, reason: 'Again' });
    await setPrice(HNIN, visit.sale.id, id, { unit_price_amount: 7_000 });
    expect(updated).toHaveLength(1);
    expect(updated[0]?.payload).toStrictEqual({
      sale_id: visit.sale.id,
      visit_id: visit.id,
      change: 'lines',
      branch_id: branches.B3,
      actor_user_id: users.E002,
    });
    expect(JSON.stringify(updated[0])).not.toContain('8000');
  });
});
