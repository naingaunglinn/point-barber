import { ErrorCode, SaleStatus } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { scenarioOpeningStock } from './builders/stock.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';
import { type WalkinHttp, walkinHttp } from './helpers/walkin-http.js';

// add-product-lines tasks 3.1 – 3.4 — sales-checkout spec "A product line is priced from the product and
// snapshotted", "A product line shows the stock at the branch and never blocks" and "The quantity of a
// product line is changed on the open sale" (P4.SAL.04 / 05 · P4-RULE-04 / 05 / 06 / 12 · P6-RULE-03 · owner PL5 /
// PL7 / PL11 = A / PL12 = A). Monday 05/Oct/2026 at B3: Ko Aung's Haircut 10,000; Pomade 12,000 with 5 on the
// shelf, Shampoo shop use. Money is integer MMK, so every sum is checked exactly.
const { branches, products, services } = FIXTURE_IDS;
const AUNG = 'E004' as const;
const MIN = 'E005' as const;
const NOW = new Date('2026-10-05T10:10:00+06:30');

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

const addProduct = (saleId: string, body: object) =>
  api.post(AUNG, `/sales/${saleId}/items`, { line_type: 2, ...body });
const pomade = (quantity?: number) => ({
  product_id: products.POMADE,
  ...(quantity === undefined ? {} : { quantity }),
});
const quantityOnHand = async (): Promise<number> =>
  (
    await s.prisma.branch_stock_levels.findFirstOrThrow({
      where: { branch_id: branches.B3, product_id: products.POMADE },
    })
  ).quantity_on_hand;
const lines = async (saleId: string) =>
  s.prisma.sale_items.findMany({ where: { sale_id: saleId }, orderBy: { sort_order: 'asc' } });
const updateAudits = (saleId: string) =>
  s.prisma.audit_events.count({ where: { action: 'sale.item_update', entity_id: saleId } });

