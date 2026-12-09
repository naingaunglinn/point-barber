import reportEn from '@point/i18n/messages/en/report.json' with { type: 'json' };
import reportMy from '@point/i18n/messages/my/report.json' with { type: 'json' };
import { ExportFormat, ExportKind, type Mmk, PurchaseStatus } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { draftPurchase } from './builders/inventory.js';
import { SCENARIO_PHONES, seedBookingScenario } from './builders/report-ops-bookings.js';
import { seedStockScenario } from './builders/report-ops-stock.js';
import { mmt, seedSalesScenario } from './builders/report-scenario.js';
import { addCodeToRole } from './helpers/branches.js';
import { type FixturePerson, type SeededApp, seededApp } from './helpers/seeded.js';

// add-reports-operations tasks 9.1 / 9.2 (part F) — the export sources of ⑨ and ⑩ (spec "Reports ⑦ – ⑩ export
// their detail table" · P8-RULE-08 · P8.EXP.01 · D-DAT-02 · owner F2 / F3 · design D8): the rows of the chosen
// detail table with the screen's query and scope, `data.export` on top of the report's code, a report error
// failing the export with its own code. The ⑦ and ⑧ sources follow with their reports. Monday 05/Oct/2026
// 6:00 PM MMT; U Kyaw Zin is Admin, Ma Hnin Manager (B3), Ko Zaw Manager (B1).
const { B1, B3 } = FIXTURE_IDS.branches;
const { products, suppliers } = FIXTURE_IDS;
const NOW = new Date('2026-10-05T18:00:00+06:30');
const EN = 2;
const MY = 1;
let t: SeededApp;

beforeAll(async () => {
  t = await seededApp(NOW);
  const sales = await seedSalesScenario(t.prisma);
  await seedStockScenario(t.prisma, { s5ItemId: sales.s5.items[0] ?? '' });
  await seedBookingScenario(t.prisma);
  // A DRAFT and a CANCELLED purchase are never a movement (as in the report ⑩ test).
  await draftPurchase(t.prisma, {
    supplier: suppliers.SHWE_HLA,
    lines: [{ branch: B3, product: products.POMADE, quantity: 7, unitCost: 6_000n as Mmk }],
    purchasedAt: mmt('2026-10-02', '09:00'),
  });
  const cancelled = await draftPurchase(t.prisma, {
    supplier: suppliers.SHWE_HLA,
    lines: [{ branch: B3, product: products.SHAMPOO, quantity: 9, unitCost: 3_000n as Mmk }],
    purchasedAt: mmt('2026-10-03', '09:00'),
  });
  await t.prisma.purchases.update({
    where: { id: cancelled.purchaseId },
    data: { status: PurchaseStatus.CANCELLED, cancelled_at: mmt('2026-10-03', '09:30') },
  });
}, 90_000);
afterAll(() => t.close());

const exportOf = async (person: FixturePerson, key: string, query: object, language = EN) => {
  const { cookie } = await t.signIn(person);
  return t.http
    .post('/api/v1/exports')
    .set('Cookie', cookie)
    .send({ kind: ExportKind.REPORT, key, format: ExportFormat.CSV, language, query });
};
const report = async (person: FixturePerson, path: string, query: string) => {
  const { cookie } = await t.signIn(person);
  return t.http.get(`/api/v1/reports/${path}?${query}`).set('Cookie', cookie);
};

/** RFC 4180 as the writer emits it: BOM, `,`, CRLF, `"` doubled inside a quoted cell. */
function csvOf(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const body = text.replace(/^﻿/, '');
  for (let at = 0; at < body.length; at += 1) {
    const char = body.charAt(at);
    if (quoted) {
      if (char === '"' && body.charAt(at + 1) === '"') {
        cell += '"';
        at += 1;
      } else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === ',') {
      row.push(cell);
      cell = '';
    } else if (char === '\r') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      at += 1;
    } else cell += char;
  }
  return rows;
}

interface Named {
  id: string;
  name_en: string | null;
  name_mm: string | null;
}
interface Detail {
  rows: Record<string, unknown>[];
  total_rows: number;
  columns: { key: string; label_key: string }[];
}
const nameOf = (value: unknown): string =>
  (value as Named | null)?.name_en ?? (value as Named | null)?.name_mm ?? '';
const dataRows = (text: string) => csvOf(text).slice(1);
const detailOf = (res: { body: unknown }) => (res.body as { detail: Detail }).detail;

const STOCK_HEADERS = [
  'Time',
  'Branch',
  'Product',
  'Movement',
  'Quantity',
  'Reference',
  'Reason',
  'Recorded by',
];

