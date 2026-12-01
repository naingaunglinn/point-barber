import { randomUUID } from 'node:crypto';

import { type Mmk, productSchema } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import {
  countInProgress,
  draftPurchase,
  draftTransfer,
  openSaleWithProduct,
  sentTransfer,
  stockLevel,
} from './builders/inventory.js';
import { PC, PRODUCT, auditTracker, resetProducts } from './helpers/product-catalogue.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-product-catalogue tasks 4.7 (the detail), 4.9 (SalesStockPort.openProductSales), 4.10 and 4.12 — inventory
// "Read one product with its stock per branch", "A product is not archived while stock remains or is in
// transit", "… while an open document has it", "Archive a product" and the restore rules of PC6 ★
// (P6.PRD.04 · 06 · 07 · design D5 / D6). Builder rows for the stock tables; Monday 05/Oct/2026, 10:00 AM.
const { B1, B2, B3 } = FIXTURE_IDS.branches;
type Caller = { readonly cookie: string };
let t: SeededApp;
let kyawZin: Caller;
let hnin: Caller;
let aung: Caller;
let trail: ReturnType<typeof auditTracker>;

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T10:00:00+06:30') });
  [kyawZin, hnin, aung] = await Promise.all([t.signIn('E001'), t.signIn('E002'), t.signIn('E004')]);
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

const get = (id: string, caller: Caller = kyawZin) =>
  t.http.get(`/api/v1/products/${id}`).set('Cookie', caller.cookie);
const archive = (id: string) =>
  t.http.post(`/api/v1/products/${id}/archive`).set('Cookie', kyawZin.cookie);
const restore = (id: string) =>
  t.http.post(`/api/v1/products/${id}/restore`).set('Cookie', kyawZin.cookie);
const row = (id: string) => t.prisma.products.findUniqueOrThrow({ where: { id } });
const audits = (action?: string) => trail.rows(action);

describe('add-product-catalogue · inventory · Read one product with its stock per branch', () => {
  async function pomadeRows() {
    await stockLevel(t.prisma, { branch: B1, product: PRODUCT.POMADE, quantity: -1 });
    await stockLevel(t.prisma, { branch: B3, product: PRODUCT.POMADE, quantity: 3 });
    await sentTransfer(t.prisma, {
      from: B1,
      to: B3,
      items: [{ product: PRODUCT.POMADE, quantity: 2 }],
    });
  }

  it('Scenario: the Admin sees every branch — B1 negative, B2 without a row low, B3 low; in transit 2; cost null', async () => {
    await pomadeRows();
    const res = await get(PRODUCT.POMADE);
    expect(res.status).toBe(200);
    const product = productSchema.parse(res.body);
    expect(product.branches.map((b) => [b.branch_id, b.quantity_on_hand, b.state])).toStrictEqual([
      [B1, -1, 'negative'],
      [B2, 0, 'low'],
      [B3, 3, 'low'],
    ]);
    expect(product.branches[0]).toMatchObject({ outgoing_in_transit_quantity: 2 });
    expect(product.branches[2]).toMatchObject({ incoming_quantity: 2 });
    expect(product).toMatchObject({
      in_transit_quantity: 2,
      last_unit_cost_amount: null,
      category: { id: PC.STYLING, name_en: 'Styling' },
      stock: null,
    });
    expect(product.created_at).toEqual(expect.any(String));
  });

  it('Scenario: the Manager sees her branch — B3 only, and in transit 2 (the transfer arrives at B3)', async () => {
    await pomadeRows();
    const res = await get(PRODUCT.POMADE, hnin);
    expect(res.status).toBe(200);
    expect(res.body.branches.map((b: { branch_id: string }) => b.branch_id)).toStrictEqual([B3]);
    expect(res.body.in_transit_quantity).toBe(2);
  });

  it("a transfer that touches none of the Manager's branches is not in her transit", async () => {
    await sentTransfer(t.prisma, {
      from: B1,
      to: B2,
      items: [{ product: PRODUCT.POMADE, quantity: 5 }],
    });
    expect((await get(PRODUCT.POMADE, hnin)).body.in_transit_quantity).toBe(0);
    expect((await get(PRODUCT.POMADE)).body.in_transit_quantity).toBe(5);
  });

  it('Scenario: unknown product — 404 not_found; a non-uuid too; an archived product is returned with archived_at', async () => {
    for (const id of [randomUUID(), 'nope']) {
      const res = await get(id);
      expect(res.status).toBe(404);
      expect(res.body).toMatchObject({ code: 'not_found' });
    }
    await t.prisma.products.update({
      where: { id: PRODUCT.SHAMPOO },
      data: { archived_at: new Date('2026-10-01T00:00:00Z') },
    });
    const archived = await get(PRODUCT.SHAMPOO);
    expect(archived.status).toBe(200);
    expect(archived.body.archived_at).toEqual(expect.any(String));
  });

  it('a barber has no product page — 403 forbidden with product.view', async () => {
    const res = await get(PRODUCT.POMADE, aung);
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ code: 'forbidden', context: { required: 'product.view' } });
  });
});

