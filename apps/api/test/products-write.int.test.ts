import { randomUUID } from 'node:crypto';

import { type Mmk, productSchema } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { openSaleWithProduct } from './builders/inventory.js';
import {
  PC,
  PRODUCT,
  addCategory,
  auditTracker,
  currentStamp,
  resetProducts,
} from './helpers/product-catalogue.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-product-catalogue tasks 4.1 and 4.3 — inventory "Create a product", "A product sold to customers has a
// price and a shop-use product has none", "The SKU is optional and unique", "A product's category is active
// and not archived", "Edit a product with optimistic concurrency", the Zawgyi refusal of D10 and the audit rows
// of D9 for P6.PRD.03 / 05 (PC6 ★ · design D4 / D8 / D9). The fixture products of module 190; Monday
// 05/Oct/2026, 10:00 AM MMT.
type Caller = { readonly cookie: string };
let t: SeededApp;
let kyawZin: Caller;
let trail: ReturnType<typeof auditTracker>;

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T10:00:00+06:30') });
  kyawZin = await t.signIn('E001');
  trail = auditTracker(t.prisma, 'products');
});
beforeEach(async () => {
  await trail.mark();
  await resetProducts(t.prisma);
  t.clock?.set(new Date('2026-10-05T10:00:00+06:30'));
});
afterAll(async () => {
  await t.close();
});

const WAX = {
  category_id: PC.STYLING,
  name_mm: 'ဆံပင်ဖယောင်း',
  name_en: 'Hair wax',
  sku: 'WAX-001',
  is_sellable: true,
  sell_price_amount: 10000,
  default_low_stock_threshold: 2,
} as const;
const create = (body: unknown) =>
  t.http
    .post('/api/v1/products')
    .set('Cookie', kyawZin.cookie)
    .send(body as object);
const patch = (id: string, body: unknown) =>
  t.http
    .patch(`/api/v1/products/${id}`)
    .set('Cookie', kyawZin.cookie)
    .send(body as object);
const row = (id: string) => t.prisma.products.findUniqueOrThrow({ where: { id } });
const stamp = (id: string) => currentStamp(t.prisma, id);
const productCount = () => t.prisma.products.count();
const audits = () => trail.rows();