describe('add-reports-operations · reports-dashboards · Reports ⑦ – ⑩ export their detail table · ⑩', () => {
  it('Scenario: Admin exports ⑩ — 200 with a CSV of 10 data rows, the file of 01 – 05/Oct', async () => {
    const res = await exportOf('E001', 'stock', {
      from: '2026-10-01',
      to: '2026-10-05',
      branch_id: [B3],
      detail: 'movements',
    });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.headers['content-disposition']).toContain('point-stock-2026-10-01_2026-10-05.csv');
    const lines = csvOf(res.text);
    expect(lines[0]).toStrictEqual(STOCK_HEADERS);
    expect(lines).toHaveLength(11);
  });

  it('holds the rows of the screen, in its order, with names and words instead of codes', async () => {
    const query = { from: '2026-10-01', to: '2026-10-05', branch_id: [B3], detail: 'movements' };
    const exported = dataRows((await exportOf('E001', 'stock', query)).text);
    const screen = detailOf(
      await report(
        'E001',
        'stock',
        `from=2026-10-01&to=2026-10-05&branch_id=${B3}&detail=movements`,
      ),
    );
    expect(screen.total_rows).toBe(10);
    expect(exported.map((row) => [row[1], row[2], row[4]])).toStrictEqual(
      screen.rows.map((row) => [nameOf(row.branch), nameOf(row.product), String(row.quantity)]),
    );
    // T2 — TRANSFER_OUT −2 Shampoo is first, as on the screen.
    expect(exported[0]?.slice(2, 5)).toStrictEqual(['Shampoo', 'Transfer out', '-2']);
    // No code reaches the file: the movement is a word, the time is Myanmar time.
    expect(exported.every((row) => /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(row[0] ?? ''))).toBe(
      true,
    );
    expect(exported.every((row) => !/^\d$/.test(row[3] ?? '1'))).toBe(true);
  });

  it('without `detail` the export is the movements, and the screen paging members change nothing', async () => {
    const base = { from: '2026-10-01', to: '2026-10-05', branch_id: [B3] };
    const plain = await exportOf('E001', 'stock', base);
    const paged = await exportOf('E001', 'stock', { ...base, detail: 'movements', limit: 2 });
    expect(dataRows(plain.text)).toHaveLength(10);
    expect(paged.text).toBe(plain.text);
  });

  it('follows the filters and the sort of the screen', async () => {
    const query = {
      from: '2026-10-01',
      to: '2026-10-05',
      branch_id: [B3],
      product_id: [products.SHAMPOO],
      sort: 'occurred_at',
    };
    const screen = detailOf(
      await report(
        'E001',
        'stock',
        `from=2026-10-01&to=2026-10-05&branch_id=${B3}&product_id=${products.SHAMPOO}&detail=movements&sort=occurred_at`,
      ),
    );
    const exported = dataRows((await exportOf('E001', 'stock', query)).text);
    expect(exported.length).toBe(screen.total_rows);
    expect(exported.length).toBeGreaterThan(0);
    expect(exported.length).toBeLessThan(10);
    expect(exported.map((row) => row[2])).toStrictEqual(screen.rows.map((r) => nameOf(r.product)));
    expect(new Set(exported.map((row) => row[2]))).toStrictEqual(new Set(['Shampoo']));
  });

  it('writes the headers in the language of the file (Myanmar: the report.stock labels)', async () => {
    const res = await exportOf(
      'E001',
      'stock',
      { from: '2026-10-01', to: '2026-10-05', branch_id: [B3] },
      MY,
    );
    const stock = reportMy.stock;
    expect(csvOf(res.text)[0]).toStrictEqual([
      stock.occurred_at,
      stock.branch,
      stock.product,
      stock.movement_type,
      stock.quantity,
      stock.reference,
      stock.reason,
      stock.recorded_by,
    ]);
    expect(reportEn.stock.occurred_at).toBe('Time');
  });

  it('a 367-day query fails with 422 range_too_long and the limit of 366 days', async () => {
    const res = await exportOf('E001', 'stock', {
      from: '2025-10-04',
      to: '2026-10-05',
      detail: 'movements',
    });
    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({ code: 'range_too_long', context: { max_days: 366 } });
  });

  it('a date after today is 422 date_in_future; an unknown filter value is 400 validation on query.*', async () => {
    const future = await exportOf('E001', 'stock', { from: '2026-10-05', to: '2026-10-06' });
    expect([future.status, future.body.code]).toStrictEqual([422, 'date_in_future']);
    const bad = await exportOf('E001', 'stock', { detail: 'levels' });
    expect(bad.status).toBe(400);
    expect(bad.body).toMatchObject({ code: 'validation', errors: [{ field: 'query.detail' }] });
  });
});