describe('add-product-catalogue · inventory · A product is not archived while stock remains', () => {
  it('Scenario: three pieces left at B3 — 409 product_has_stock with [{ B3, 3 }], in transit 0; nothing changes', async () => {
    await stockLevel(t.prisma, { branch: B3, product: PRODUCT.POMADE, quantity: 3 });
    const res = await archive(PRODUCT.POMADE);
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      code: 'product_has_stock',
      context: { branches: [{ branch_id: B3, quantity: 3 }], in_transit_quantity: 0 },
    });
    expect((await row(PRODUCT.POMADE)).archived_at).toBeNull();
    expect(await audits()).toStrictEqual([]);
  });

  it('Scenario: negative stock blocks too — [{ B1, -1 }]; the branches come in branch-code order', async () => {
    await stockLevel(t.prisma, { branch: B1, product: PRODUCT.POMADE, quantity: -1 });
    const negative = await archive(PRODUCT.POMADE);
    expect(negative.status).toBe(409);
    expect(negative.body.context.branches).toStrictEqual([{ branch_id: B1, quantity: -1 }]);
    await stockLevel(t.prisma, { branch: B3, product: PRODUCT.POMADE, quantity: 3 });
    await stockLevel(t.prisma, { branch: B2, product: PRODUCT.POMADE, quantity: 0 });
    const both = await archive(PRODUCT.POMADE);
    expect(both.body.context.branches).toStrictEqual([
      { branch_id: B1, quantity: -1 },
      { branch_id: B3, quantity: 3 },
    ]);
  });

  it('Scenario: only in transit — branches [] and in_transit_quantity 2', async () => {
    await sentTransfer(t.prisma, {
      from: B1,
      to: B3,
      items: [{ product: PRODUCT.POMADE, quantity: 2 }],
    });
    const res = await archive(PRODUCT.POMADE);
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      code: 'product_has_stock',
      context: { branches: [], in_transit_quantity: 2 },
    });
  });
});

describe('add-product-catalogue · inventory · A product is not archived while an open document has it', () => {
  it('Scenario: a DRAFT purchase line (5 × 9,000) — purchases 1, the rest 0', async () => {
    await draftPurchase(t.prisma, {
      supplier: FIXTURE_IDS.suppliers.SHWE_HLA,
      lines: [
        {
          branch: B3,
          product: PRODUCT.HAIR_COLOUR_BLACK,
          quantity: 5,
          unitCost: 9000n as Mmk,
        },
      ],
    });
    const res = await archive(PRODUCT.HAIR_COLOUR_BLACK);
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      code: 'product_in_open_documents',
      context: { purchases: 1, transfers: 0, counts: 0, sales: 0 },
    });
    expect((await row(PRODUCT.HAIR_COLOUR_BLACK)).archived_at).toBeNull();
  });

  it('Scenario: an OPEN sale — sales 1; a removed line and a cancelled sale are not counted', async () => {
    const { itemId } = await openSaleWithProduct(t.prisma, {
      branch: B3,
      product: PRODUCT.POMADE,
      listPrice: 12000n as Mmk,
    });
    const other = await openSaleWithProduct(t.prisma, {
      branch: B3,
      product: PRODUCT.SHAMPOO,
      listPrice: 5000n as Mmk,
    });
    const res = await archive(PRODUCT.POMADE);
    expect(res.body).toMatchObject({
      code: 'product_in_open_documents',
      context: { purchases: 0, transfers: 0, counts: 0, sales: 1 },
    });
    await t.prisma.sale_items.update({
      where: { id: itemId },
      data: {
        removed_at: new Date('2026-10-05T09:30:00+06:30'),
        removed_by_user_id: FIXTURE_IDS.users.E001,
        removed_reason: 'Customer changed mind',
      },
    });
    expect((await archive(PRODUCT.POMADE)).status).toBe(200);
    await t.prisma.sales.update({
      where: { id: other.saleId },
      data: { status: 0, cancelled_at: new Date('2026-10-05T09:40:00+06:30') },
    });
    expect((await archive(PRODUCT.SHAMPOO)).status).toBe(200);
  });

  it('Scenario: a count in progress — counts 1; a DRAFT transfer — transfers 1', async () => {
    await countInProgress(t.prisma, { branch: B1, products: [PRODUCT.SHAMPOO] });
    const counts = await archive(PRODUCT.SHAMPOO);
    expect(counts.body).toMatchObject({
      code: 'product_in_open_documents',
      context: { purchases: 0, transfers: 0, counts: 1, sales: 0 },
    });
    await draftTransfer(t.prisma, {
      from: B1,
      to: B2,
      items: [{ product: PRODUCT.POMADE, quantity: 1 }],
    });
    const transfers = await archive(PRODUCT.POMADE);
    expect(transfers.body).toMatchObject({
      code: 'product_in_open_documents',
      context: { transfers: 1 },
    });
  });

  it('the stock check comes before the documents: stock and a draft purchase answer product_has_stock', async () => {
    await stockLevel(t.prisma, { branch: B3, product: PRODUCT.HAIR_COLOUR_BLACK, quantity: 1 });
    await draftPurchase(t.prisma, {
      lines: [
        { branch: B3, product: PRODUCT.HAIR_COLOUR_BLACK, quantity: 5, unitCost: 9000n as Mmk },
      ],
    });
    const res = await archive(PRODUCT.HAIR_COLOUR_BLACK);
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: 'product_has_stock' });
  });
});