describe('add-product-catalogue · inventory · Create a product', () => {
  it('Scenario: Hair wax — 201 with the full Product, status 1, archived_at null, a Location', async () => {
    const res = await create(WAX);
    expect(res.status).toBe(201);
    const product = productSchema.parse(res.body);
    expect(product).toMatchObject({
      category_id: PC.STYLING,
      name_mm: WAX.name_mm,
      name_en: 'Hair wax',
      sku: 'WAX-001',
      is_sellable: true,
      sell_price_amount: 10000,
      default_low_stock_threshold: 2,
      status: 1,
      archived_at: null,
      stock: null,
      category: { id: PC.STYLING, name_en: 'Styling' },
      in_transit_quantity: 0,
      last_unit_cost_amount: null,
    });
    expect(product.branches).toHaveLength(3);
    expect(res.headers.location).toBe(`/api/v1/products/${product.id}`);
  });

  it('Scenario: name_mm 200 characters is 201; 201 characters is 400 too_big with the bound', async () => {
    expect((await create({ ...WAX, name_mm: 'မ'.repeat(200), sku: 'A-1' })).status).toBe(201);
    const long = await create({ ...WAX, name_mm: 'မ'.repeat(201) });
    expect(long.status).toBe(400);
    expect(long.body).toMatchObject({
      code: 'validation',
      errors: [{ field: 'name_mm', code: 'too_big', params: { maximum: 200 } }],
    });
  });

  it('Scenario: SKU at the limit 50 is 201; 51 is 400 too_big on sku', async () => {
    expect((await create({ ...WAX, sku: 'S'.repeat(50) })).status).toBe(201);
    const long = await create({ ...WAX, name_mm: 'ဆံပင်ဖယောင်း ၂', sku: 'S'.repeat(51) });
    expect(long.status).toBe(400);
    expect(long.body).toMatchObject({ errors: [{ field: 'sku', code: 'too_big' }] });
  });

  it('Scenario: threshold -1 is 400 on default_low_stock_threshold; 0 is 201 and kept', async () => {
    const below = await create({ ...WAX, default_low_stock_threshold: -1 });
    expect(below.status).toBe(400);
    expect(below.body).toMatchObject({ errors: [{ field: 'default_low_stock_threshold' }] });
    const zero = await create({ ...WAX, default_low_stock_threshold: 0 });
    expect(zero.status).toBe(201);
    expect(zero.body).toMatchObject({ default_low_stock_threshold: 0 });
  });

  it('Scenario: a sold product without a price is 400 on sell_price_amount and nothing is created', async () => {
    const { sell_price_amount: _price, ...noPrice } = WAX;
    const res = await create(noPrice);
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({
      code: 'validation',
      errors: [{ field: 'sell_price_amount' }],
    });
    expect(await productCount()).toBe(3);
  });

  it('Scenario: a shop-use product with a price is 400 on sell_price_amount', async () => {
    const res = await create({
      category_id: PC.HAIR_CARE,
      name_mm: 'ဆံပင်တိုနစ်',
      is_sellable: false,
      sell_price_amount: 8000,
    });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ errors: [{ field: 'sell_price_amount' }] });
    expect(await productCount()).toBe(3);
  });

  it('Scenario: price 0 is a price — 201 with 0; 9,999.5 is 400 on sell_price_amount', async () => {
    const zero = await create({ ...WAX, sell_price_amount: 0 });
    expect(zero.status).toBe(201);
    expect(zero.body).toMatchObject({ sell_price_amount: 0, is_sellable: true });
    const decimal = await create({ ...WAX, name_mm: 'ဆံပင်ဖယောင်း ၂', sell_price_amount: 9999.5 });
    expect(decimal.status).toBe(400);
    expect(decimal.body).toMatchObject({ errors: [{ field: 'sell_price_amount' }] });
  });

  it('Scenario: duplicate SKU PMD-001 is 409 already_exists; a duplicate name too; nothing is created', async () => {
    const sku = await create({ ...WAX, sku: 'PMD-001' });
    expect(sku.status).toBe(409);
    expect(sku.body).toMatchObject({ code: 'already_exists' });
    const name = await create({ ...WAX, name_mm: 'ပိုမိတ်' });
    expect(name.status).toBe(409);
    expect(name.body).toMatchObject({ code: 'already_exists' });
    expect(await productCount()).toBe(3);
  });

  it('Scenario: two products without a SKU — "" is stored as null and both are 201', async () => {
    const first = await create({
      category_id: PC.HAIR_CARE,
      name_mm: 'ဆံပင်ပေါင်းဆီ',
      is_sellable: false,
      sku: '',
    });
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({ sku: null });
    const second = await create({
      category_id: PC.HAIR_CARE,
      name_mm: 'ဆံပင်ဆီ',
      is_sellable: false,
    });
    expect(second.status).toBe(201);
    expect(second.body).toMatchObject({ sku: null });
  });

  it('Scenario: two saves of the same new name at once — one 201 and one 409', async () => {
    const results = await Promise.all([create(WAX), create({ ...WAX, sku: 'WAX-002' })]);
    expect(results.map((res) => res.status).sort()).toStrictEqual([201, 409]);
    expect(await t.prisma.products.count({ where: { name_mm: WAX.name_mm } })).toBe(1);
  });

  it('Scenario: an INACTIVE, archived or unknown category is 422 category_inactive; nothing is created', async () => {
    await t.prisma.product_categories.update({ where: { id: PC.HAIR_CARE }, data: { status: 0 } });
    const archived = await addCategory(t.prisma, { archived_at: new Date('2026-10-01T00:00:00Z') });
    for (const category_id of [PC.HAIR_CARE, archived, randomUUID()]) {
      const res = await create({ category_id, name_mm: 'ဆံပင်တိုနစ်', is_sellable: false });
      expect(res.status).toBe(422);
      expect(res.body).toMatchObject({ code: 'category_inactive' });
    }
    expect(await productCount()).toBe(3);
  });

  it('Scenario: Zawgyi text is refused — 400 zawgyi_text on name_mm, nothing stored; Unicode is stored as sent', async () => {
    const zawgyi = await create({ ...WAX, name_mm: 'ေက်ာ္ထင္' });
    expect(zawgyi.status).toBe(400);
    expect(zawgyi.body).toMatchObject({
      code: 'zawgyi_text',
      errors: [{ field: 'name_mm', code: 'zawgyi_text' }],
    });
    expect(await productCount()).toBe(3);
    const unicode = await create({ ...WAX, name_mm: 'ကျော်ထင်' });
    expect(unicode.status).toBe(201);
    expect(unicode.body).toMatchObject({ name_mm: 'ကျော်ထင်' });
  });

  it('writes one audit row product.create with branch NULL and the row as after; none for a refusal', async () => {
    await create({ ...WAX, sku: 'PMD-001' });
    expect(await audits()).toStrictEqual([]);
    const res = await create(WAX);
    expect(await audits()).toMatchObject([
      {
        action: 'product.create',
        branch_id: null,
        before_data: null,
        after_data: { name_mm: WAX.name_mm, sku: 'WAX-001', sell_price_amount: 10000, status: 1 },
      },
    ]);
    const [audit] = await t.prisma.audit_events.findMany({
      where: { entity_type: 'products', entity_id: res.body.id },
    });
    expect(audit?.action).toBe('product.create');
  });
});