describe('a product line is priced from the product and snapshotted (P4.SAL.04)', () => {
  it('Scenario: Two Pomade with the haircut — 34,000 = 10,000 + 2 × 12,000, stock unchanged at 5', async () => {
    const visit = await api.start(AUNG, [services.HAIRCUT]);
    const res = await addProduct(visit.sale.id, pomade(2));
    expect(res.status).toBe(200);
    const line = res.body.items.find((item: { line_type: number }) => item.line_type === 2);
    expect(line).toMatchObject({
      line_type: 2,
      product_id: products.POMADE,
      list_price_amount: 12_000,
      unit_price_amount: 12_000,
      quantity: 2,
      line_total_amount: 24_000,
      description_en: 'Pomade',
      description_mm: 'ပိုမိတ်',
      performed_by: null,
    });
    expect(res.body).toMatchObject({ subtotal_amount: 34_000, total_amount: 34_000 });
    expect(await quantityOnHand()).toBe(5);
  });

  it('Scenario: Quantity defaults to one — 22,000 (10,000 + 12,000)', async () => {
    const visit = await api.start(AUNG, [services.HAIRCUT]);
    const res = await addProduct(visit.sale.id, pomade());
    expect(res.status).toBe(200);
    expect(res.body.items.at(-1)).toMatchObject({ quantity: 1 });
    expect(res.body).toMatchObject({ subtotal_amount: 22_000, total_amount: 22_000 });
  });

  it('Scenario: A shop-use product is not sold — 422, the sale still totals 10,000', async () => {
    const visit = await api.start(AUNG, [services.HAIRCUT]);
    const res = await addProduct(visit.sale.id, { product_id: products.SHAMPOO });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe(ErrorCode.PRODUCT_NOT_SELLABLE);
    expect((await api.get(AUNG, `/sales/${visit.sale.id}`)).body.total_amount).toBe(10_000);
    expect(await lines(visit.sale.id)).toHaveLength(1);
  });

  it('an unknown product answers the same 422', async () => {
    const visit = await api.start(AUNG, [services.HAIRCUT]);
    const res = await addProduct(visit.sale.id, {
      product_id: '018f0000-0000-7000-8000-00000000dead',
    });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe(ErrorCode.PRODUCT_NOT_SELLABLE);
  });

  it('Scenario: Quantity zero — 400 on quantity, no line added; a missing product_id is 400 too', async () => {
    const visit = await api.start(AUNG, [services.HAIRCUT]);
    const zero = await addProduct(visit.sale.id, pomade(0));
    expect(zero.status).toBe(400);
    expect(zero.body.code).toBe(ErrorCode.VALIDATION);
    expect(zero.body.errors[0].field).toBe('quantity');
    const missing = await addProduct(visit.sale.id, {});
    expect(missing.status).toBe(400);
    expect(missing.body.errors[0].field).toBe('product_id');
    expect(await lines(visit.sale.id)).toHaveLength(1);
  });

  it('Scenario: A line of more than 100,000 — 400 too_big with the maximum, no line added', async () => {
    const visit = await api.start(AUNG, [services.HAIRCUT]);
    const res = await addProduct(visit.sale.id, pomade(100_001));
    expect(res.status).toBe(400);
    expect(res.body.errors[0]).toMatchObject({
      field: 'quantity',
      code: 'too_big',
      params: { maximum: 100_000 },
    });
    expect(await lines(visit.sale.id)).toHaveLength(1);
  });

  it('Scenario: A price sent by the client has no effect — stored at 12,000', async () => {
    const visit = await api.start(AUNG, [services.HAIRCUT]);
    const res = await addProduct(visit.sale.id, { ...pomade(), unit_price_amount: 1 });
    expect(res.status).toBe(200);
    expect(res.body.items.at(-1)).toMatchObject({
      unit_price_amount: 12_000,
      list_price_amount: 12_000,
    });
  });

  it('Scenario: The snapshot survives a price change — 12,000 then 13,000, subtotal 35,000', async () => {
    const visit = await api.start(AUNG, [services.HAIRCUT]);
    expect((await addProduct(visit.sale.id, pomade())).status).toBe(200);
    await s.prisma.products.update({
      where: { id: products.POMADE },
      data: { sell_price_amount: 13_000n },
    });
    try {
      const res = await addProduct(visit.sale.id, pomade());
      expect(res.status).toBe(200);
      const products2 = res.body.items.filter(
        (item: { line_type: number }) => item.line_type === 2,
      );
      expect(
        products2.map((item: { unit_price_amount: number }) => item.unit_price_amount),
      ).toStrictEqual([12_000, 13_000]);
      expect(res.body).toMatchObject({ subtotal_amount: 35_000, total_amount: 35_000 });
    } finally {
      await s.prisma.products.update({
        where: { id: products.POMADE },
        data: { sell_price_amount: 12_000n },
      });
    }
  });

  it('Scenario: An inactive product — 422 product_not_sellable', async () => {
    const visit = await api.start(AUNG, [services.HAIRCUT]);
    await s.prisma.products.update({ where: { id: products.POMADE }, data: { status: 0 } });
    try {
      const res = await addProduct(visit.sale.id, pomade());
      expect(res.status).toBe(422);
      expect(res.body.code).toBe(ErrorCode.PRODUCT_NOT_SELLABLE);
    } finally {
      await s.prisma.products.update({ where: { id: products.POMADE }, data: { status: 1 } });
    }
  });

  it('Scenario: A line add on a finished sale — 409 invalid_transition, status 2, no correction_path', async () => {
    const visit = await api.start(AUNG, [services.HAIRCUT]);
    await api.complete(AUNG, visit.id);
    await api.pay(AUNG, visit.sale.id, { payment_method_id: cash, amount: 10_000 });
    await api.finish(AUNG, visit.sale.id, { expected_total_amount: 10_000 });
    const res = await addProduct(visit.sale.id, pomade());
    expect(res.status).toBe(409);
    expect(res.body.code).toBe(ErrorCode.INVALID_TRANSITION);
    expect(res.body.context).toStrictEqual({ status: SaleStatus.FINISHED });
  });

  it('a line add on a cancelled sale — 409 with the status only', async () => {
    const visit = await api.start(AUNG, [services.HAIRCUT]);
    const incomplete = await api.post(AUNG, `/visits/${visit.id}/incomplete`, {
      reason: 'Customer left without paying',
    });
    expect(incomplete.status).toBe(200);
    const res = await addProduct(visit.sale.id, pomade());
    expect(res.status).toBe(409);
    expect(res.body.context).toStrictEqual({ status: SaleStatus.CANCELLED });
  });
});