describe('add-product-catalogue · inventory · Archive and restore a product', () => {
  it('Scenario: Shampoo with nothing left — 200 with archived_at 10:00 AM, off the default list; once more at 10:05 keeps it, one audit row', async () => {
    const res = await archive(PRODUCT.SHAMPOO);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ archived_at: '2026-10-05T10:00:00+06:30' });
    const list = await t.http.get('/api/v1/products').set('Cookie', kyawZin.cookie);
    expect(list.body.items.map((p: { name_en: string }) => p.name_en)).toStrictEqual([
      'Pomade',
      'Hair colour black',
    ]);
    t.clock?.set(new Date('2026-10-05T10:05:00+06:30'));
    const again = await archive(PRODUCT.SHAMPOO);
    expect(again.status).toBe(200);
    expect(again.body).toMatchObject({ archived_at: '2026-10-05T10:00:00+06:30' });
    expect(await audits('product.archive')).toMatchObject([
      {
        branch_id: null,
        before_data: { archived_at: null },
        after_data: { archived_at: '2026-10-05T10:00:00+06:30' },
      },
    ]);
  });

  it('an unknown id answers 404 on archive and on restore', async () => {
    expect((await archive(randomUUID())).status).toBe(404);
    expect((await restore('nope')).status).toBe(404);
  });

  it('Scenario: restore — archived_at null, the stored status kept; one audit row product.restore', async () => {
    await t.prisma.products.update({ where: { id: PRODUCT.SHAMPOO }, data: { status: 0 } });
    await archive(PRODUCT.SHAMPOO);
    const res = await restore(PRODUCT.SHAMPOO);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ archived_at: null, status: 0 });
    expect(await audits('product.restore')).toMatchObject([
      { branch_id: null, after_data: { archived_at: null } },
    ]);
  });

  it('restore of a product that is not archived — 200, no audit row', async () => {
    const res = await restore(PRODUCT.POMADE);
    expect(res.status).toBe(200);
    expect(await audits()).toStrictEqual([]);
  });

  it('Scenario: the SKU was taken meanwhile — 409 already_exists, Pomade keeps its archived_at; so is the name', async () => {
    await archive(PRODUCT.POMADE);
    const stored = (await row(PRODUCT.POMADE)).archived_at;
    await t.prisma.products.update({
      where: { id: PRODUCT.SHAMPOO },
      data: { sku: 'PMD-001' },
    });
    const sku = await restore(PRODUCT.POMADE);
    expect(sku.status).toBe(409);
    expect(sku.body).toMatchObject({ code: 'already_exists' });
    await t.prisma.products.update({
      where: { id: PRODUCT.SHAMPOO },
      data: { sku: null, name_mm: 'ပိုမိတ်' },
    });
    expect((await restore(PRODUCT.POMADE)).status).toBe(409);
    expect((await row(PRODUCT.POMADE)).archived_at).toStrictEqual(stored);
  });

  it('Scenario: restore into an archived category — 422 category_inactive and Shampoo keeps its archived_at', async () => {
    await archive(PRODUCT.SHAMPOO);
    await t.prisma.product_categories.update({
      where: { id: PC.HAIR_CARE },
      data: { archived_at: new Date('2026-10-05T09:30:00+06:30') },
    });
    const res = await restore(PRODUCT.SHAMPOO);
    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({ code: 'category_inactive' });
    expect((await row(PRODUCT.SHAMPOO)).archived_at).not.toBeNull();
    await t.prisma.product_categories.update({
      where: { id: PC.HAIR_CARE },
      data: { archived_at: null, status: 0 },
    });
    expect((await restore(PRODUCT.SHAMPOO)).status).toBe(422);
  });
});
