import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { TransactionRunner } from '../src/common/database/transaction-runner.js';
import { BookingsCustomersReport } from '../src/modules/booking/index.js';
import { StockReport } from '../src/modules/inventory/index.js';
import { stockLevel } from './builders/inventory.js';
import { seedBookingScenario } from './builders/report-ops-bookings.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';
import { FixedClock } from './helpers/test-app.js';

// add-dashboards task 4.4 (part C2) — the booking tiles and the low-stock tile of the overview (P8.DSH.01 · P8-RULE-16 ·
// D-KPI-01 · supplier #67), each equal to the report function behind it for the same branch and period. Monday
// 05/Oct/2026 6:00 PM MMT, the booking rows BK0 – BK6 of add-reports-operations design "Scenario rows" (B3 on 05/Oct:
// 5 bookings, 2 online, 2 completed, 2 cancelled, 1 no-show). Stock: B3 Pomade 5 and Shampoo 2 against 5 (both low),
// B1 Pomade 2 against 5.
const { B1, B3 } = FIXTURE_IDS.branches;
const { products } = FIXTURE_IDS;
const NOW = new Date('2026-10-05T18:00:00+06:30');
const ZIN = 'E001';
const AUNG = 'E004';
let t: SeededApp;

const overview = async (person: string, query: string) => {
  const { cookie } = await t.signIn(person as 'E001');
  const res = await t.http.get(`/api/v1/dashboard/overview${query}`).set('Cookie', cookie);
  expect(res.status).toBe(200);
  return res.body as {
    tiles: {
      key: string;
      unit: string;
      value: unknown;
      comparison: Record<string, unknown> | null;
      link: { report_key: string; query: Record<string, unknown> };
    }[];
  };
};
const tile = (body: Awaited<ReturnType<typeof overview>>, key: string) =>
  body.tiles.find((candidate) => candidate.key === key);

beforeAll(async () => {
  const clock = new FixedClock(new Date('2026-09-20T10:00:00+06:30'));
  t = await seededApp(clock);
  clock.set(NOW);
  await seedBookingScenario(t.prisma);
  await stockLevel(t.prisma, { branch: B3, product: products.POMADE, quantity: 5, threshold: 5 });
  await stockLevel(t.prisma, { branch: B3, product: products.SHAMPOO, quantity: 2, threshold: 5 });
  await stockLevel(t.prisma, { branch: B1, product: products.POMADE, quantity: 2, threshold: 5 });
}, 120_000);
afterAll(() => t.close());

describe('dashboard · the booking tiles equal report ⑨ for the same branch and period (4.4)', () => {
  it('Bookings today at B3: 5 (2 online, 2 completed, 2 cancelled, 1 no-show), no comparison, linked to report ⑨', async () => {
    const body = await overview(ZIN, `?branch_id=${B3}`);
    expect(tile(body, 'bookings_today')).toMatchObject({
      unit: 'count',
      comparison: null,
      value: {
        bookings_count: 5,
        online_count: 2,
        completed_count: 2,
        cancelled_count: 2,
        no_show_count: 1,
      },
      link: { report_key: 'bookings_customers', query: { from: '2026-10-05', to: '2026-10-05' } },
    });
  });

  it('the month tiles are the online count and the returning rate of report ⑨ for 01/Oct – 05/Oct', async () => {
    const runner = t.app.get(TransactionRunner);
    const report = t.app.get(BookingsCustomersReport);
    const metrics = await runner.run((tx) =>
      report.summary(tx, { scope: { branch_ids: [B3] }, from: '2026-10-01', to: '2026-10-05' }),
    );
    const online = metrics.find((metric) => metric.key === 'online_count')?.value;
    const rate = metrics.find((metric) => metric.key === 'returning_rate_percent')?.value;
    const body = await overview(ZIN, `?branch_id=${B3}`);
    expect(tile(body, 'online_bookings_month')).toMatchObject({ unit: 'count', value: online });
    expect(tile(body, 'returning_rate_month')).toMatchObject({ unit: 'percent', value: rate });
    expect(tile(body, 'online_bookings_month')?.comparison).toMatchObject({
      previous_from: '2026-09-01',
      previous_to: '2026-09-05',
    });
  });

  it('a barber with no report code has none of these tiles', async () => {
    expect((await overview(AUNG, '')).tiles).toStrictEqual([]);
  });
});

describe('dashboard · the low-stock tile equals report ⑩ (4.4)', () => {
  it('B3 shows 2 and every branch 3, now, with no period and no comparison', async () => {
    const at = await overview(ZIN, `?branch_id=${B3}`);
    expect(tile(at, 'low_stock_count')).toMatchObject({
      unit: 'count',
      value: 2,
      comparison: null,
      link: { report_key: 'stock' },
    });
    expect(tile(await overview(ZIN, ''), 'low_stock_count')?.value).toBe(3);
  });

  it('is the value of StockReport.lowStockCount itself', async () => {
    const runner = t.app.get(TransactionRunner);
    const report = t.app.get(StockReport);
    const direct = await runner.run((tx) =>
      report.lowStockCount(tx, { scope: { branch_ids: [B3] } }),
    );
    expect(tile(await overview(ZIN, `?branch_id=${B3}`), 'low_stock_count')?.value).toBe(direct);
  });
});
