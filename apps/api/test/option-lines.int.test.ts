import { createHash } from 'node:crypto';

import { ErrorCode } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import type { Response } from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/common/database/prisma.service.js';
import {
  DocumentRenderer,
  InMemoryDocumentRenderer,
  InMemoryStorageService,
  StorageService,
} from '../src/modules/platform/index.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';
import { type WalkinHttp, walkinHttp } from './helpers/walkin-http.js';

// add-option-services tasks 5.1, 5.4 – 5.6 and 5.9 — an option line through POST /v1/sales/{id}/items and
// PATCH /v1/sales/{id}/items/{item_id} (visits spec "Service lines are priced by the server and snapshotted",
// "The option of a line is changed on the open sale and re-priced"; sales-checkout spec "Changing the option on
// a finished or cancelled sale is refused", "The receipt prints an option line once" · P4.SAL.04 / .05 ·
// P4-RULE-01 / 03 / 05 / 21 · OS-1 / OS-2 · API-PERM-02). Monday 05/Oct/2026 at B3: Hair colour (module 110),
// Black · Short 25,000, Black · Medium 30,000, Black · Long 35,000, Brown · Medium 33,000, Brown · Long not sold.
const { services, branches, hairColour: hc } = FIXTURE_IDS;
const AUNG = 'E004'; // Ko Aung — Barber B3 (no visit.update, performer of his own visit)
const MIN = 'E005'; // Ko Min — Barber B3 (no visit.update)
const HNIN = 'E002'; // Ma Hnin — Manager B3 (visit.update at B3)
const HTET = 'E006'; // Ko Htet — Barber B1
const NOW = '2026-10-05T11:30:00+06:30';

const renderer = new InMemoryDocumentRenderer();
let s: SeededApp;
let api: WalkinHttp;
let prisma: PrismaService;
let cash: string;
const finished: { short: string; long: string } = { short: '', long: '' };
let known = new Set<string>();

const addColour = (who: 'E004' | 'E005', saleId: string, variant: string | null | undefined) =>
  api.post(who, `/sales/${saleId}/items`, {
    line_type: 1,
    service_id: services.HAIR_COLOUR,
    ...(variant === undefined ? {} : { service_variant_id: variant }),
  });
const change = (
  who: 'E004' | 'E005' | 'E002' | 'E006',
  saleId: string,
  itemId: string,
  body: object,
) => api.patch(who, `/sales/${saleId}/items/${itemId}`, body);
const sale = async (who: 'E004' | 'E002', saleId: string) =>
  (await api.get(who, `/sales/${saleId}`)).body;
const audits = async (action: string) =>
  (await prisma.audit_events.findMany({ where: { action }, orderBy: { id: 'asc' } })).filter(
    (row) => !known.has(row.id),
  );

/** Ko Aung's visit with Hair colour in `variant`, optionally paid and finished (the sale numbers follow). */
async function colourSale(variant: string, amount: number | null) {
  const visit = await api.start(AUNG, []);
  const res = await addColour(AUNG, visit.sale.id, variant);
  if (res.status !== 200) throw new Error(`add ${res.status} ${JSON.stringify(res.body)}`);
  const item = res.body.items[0];
  if (amount !== null) {
    await api.pay(AUNG, visit.sale.id, { payment_method_id: cash, amount });
    await api.complete(AUNG, visit.id);
    await api.finish(AUNG, visit.sale.id, { expected_total_amount: amount });
  }
  return { saleId: visit.sale.id, visitId: visit.id, itemId: item.id as string };
}

beforeAll(async () => {
  s = await seededApp(new Date(NOW), {
    overrides: [
      { provide: StorageService, useValue: new InMemoryStorageService() },
      { provide: DocumentRenderer, useValue: renderer },
    ],
  });
  prisma = s.app.get(PrismaService);
  api = walkinHttp(s);
  cash = (await prisma.payment_methods.findFirstOrThrow({ where: { code: 'CASH' } })).id;
  // B3-2026-OCT-00001 (Black · Short, Cash 25,000) and B3-2026-OCT-00002 (Black · Long, Cash 35,000).
  finished.short = (await colourSale(hc.variants.BLACK_SHORT, 25_000)).saleId;
  finished.long = (await colourSale(hc.variants.BLACK_LONG, 35_000)).saleId;
}, 90_000);
afterAll(() => s.close());
beforeEach(async () => {
  known = new Set((await prisma.audit_events.findMany({ select: { id: true } })).map((r) => r.id));
});
// The sale lines point at the variants, so Hair colour is not re-seeded: only the value names a test renamed.
afterEach(async () => {
  await prisma.service_option_values.update({
    where: { id: hc.values.BLACK },
    data: { name_en: 'Black', name_mm: 'အနက်' },
  });
});