describe('a product line shows the stock at the branch and never blocks (PL5 ★ · P6-RULE-03)', () => {
  const negative = (quantityOnHandNow: number) => [
    {
      code: 'negative_stock',
      params: {
        branch_id: branches.B3,
        product_id: products.POMADE,
        quantity_on_hand: quantityOnHandNow,
      },
    },
  ];

  it('Scenario: Six Pomade from a shelf of five — 72,000 and negative_stock −1, the line written', async () => {
    const visit = await api.start(AUNG, [services.HAIRCUT]);
    const res = await addProduct(visit.sale.id, pomade(6));
    expect(res.status).toBe(200);
    expect(res.body.items.at(-1)).toMatchObject({ quantity: 6, line_total_amount: 72_000 });
    expect(res.body.total_amount).toBe(82_000);
    expect(res.body.warnings).toStrictEqual(negative(-1));
  });

  it('Scenario: Enough on the shelf — two from five, no warning', async () => {
    const visit = await api.start(AUNG, [services.HAIRCUT]);
    const res = await addProduct(visit.sale.id, pomade(2));
    expect(res.body.warnings).toStrictEqual([]);
  });

  it('Scenario: Two lines together exceed the shelf — 4 then 2 more warns −1 (5 − (4 + 2))', async () => {
    const visit = await api.start(AUNG, [services.HAIRCUT]);
    expect((await addProduct(visit.sale.id, pomade(4))).body.warnings).toStrictEqual([]);
    const res = await addProduct(visit.sale.id, pomade(2));
    expect(res.status).toBe(200);
    expect(res.body.warnings).toStrictEqual(negative(-1));
  });

  it('a branch without a level row counts as 0 — one Pomade at a branch with none warns −1', async () => {
    const visit = await api.start(AUNG, [services.HAIRCUT]);
    await s.prisma.branch_stock_levels.updateMany({
      where: { branch_id: branches.B3, product_id: products.POMADE },
      data: { quantity_on_hand: 0 },
    });
    try {
      const res = await addProduct(visit.sale.id, pomade());
      expect(res.body.warnings).toStrictEqual(negative(-1));
    } finally {
      await s.prisma.branch_stock_levels.updateMany({
        where: { branch_id: branches.B3, product_id: products.POMADE },
        data: { quantity_on_hand: 5 },
      });
    }
  });
});