describe('add-reports-operations · reports-dashboards · Reports ⑦ – ⑩ export their detail table · ⑨', () => {
  it('Scenario: Admin exports ⑨ — the five bookings of B3 today, words for channel, place, status', async () => {
    const res = await exportOf('E001', 'bookings_customers', {
      branch_id: [B3],
      detail: 'bookings',
    });
    expect(res.status).toBe(200);
    expect(res.headers['content-disposition']).toContain('point-bookings_customers-');
    const lines = csvOf(res.text);
    const [header] = lines;
    expect(header).toStrictEqual(
      [
        'business_date',
        'starts_at',
        'branch',
        'booked_employee',
        'channel',
        'location_type',
        'status',
        'total',
        'cancel_reason',
        'cancelled_by_actor',
        'reschedules',
      ].map((key) => reportEn.bookings_customers[key as keyof typeof reportEn.bookings_customers]),
    );
    const rows = lines.slice(1);
    expect(rows).toHaveLength(5);
    const screen = detailOf(
      await report('E001', 'bookings-customers', `branch_id=${B3}&detail=bookings`),
    );
    expect(rows.map((row) => row[7])).toStrictEqual(screen.rows.map((row) => String(row.total)));
    // BK5 first: staff, at home, booked, 10,000, rescheduled once.
    expect(rows[0]).toMatchObject({ 3: 'Ko Aung', 4: 'By staff', 5: 'At home', 6: 'Booked' });
    expect(rows[0]?.[7]).toBe('10000');
    expect(rows[0]?.[10]).toBe('1');
    // The no-show: cancelled by the timer.
    const noShow = rows.find((row) => row[9] === 'By the timer');
    expect(noShow?.[6]).toBe('Cancelled');
    expect(noShow?.[8]).toBe('Customer no-show');
  });

  it('holds no phone number and no customer member', async () => {
    const res = await exportOf('E001', 'bookings_customers', {
      branch_id: [B3],
      detail: 'bookings',
    });
    for (const phone of SCENARIO_PHONES) expect(res.text).not.toContain(phone);
    const header = csvOf(res.text)[0]?.join('|') ?? '';
    expect(header).not.toMatch(/phone|customer/i);
  });

  it('Scenario: Ma Hnin exports ⑨ — 403 forbidden, the missing code is data.export', async () => {
    const res = await exportOf('E002', 'bookings_customers', { detail: 'bookings' });
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ code: 'forbidden', context: { required: 'data.export' } });
  });

  it('a window of days after today is allowed as the screen allows it: to = today + 14 is 200', async () => {
    const ok = await exportOf('E001', 'bookings_customers', {
      from: '2026-10-05',
      to: '2026-10-19',
      branch_id: [B3],
    });
    expect(ok.status).toBe(200);
    const beyond = await exportOf('E001', 'bookings_customers', {
      from: '2026-10-05',
      to: '2026-10-20',
    });
    expect([beyond.status, beyond.body.code]).toStrictEqual([422, 'date_in_future']);
  });
});

describe('add-reports-operations · reports-dashboards · Reports ⑦ – ⑩ export their detail table · scope', () => {
  beforeAll(async () => {
    // The Manager role gets `data.export` only now: the cases above need Ma Hnin without it.
    await addCodeToRole(t.prisma, 'Manager', 'data.export');
  });

  it('Ma Hnin with data.export exports only B3: no row of B1, and B1 named is 403 out_of_scope', async () => {
    const own = await exportOf('E002', 'stock', { from: '2026-10-01', to: '2026-10-05' });
    expect(own.status).toBe(200);
    const rows = dataRows(own.text);
    expect(rows).toHaveLength(10);
    expect(new Set(rows.map((row) => row[1]))).toStrictEqual(new Set(['Point 3.0']));
    const out = await exportOf('E002', 'stock', {
      branch_id: [B1],
      from: '2026-10-01',
      to: '2026-10-05',
    });
    expect([out.status, out.body.code]).toStrictEqual([403, 'out_of_scope']);
    expect(out.text).not.toContain('Shampoo');
  });

  it('Ko Zaw (B1) exports the B1 rows the company screen shows for B1, and none of B3', async () => {
    const query = { from: '2026-10-01', to: '2026-10-05' };
    const zaw = dataRows((await exportOf('E003', 'stock', query)).text);
    const screen = detailOf(
      await report(
        'E001',
        'stock',
        `from=2026-10-01&to=2026-10-05&branch_id=${B1}&detail=movements`,
      ),
    );
    expect(zaw).toHaveLength(screen.total_rows);
    expect(zaw.some((row) => row[1] === 'Point 3.0')).toBe(false);
  });

  it('a caller without the report code is 403 forbidden for that code, after data.export', async () => {
    const barber = await exportOf('E004', 'stock', {});
    expect(barber.status).toBe(403);
    expect(barber.body.context.required).toBe('data.export');
    // Ko Aung holds neither; with the export code added the report code is what is missing.
    await addCodeToRole(t.prisma, 'Barber', 'data.export');
    const again = await exportOf('E004', 'stock', {});
    expect(again.status).toBe(403);
    expect(again.body).toMatchObject({
      code: 'forbidden',
      context: { required: 'report_stock.view' },
    });
  });
});