describe('An option line is priced by its variant and snapshotted (task 5.1 · P4.SAL.04 · OS-1)', () => {
  it('Scenario: An option line for Ko Aung — Black · Short 25,000, both descriptions, total 25,000', async () => {
    const visit = await api.start(AUNG, []);
    const res = await addColour(AUNG, visit.sale.id, hc.variants.BLACK_SHORT);
    expect(res.status).toBe(200);
    expect(res.body.items[0]).toMatchObject({
      service_id: services.HAIR_COLOUR,
      service_variant_id: hc.variants.BLACK_SHORT,
      list_price_amount: 25_000,
      unit_price_amount: 25_000,
      quantity: 1,
      description_en: 'Hair colour · Black · Short',
      description_mm: 'ဆံပင်ဆေးဆိုး · အနက် · တို',
    });
    expect(res.body.total_amount).toBe(25_000);
    const [row] = await audits('sale.item_add');
    expect(row?.after_data).toMatchObject({ service_variant_id: hc.variants.BLACK_SHORT });
  });

  it('Scenario: An option service without its variant — 422 variant_required and no line', async () => {
    const visit = await api.start(AUNG, []);
    for (const variant of [undefined, null]) {
      const res = await addColour(AUNG, visit.sale.id, variant);
      expect([res.status, res.body.code]).toStrictEqual([422, ErrorCode.VARIANT_REQUIRED]);
    }
    expect((await sale(AUNG, visit.sale.id)).items).toHaveLength(0);
  });

  it('Scenario: A combination not sold here — Brown · Long is 422 not_sold_here', async () => {
    const visit = await api.start(AUNG, []);
    const res = await addColour(AUNG, visit.sale.id, hc.variants.BROWN_LONG);
    expect([res.status, res.body.code]).toStrictEqual([422, ErrorCode.NOT_SOLD_HERE]);
    expect((await sale(AUNG, visit.sale.id)).items).toHaveLength(0);
  });

  it('Scenario: The option snapshot survives a rename of Black', async () => {
    const { saleId } = await colourSale(hc.variants.BLACK_SHORT, null);
    await prisma.service_option_values.update({
      where: { id: hc.values.BLACK },
      data: { name_en: 'Natural black', name_mm: 'သဘာဝအနက်' },
    });
    const line = (await sale(AUNG, saleId)).items[0];
    expect(line).toMatchObject({
      description_en: 'Hair colour · Black · Short',
      description_mm: 'ဆံပင်ဆေးဆိုး · အနက် · တို',
    });
  });

  it('a simple service keeps the walk-in snapshot and no variant', async () => {
    const visit = await api.start(AUNG, []);
    const res = await api.post(AUNG, `/sales/${visit.sale.id}/items`, {
      line_type: 1,
      service_id: services.HAIRCUT,
    });
    expect(res.body.items[0]).toMatchObject({
      service_variant_id: null,
      description_en: 'Haircut',
      unit_price_amount: 10_000,
    });
  });
});