describe('the quantity of a product line is changed on the open sale (P4.SAL.05)', () => {
  /** Ko Aung's sale with Haircut 10,000 and one Pomade line of `quantity`; returns the sale and the line. */
  async function saleWithPomade(quantity = 1) {
    const visit = await api.start(AUNG, [services.HAIRCUT]);
    const added = await addProduct(visit.sale.id, pomade(quantity));
    expect(added.status).toBe(200);
    const line = added.body.items.find((item: { line_type: number }) => item.line_type === 2);
    return { saleId: visit.sale.id as string, itemId: line.id as string, visitId: visit.id };
  }
  const setQuantity = (saleId: string, itemId: string, body: object, who: 'E004' | 'E005' = AUNG) =>
    api.patch(who, `/sales/${saleId}/items/${itemId}`, body);

  it('Scenario: One Pomade becomes three — 46,000 (10,000 + 3 × 12,000), the unit price kept', async () => {
    const { saleId, itemId } = await saleWithPomade();
    const res = await setQuantity(saleId, itemId, { quantity: 3 });
    expect(res.status).toBe(200);
    expect(res.body.items.at(-1)).toMatchObject({
      quantity: 3,
      unit_price_amount: 12_000,
      list_price_amount: 12_000,
      line_total_amount: 36_000,
    });
    expect(res.body).toMatchObject({ subtotal_amount: 46_000, total_amount: 46_000 });
    expect(res.body.warnings).toStrictEqual([]);
    expect(await updateAudits(saleId)).toBe(1);
  });

  it('Scenario: More than 100,000 in one line — 400 too_big; 100,000 itself is accepted', async () => {
    const { saleId, itemId } = await saleWithPomade();
    const over = await setQuantity(saleId, itemId, { quantity: 100_001 });
    expect(over.status).toBe(400);
    expect(over.body.errors[0]).toMatchObject({
      field: 'quantity',
      code: 'too_big',
      params: { maximum: 100_000 },
    });
    expect((await lines(saleId)).at(-1)?.quantity).toBe(1);
    const exact = await setQuantity(saleId, itemId, { quantity: 100_000 });
    expect(exact.status).toBe(200);
    // 10,000 + 100,000 × 12,000 = 1,200,010,000 — integer MMK, no rounding.
    expect(exact.body.total_amount).toBe(1_200_010_000);
    expect(exact.body.warnings[0]).toMatchObject({
      code: 'negative_stock',
      params: { quantity_on_hand: 5 - 100_000 },
    });
  });

  it('a body with no quantity is 400', async () => {
    const { saleId, itemId } = await saleWithPomade();
    const res = await setQuantity(saleId, itemId, {});
    expect(res.status).toBe(400);
    expect(res.body.errors[0].field).toBe('quantity');
  });

  it('Scenario: Quantity on a service line — 422 quantity_not_allowed, the total stays 22,000', async () => {
    const { saleId } = await saleWithPomade();
    const haircut = (await lines(saleId)).find((line) => line.line_type === 1);
    const res = await setQuantity(saleId, haircut?.id ?? '', { quantity: 2 });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe(ErrorCode.QUANTITY_NOT_ALLOWED);
    expect((await api.get(AUNG, `/sales/${saleId}`)).body.total_amount).toBe(22_000);
  });

  it('a removed product line — 422 quantity_not_allowed', async () => {
    const { saleId, itemId } = await saleWithPomade();
    expect(
      (await api.post(AUNG, `/sales/${saleId}/items/${itemId}/remove`, { reason: 'No' })).status,
    ).toBe(200);
    const res = await setQuantity(saleId, itemId, { quantity: 2 });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe(ErrorCode.QUANTITY_NOT_ALLOWED);
  });

  it('an unknown line is 404', async () => {
    const { saleId } = await saleWithPomade();
    const res = await setQuantity(saleId, '018f0000-0000-7000-8000-00000000dead', { quantity: 2 });
    expect(res.status).toBe(404);
  });

  it('Scenario: The same quantity — 200, nothing written, no audit row', async () => {
    const { saleId, itemId } = await saleWithPomade();
    const before = (await lines(saleId)).at(-1);
    const res = await setQuantity(saleId, itemId, { quantity: 1 });
    expect(res.status).toBe(200);
    expect(res.body.total_amount).toBe(22_000);
    expect((await lines(saleId)).at(-1)?.updated_at).toStrictEqual(before?.updated_at);
    expect(await updateAudits(saleId)).toBe(0);
  });

  it('a raise past the shelf warns with the projected level (5 − 6 = −1)', async () => {
    const { saleId, itemId } = await saleWithPomade(2);
    const res = await setQuantity(saleId, itemId, { quantity: 6 });
    expect(res.status).toBe(200);
    expect(res.body.warnings[0]).toMatchObject({
      code: 'negative_stock',
      params: { quantity_on_hand: -1 },
    });
    const lower = await setQuantity(saleId, itemId, { quantity: 3 });
    expect(lower.body.warnings).toStrictEqual([]);
  });

  describe('on a finished sale (P4-RULE-12 · owner PL12 = A)', () => {
    async function finished() {
      const { saleId, itemId, visitId } = await saleWithPomade(2);
      await api.complete(AUNG, visitId);
      const total = 34_000;
      await api.pay(AUNG, saleId, { payment_method_id: cash, amount: total });
      await api.finish(AUNG, saleId, { expected_total_amount: total });
      return { saleId, itemId };
    }

    it('Scenario: More on a finished sale — 409, status 2, no correction_path', async () => {
      const { saleId, itemId } = await finished();
      const res = await setQuantity(saleId, itemId, { quantity: 3 });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe(ErrorCode.INVALID_TRANSITION);
      expect(res.body.context).toStrictEqual({ status: SaleStatus.FINISHED });
    });

    it('Scenario: Fewer on a finished sale — 409 with correction_path refund', async () => {
      const { saleId, itemId } = await finished();
      const res = await setQuantity(saleId, itemId, { quantity: 1 });
      expect(res.status).toBe(409);
      expect(res.body.context).toStrictEqual({
        status: SaleStatus.FINISHED,
        correction_path: 'refund',
      });
    });
  });

  it('Scenario: A colleague changes the quantity — Ko Min is 403 visit.update, the line keeps 1', async () => {
    const { saleId, itemId } = await saleWithPomade();
    const res = await setQuantity(saleId, itemId, { quantity: 2 }, MIN);
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({
      code: ErrorCode.FORBIDDEN,
      context: { required: 'visit.update' },
    });
    expect((await lines(saleId)).at(-1)?.quantity).toBe(1);
  });
});
