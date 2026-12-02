import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/common/database/prisma.service.js';
import {
  DocumentRenderer,
  InMemoryDocumentRenderer,
  InMemoryStorageService,
  StorageService,
} from '../src/modules/platform/index.js';
import { ReceiptFiles, ReceiptViews } from '../src/modules/sales/index.js';
import { checkout } from './helpers/checkout.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';
import { storeSetting } from './helpers/settings.js';
import { KO_MIN } from './helpers/walkin.js';

// add-tax-service-charge task 4.1 — ReceiptView and the document of a sale with charges (D7 · D-PAY-06 ·
// D-PLT-03 · AD-RCPT-01 #6 · P4.RCP.01 · P4-RULE-18 · sales-checkout spec "The receipt prints the service
// charge and the tax before the total"). B3, 05/Oct/2026; the first sale has no charges (B3-2026-OCT-00001),
// the second both (B3-2026-OCT-00002), the third only the tax. The rates are test values (10 / 5).
const { services } = FIXTURE_IDS;

const storage = new InMemoryStorageService();
const renderer = new InMemoryDocumentRenderer();
let s: SeededApp;
let prisma: PrismaService;
let views: ReceiptViews;
const ids = {} as Record<'plain' | 'both' | 'taxOnly', string>;

beforeAll(async () => {
  s = await seededApp(new Date('2026-10-05T10:50:00+06:30'), {
    overrides: [
      { provide: StorageService, useValue: storage },
      { provide: DocumentRenderer, useValue: renderer },
    ],
  });
  prisma = s.app.get(PrismaService);
  views = s.app.get(ReceiptViews);
  const walkin = checkout(s.app);
  const cash = (await prisma.payment_methods.findFirstOrThrow({ where: { code: 'CASH' } })).id;
  const sell = async (total: number) => {
    const sale = await walkin.start(KO_MIN, [services.HAIRCUT, services.SHAVE]);
    await walkin.pay(KO_MIN, sale.saleId, { payment_method_id: cash, amount: total });
    await walkin.complete(KO_MIN, sale.visitId);
    await walkin.finish(KO_MIN, sale.saleId, { expected_total_amount: total });
    return sale.saleId;
  };
  ids.plain = await sell(11000);
  await storeSetting(s, 'sales.service_charge_enabled', true);
  await storeSetting(s, 'sales.service_charge_rate', 10);
  await storeSetting(s, 'sales.tax_enabled', true);
  await storeSetting(s, 'sales.tax_rate', 5);
  ids.both = await sell(12705);
  await storeSetting(s, 'sales.service_charge_enabled', false);
  ids.taxOnly = await sell(11550);
}, 90_000);
afterAll(() => s.close());

const viewOf = async (saleId: string) => {
  const source = await views.ofSale(prisma, saleId);
  if (source === null) throw new Error('no receipt');
  return source.view;
};
const rendered = new Map<string, string>();
/** The HTML the renderer got for the sale's receipt; the file is rendered once and stored. */
const htmlOf = async (saleId: string) => {
  const known = rendered.get(saleId);
  if (known !== undefined) return known;
  const entity = { entity_type: 'sales' as const, entity_id: saleId };
  const calls = renderer.calls.length;
  await s.app.get(ReceiptFiles).ensure(entity, 'background', () => views.document(entity));
  // The fonts are inlined as base64 in <style>; only the body is searched for labels.
  const html = (renderer.calls[calls]?.html ?? '').replace(/<style[\s\S]*?<\/style>/g, '');
  rendered.set(saleId, html);
  return html;
};

describe('ReceiptView and the document with charges (task 4.1)', () => {
  it('Scenario: Both charges — 1,100, 605, 12,705; the lines in order with English labels', async () => {
    const view = await viewOf(ids.both);
    expect([
      view.number,
      view.subtotal_amount,
      view.service_charge_amount,
      view.tax_amount,
      view.total_amount,
    ]).toStrictEqual(['B3-2026-OCT-00002', 11000, 1100, 605, 12705]);
    const html = await htmlOf(ids.both);
    const at = ['Subtotal', 'Service charge', 'Tax', 'Total'].map((label) => html.indexOf(label));
    expect(
      at.every((position, i) => position >= 0 && (i === 0 || position > (at[i - 1] ?? -1))),
    ).toBe(true);
    for (const text of ['11,000 Ks', '1,100 Ks', '605 Ks', '12,705 Ks'])
      expect(html).toContain(text);
  });

  it('Scenario: Only the tax — no service charge line, tax 550', async () => {
    const view = await viewOf(ids.taxOnly);
    expect([view.service_charge_amount, view.tax_amount, view.total_amount]).toStrictEqual([
      null,
      550,
      11550,
    ]);
    const html = await htmlOf(ids.taxOnly);
    expect(html).not.toContain('Service charge');
    expect(html).toContain('550 Ks');
  });

  it('Scenario: Both OFF — both null and no lines', async () => {
    const view = await viewOf(ids.plain);
    expect([view.service_charge_amount, view.tax_amount, view.total_amount]).toStrictEqual([
      null,
      null,
      11000,
    ]);
    const html = await htmlOf(ids.plain);
    expect(html).not.toContain('Service charge');
    expect(html).not.toContain('Tax');
  });

  it('Scenario: The Myanmar UI still gives the English receipt', async () => {
    const html = await htmlOf(ids.both);
    expect(html).not.toMatch(/[က-႟]/);
    expect(html).toContain('Service charge');
  });

  it('Scenario: The stored PDF does not change when the rate changes from 10 % to 15 %', async () => {
    const entity = { entity_type: 'sales' as const, entity_id: ids.both };
    const files = s.app.get(ReceiptFiles);
    const first = await files.ensure(entity, 'background', () => views.document(entity));
    const bytes = await storage.head(first.pdf.storage_key);
    await storeSetting(s, 'sales.service_charge_enabled', true);
    await storeSetting(s, 'sales.service_charge_rate', 15);
    const calls = renderer.calls.length;
    const again = await files.ensure(entity, 'interactive', () => views.document(entity));
    expect([again, renderer.calls.length, await storage.head(again.pdf.storage_key)]).toStrictEqual(
      [first, calls, bytes],
    );
    const view = await viewOf(ids.both);
    expect([view.service_charge_amount, view.tax_amount, view.total_amount]).toStrictEqual([
      1100, 605, 12705,
    ]);
  });
});