describe('The option of a line on an OPEN sale (task 5.4 · P4.SAL.05 · P4-RULE-05 · P4-RULE-21)', () => {
  it('Scenario: Short becomes Long — 35,000, re-snapshotted, total 35,000, one sale.item_update row', async () => {
    const { saleId, itemId } = await colourSale(hc.variants.BLACK_SHORT, null);
    const res = await change(AUNG, saleId, itemId, { service_variant_id: hc.variants.BLACK_LONG });
    expect(res.status).toBe(200);
    expect(res.body.items[0]).toMatchObject({
      service_variant_id: hc.variants.BLACK_LONG,
      list_price_amount: 35_000,
      unit_price_amount: 35_000,
      line_total_amount: 35_000,
      description_en: 'Hair colour · Black · Long',
      description_mm: 'ဆံပင်ဆေးဆိုး · အနက် · ရှည်',
    });
    expect([res.body.subtotal_amount, res.body.total_amount]).toStrictEqual([35_000, 35_000]);
    const rows = (await audits('sale.item_update')).filter((row) => row.entity_id === saleId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      branch_id: branches.B3,
      before_data: { item_id: itemId, service_variant_id: hc.variants.BLACK_SHORT },
      after_data: { item_id: itemId, service_variant_id: hc.variants.BLACK_LONG },
    });
  });

  it('Scenario: A combination not sold here — 422 not_sold_here, the line stays Black · Short', async () => {
    const { saleId, itemId } = await colourSale(hc.variants.BLACK_SHORT, null);
    const res = await change(AUNG, saleId, itemId, { service_variant_id: hc.variants.BROWN_LONG });
    expect([res.status, res.body.code]).toStrictEqual([422, ErrorCode.NOT_SOLD_HERE]);
    expect((await sale(AUNG, saleId)).items[0]).toMatchObject({
      service_variant_id: hc.variants.BLACK_SHORT,
      unit_price_amount: 25_000,
    });
  });

  it('Scenario: No combination — null is 422 variant_required, the line is unchanged', async () => {
    const { saleId, itemId } = await colourSale(hc.variants.BLACK_SHORT, null);
    const res = await change(AUNG, saleId, itemId, { service_variant_id: null });
    expect([res.status, res.body.code]).toStrictEqual([422, ErrorCode.VARIANT_REQUIRED]);
    expect((await sale(AUNG, saleId)).items[0].unit_price_amount).toBe(25_000);
  });

  it('Scenario: The same combination again — 200, nothing written, no audit row', async () => {
    const { saleId, itemId } = await colourSale(hc.variants.BLACK_SHORT, null);
    const res = await change(AUNG, saleId, itemId, { service_variant_id: hc.variants.BLACK_SHORT });
    expect(res.status).toBe(200);
    expect(res.body.items[0].unit_price_amount).toBe(25_000);
    expect((await audits('sale.item_update')).filter((r) => r.entity_id === saleId)).toHaveLength(
      0,
    );
  });

  it('an item that is not a line of this sale is 404; a simple or removed line is left as it is', async () => {
    const { saleId, itemId } = await colourSale(hc.variants.BLACK_SHORT, null);
    const other = await colourSale(hc.variants.BLACK_SHORT, null);
    const unknown = await change(AUNG, saleId, other.itemId, {
      service_variant_id: hc.variants.BLACK_LONG,
    });
    expect([unknown.status, unknown.body.code]).toStrictEqual([404, ErrorCode.NOT_FOUND]);
    const haircut = (
      await api.post(AUNG, `/sales/${saleId}/items`, { line_type: 1, service_id: services.HAIRCUT })
    ).body.items.find((line: { service_id: string }) => line.service_id === services.HAIRCUT);
    const simple = await change(AUNG, saleId, haircut.id, {
      service_variant_id: hc.variants.BLACK_LONG,
    });
    expect(simple.status).toBe(200);
    expect(simple.body.items.find((l: { id: string }) => l.id === haircut.id)).toMatchObject({
      service_variant_id: null,
      unit_price_amount: 10_000,
    });
    await api.post(AUNG, `/sales/${saleId}/items/${itemId}/remove`, { reason: 'Changed mind' });
    const removed = await change(AUNG, saleId, itemId, {
      service_variant_id: hc.variants.BLACK_LONG,
    });
    expect(removed.status).toBe(200);
    expect(removed.body.total_amount).toBe(10_000);
    expect((await audits('sale.item_update')).filter((r) => r.entity_id === saleId)).toHaveLength(
      0,
    );
  });

  it('a body with both members or none is 400', async () => {
    const { saleId, itemId } = await colourSale(hc.variants.BLACK_SHORT, null);
    for (const body of [{}, { quantity: 2, service_variant_id: hc.variants.BLACK_LONG }]) {
      const res = await change(AUNG, saleId, itemId, body);
      expect([res.status, res.body.code]).toStrictEqual([400, ErrorCode.VALIDATION]);
    }
  });
});

describe('Who may change the option (task 5.5 · P4-RULE-03 · API-PERM-02 · CG-TEST-05)', () => {
  it('Scenario: A colleague and the manager — Ko Min 403 forbidden (visit.update), Ma Hnin 200; Ko Aung 200; Ko Htet 403', async () => {
    const { saleId, itemId } = await colourSale(hc.variants.BLACK_SHORT, null);
    const to = { service_variant_id: hc.variants.BLACK_LONG };
    const colleague = await change(MIN, saleId, itemId, to);
    expect([colleague.status, colleague.body.code]).toStrictEqual([403, ErrorCode.FORBIDDEN]);
    expect(colleague.body.context).toMatchObject({ required: 'visit.update' });
    const elsewhere = await change(HTET, saleId, itemId, to);
    expect(elsewhere.status).toBe(403);
    expect((await sale(AUNG, saleId)).items[0].unit_price_amount).toBe(25_000);
    const manager = await change(HNIN, saleId, itemId, to);
    expect(manager.status).toBe(200);
    expect(manager.body.items[0].unit_price_amount).toBe(35_000);
    const own = await change(AUNG, saleId, itemId, {
      service_variant_id: hc.variants.BLACK_MEDIUM,
    });
    expect([own.status, own.body.items[0].unit_price_amount]).toStrictEqual([200, 30_000]);
  });
});