describe('add-product-catalogue · inventory · Edit a product', () => {
  it('Scenario: switching Pomade to shop use clears its price — 200, is_sellable false, price null', async () => {
    const res = await patch(PRODUCT.POMADE, {
      is_sellable: false,
      expected_updated_at: await stamp(PRODUCT.POMADE),
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ is_sellable: false, sell_price_amount: null });
    expect((await row(PRODUCT.POMADE)).sell_price_amount).toBeNull();
    expect(await audits()).toMatchObject([
      {
        action: 'product.update',
        before_data: { is_sellable: true, sell_price_amount: 12000 },
        after_data: { is_sellable: false, sell_price_amount: null },
      },
    ]);
  });

  it('Scenario: selling a shop-use product needs a price — 400 on sell_price_amount, Shampoo stays shop use', async () => {
    const res = await patch(PRODUCT.SHAMPOO, {
      is_sellable: true,
      expected_updated_at: await stamp(PRODUCT.SHAMPOO),
    });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ errors: [{ field: 'sell_price_amount' }] });
    expect((await row(PRODUCT.SHAMPOO)).is_sellable).toBe(false);
    const priced = await patch(PRODUCT.SHAMPOO, {
      is_sellable: true,
      sell_price_amount: 5000,
      expected_updated_at: await stamp(PRODUCT.SHAMPOO),
    });
    expect(priced.status).toBe(200);
    expect(priced.body).toMatchObject({ is_sellable: true, sell_price_amount: 5000 });
  });

  it('Scenario: a price on a shop-use product that stays shop use is 400', async () => {
    const res = await patch(PRODUCT.SHAMPOO, {
      sell_price_amount: 5000,
      expected_updated_at: await stamp(PRODUCT.SHAMPOO),
    });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ errors: [{ field: 'sell_price_amount' }] });
  });

  it('Scenario: a new price for Pomade is 200 and an OPEN sale line keeps list_price_amount 12,000; one audit row', async () => {
    const { itemId } = await openSaleWithProduct(t.prisma, {
      branch: FIXTURE_IDS.branches.B3,
      product: PRODUCT.POMADE,
      listPrice: 12000n as Mmk,
    });
    const res = await patch(PRODUCT.POMADE, {
      sell_price_amount: 13000,
      expected_updated_at: await stamp(PRODUCT.POMADE),
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ sell_price_amount: 13000 });
    const line = await t.prisma.sale_items.findUniqueOrThrow({ where: { id: itemId } });
    expect(line.list_price_amount).toBe(12000n);
    expect(await audits()).toMatchObject([
      {
        action: 'product.update',
        branch_id: null,
        before_data: { sell_price_amount: 12000 },
        after_data: { sell_price_amount: 13000 },
      },
    ]);
  });

  it('Scenario: switch a product off — status 0 and the management list shows it', async () => {
    const res = await patch(PRODUCT.SHAMPOO, {
      status: 0,
      expected_updated_at: await stamp(PRODUCT.SHAMPOO),
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 0 });
    const list = await t.http.get('/api/v1/products?status=0').set('Cookie', kyawZin.cookie);
    expect(list.body.items.map((p: { name_en: string }) => p.name_en)).toStrictEqual(['Shampoo']);
  });

  it('Scenario: a move to an archived category is 422 category_inactive and Pomade stays; to an active one is 200', async () => {
    const archived = await addCategory(t.prisma, { archived_at: new Date('2026-10-01T00:00:00Z') });
    const refused = await patch(PRODUCT.POMADE, {
      category_id: archived,
      expected_updated_at: await stamp(PRODUCT.POMADE),
    });
    expect(refused.status).toBe(422);
    expect(refused.body).toMatchObject({ code: 'category_inactive' });
    expect((await row(PRODUCT.POMADE)).category_id).toBe(PC.STYLING);
    const moved = await patch(PRODUCT.POMADE, {
      category_id: PC.HAIR_CARE,
      expected_updated_at: await stamp(PRODUCT.POMADE),
    });
    expect(moved.status).toBe(200);
    expect(moved.body).toMatchObject({ category_id: PC.HAIR_CARE });
  });

  it('Scenario: editing a product of an INACTIVE category without a category change is 200', async () => {
    await t.prisma.product_categories.update({ where: { id: PC.HAIR_CARE }, data: { status: 0 } });
    const res = await patch(PRODUCT.SHAMPOO, {
      default_low_stock_threshold: 4,
      expected_updated_at: await stamp(PRODUCT.SHAMPOO),
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ default_low_stock_threshold: 4 });
  });

  it('Scenario: stale — 409 conflict and the name stays; a missing expected_updated_at is 400', async () => {
    const stale = await stamp(PRODUCT.POMADE);
    t.clock?.set(new Date('2026-10-05T10:05:00+06:30'));
    expect(
      (await patch(PRODUCT.POMADE, { name_en: 'First', expected_updated_at: stale })).status,
    ).toBe(200);
    const res = await patch(PRODUCT.POMADE, { name_en: 'Hair pomade', expected_updated_at: stale });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: 'conflict' });
    expect((await row(PRODUCT.POMADE)).name_en).toBe('First');
    const missing = await patch(PRODUCT.POMADE, { name_en: 'x' });
    expect(missing.status).toBe(400);
    expect(missing.body).toMatchObject({ errors: [{ field: 'expected_updated_at' }] });
  });

  it('Scenario: nothing changed — 200, the same updated_at, no audit row', async () => {
    const before = await row(PRODUCT.POMADE);
    t.clock?.set(new Date('2026-10-05T10:05:00+06:30'));
    const res = await patch(PRODUCT.POMADE, {
      name_en: 'Pomade',
      sku: 'PMD-001',
      sell_price_amount: 12000,
      is_sellable: true,
      status: 1,
      expected_updated_at: before.updated_at.toISOString(),
    });
    expect(res.status).toBe(200);
    expect((await row(PRODUCT.POMADE)).updated_at).toStrictEqual(before.updated_at);
    expect(await audits()).toStrictEqual([]);
  });

  it('a duplicate name or SKU on edit is 409 already_exists; the product keeping its own is not a duplicate', async () => {
    const name = await patch(PRODUCT.SHAMPOO, {
      name_mm: 'ပိုမိတ်',
      expected_updated_at: await stamp(PRODUCT.SHAMPOO),
    });
    expect(name.status).toBe(409);
    expect(name.body).toMatchObject({ code: 'already_exists' });
    const sku = await patch(PRODUCT.SHAMPOO, {
      sku: 'PMD-001',
      expected_updated_at: await stamp(PRODUCT.SHAMPOO),
    });
    expect(sku.status).toBe(409);
    const own = await patch(PRODUCT.POMADE, {
      sku: 'PMD-001',
      name_en: 'Hair pomade',
      expected_updated_at: await stamp(PRODUCT.POMADE),
    });
    expect(own.status).toBe(200);
    const cleared = await patch(PRODUCT.POMADE, {
      sku: null,
      expected_updated_at: await stamp(PRODUCT.POMADE),
    });
    expect(cleared.body).toMatchObject({ sku: null });
  });

  it('an unknown id, a non-uuid and an archived product answer 404; Zawgyi on a rename is 400', async () => {
    const at = await stamp(PRODUCT.POMADE);
    for (const id of [randomUUID(), 'nope']) {
      expect((await patch(id, { name_en: 'x', expected_updated_at: at })).status).toBe(404);
    }
    await t.prisma.products.update({
      where: { id: PRODUCT.SHAMPOO },
      data: { archived_at: new Date('2026-10-01T00:00:00Z') },
    });
    const archived = await patch(PRODUCT.SHAMPOO, {
      name_en: 'Hair shampoo',
      expected_updated_at: at,
    });
    expect(archived.status).toBe(404);
    const zawgyi = await patch(PRODUCT.POMADE, { name_mm: 'ေက်ာ္ထင္', expected_updated_at: at });
    expect(zawgyi.status).toBe(400);
    expect(zawgyi.body).toMatchObject({ code: 'zawgyi_text', errors: [{ field: 'name_mm' }] });
    expect(await audits()).toStrictEqual([]);
  });
});