describe('A finished or cancelled sale refuses the change (task 5.6 · P4-RULE-01 · D-VIS-08 · OS-2)', () => {
  const itemOf = async (saleId: string) => (await sale(AUNG, saleId)).items[0].id as string;

  it('Scenario: A longer length after FINISH — 409 with difference_sale; the sale still totals 25,000', async () => {
    const res = await change(AUNG, finished.short, await itemOf(finished.short), {
      service_variant_id: hc.variants.BLACK_LONG,
    });
    expect([res.status, res.body.code]).toStrictEqual([409, ErrorCode.INVALID_TRANSITION]);
    expect(res.body.context).toStrictEqual({ status: 2, correction_path: 'difference_sale' });
    expect((await sale(AUNG, finished.short)).total_amount).toBe(25_000);
  });

  it('Scenario: A shorter length after FINISH — 409 with refund', async () => {
    const res = await change(AUNG, finished.long, await itemOf(finished.long), {
      service_variant_id: hc.variants.BLACK_SHORT,
    });
    expect([res.status, res.body.code]).toStrictEqual([409, ErrorCode.INVALID_TRANSITION]);
    expect(res.body.context).toStrictEqual({ status: 2, correction_path: 'refund' });
  });

  it('Scenario: A combination not sold, after FINISH — 409 and no correction_path; an equal price too', async () => {
    const itemId = await itemOf(finished.short);
    const unsold = await change(AUNG, finished.short, itemId, {
      service_variant_id: hc.variants.BROWN_LONG,
    });
    expect([unsold.status, unsold.body.context]).toStrictEqual([409, { status: 2 }]);
    const same = await change(AUNG, finished.short, itemId, {
      service_variant_id: hc.variants.BLACK_SHORT,
    });
    expect([same.status, same.body.context]).toStrictEqual([409, { status: 2 }]);
  });

  it('Scenario: A cancelled sale — 409 with status 0 and no correction_path', async () => {
    const { saleId, visitId, itemId } = await colourSale(hc.variants.BLACK_SHORT, null);
    const done = await api.post(AUNG, `/visits/${visitId}/incomplete`, { reason: 'Customer left' });
    expect(done.status).toBe(200);
    const res = await change(AUNG, saleId, itemId, { service_variant_id: hc.variants.BLACK_LONG });
    expect([res.status, res.body.code, res.body.context]).toStrictEqual([
      409,
      ErrorCode.INVALID_TRANSITION,
      { status: 0 },
    ]);
  });
});

describe('The receipt prints the option line once (task 5.9 · AD-RCPT-01 · P4-RULE-18 · OS-1)', () => {
  const binary = async (path: string): Promise<Response> =>
    s.http
      .get(`/api/v1${path}`)
      .set('Cookie', await api.cookie(AUNG))
      .buffer(true)
      .parse((res, done) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => done(null, Buffer.concat(chunks)));
      });
  const sha = (body: Buffer) => createHash('sha256').update(body).digest('hex');

  it('Scenario: A colour sale — one line with the option in its description and option null', async () => {
    const res = await api.get(AUNG, `/sales/${finished.short}/receipt`);
    expect(res.status).toBe(200);
    expect(res.body.number).toBe('B3-2026-OCT-00001');
    expect(res.body.lines).toHaveLength(1);
    expect(res.body.lines[0]).toMatchObject({
      description_en: 'Hair colour · Black · Short',
      description_mm: 'ဆံပင်ဆေးဆိုး · အနက် · တို',
      option: null,
      quantity: 1,
      amount: 25_000,
    });
    expect(res.body.total_amount).toBe(25_000);
    const pdf = await binary(`/sales/${finished.short}/receipt?format=pdf`);
    expect(pdf.status).toBe(200);
    const html = renderer.calls.filter((call) => call.kind === 'pdf').at(-1)?.html ?? '';
    expect(html.split('Hair colour · Black · Short')).toHaveLength(2);
  });

  it('Scenario: The receipt after a rename — the stored PDF and the JSON lines are unchanged', async () => {
    const before = await binary(`/sales/${finished.short}/receipt?format=pdf`);
    await prisma.service_option_values.update({
      where: { id: hc.values.BLACK },
      data: { name_en: 'Natural black', name_mm: 'သဘာဝအနက်' },
    });
    const after = await binary(`/sales/${finished.short}/receipt?format=pdf`);
    expect(sha(after.body as Buffer)).toBe(sha(before.body as Buffer));
    const json = await api.get(AUNG, `/sales/${finished.short}/receipt`);
    expect(json.body.lines[0].description_en).toBe('Hair colour · Black · Short');
  });
});
