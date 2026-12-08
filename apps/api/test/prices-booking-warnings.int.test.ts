import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/common/database/prisma.service.js';
import { type ConfigRows, configRows, idsOf } from './builders/config-warnings.js';
import { priceBaseline } from './helpers/prices.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';
import { type WalkinHttp, walkinHttp } from './helpers/walkin-http.js';

// add-booking-config-warnings tasks 4.2 · 4.3 (tests first — money) — P2.PRC.02 and P2.PRC.04 answer
// `price_raised_with_bookings` when THIS write raised the price that applies to a BOOKED booking on its date (owner
// BW4 · readings 1 – 3 · design D4 · P2-RULE-03 · D-SVC-04). Booked prices never change. Monday 05/Oct/2026 10:00 AM
// MMT; Haircut is 6,000 at B1, 7,000 at B2, 8,000 at B3 and Ko Aung's own 10,000 at B3.
const { branches, services, employees } = FIXTURE_IDS;
const CODE = 'price_raised_with_bookings';
const TODAY = new Date('2026-10-05T10:00:00+06:30');

let s: SeededApp;
let api: WalkinHttp;
let prisma: PrismaService;
let rows: ConfigRows;
let restore: () => Promise<void>;
beforeAll(async () => {
  s = await seededApp(TODAY);
  api = walkinHttp(s);
  prisma = s.app.get(PrismaService);
  restore = await priceBaseline(prisma);
  rows = await configRows(prisma);
}, 60_000);
afterAll(() => s.close());
afterEach(() => restore());

const put = async (body: object) =>
  s.http
    .put(`/api/v1/services/${services.HAIRCUT}/prices`)
    .set('Cookie', await api.cookie('E001'))
    .send(body);
const write = (branch: number, from: string) => ({
  branch_id: branches.B3,
  location_type: 1,
  effective_from: from,
  cells: [{ price_amount: branch }, { employee_id: employees.E004, price_amount: 10_000 }],
});
const amounts = () =>
  prisma.booking_items.findMany({
    where: { service_id: services.HAIRCUT },
    orderBy: { id: 'asc' },
    select: { id: true, unit_price_amount: true },
  });

describe('add-booking-config-warnings · services-pricing · A price rise lists the bookings it raised the price of', () => {
  it('Scenario: B3 Haircut 8,000 → 9,000 from 05/Oct — BK-PHYO, BW-07 and BW-HOME (the shop price at home), not BK-SU', async () => {
    const before = await amounts();
    const res = await put(write(9_000, '2026-10-05'));
    expect(res.status).toBe(200);
    expect(res.body.warnings).toHaveLength(1);
    expect(res.body.warnings[0]).toMatchObject({ code: CODE, params: { count: 3 } });
    expect(idsOf(res.body.warnings[0])).toStrictEqual([rows.PHYO, rows.D07, rows.HOME]);
    expect(idsOf(res.body.warnings[0])).not.toContain(rows.SU);
    // Every booked amount is unchanged (D-SVC-04).
    expect(await amounts()).toStrictEqual(before);
  });

  it('Scenario: from 07/Oct — BW-07 and BW-HOME only', async () => {
    const res = await put(write(9_000, '2026-10-07'));
    expect(idsOf(res.body.warnings[0])).toStrictEqual([rows.D07, rows.HOME]);
  });

  it('Scenario: 7,500 (lower), and 8,000 (equal) — no warning', async () => {
    expect((await put(write(7_500, '2026-10-05'))).body.warnings).toStrictEqual([]);
    expect((await put(write(7_500, '2026-10-05'))).body.warnings).toStrictEqual([]);
  });

  it('Scenario: the item carries no amount and no customer', async () => {
    const res = await put(write(9_000, '2026-10-05'));
    for (const item of res.body.warnings[0].items) {
      expect(Object.keys(item).sort()).toStrictEqual(
        ['booking_id', 'branch_id', 'employee_id', 'ends_at', 'starts_at'].sort(),
      );
    }
  });
});

describe('add-booking-config-warnings · services-pricing · The copy lists the raised bookings after its own skip warnings', () => {
  const copy = async (from: string, to: string) =>
    s.http
      .post(`/api/v1/services/${services.HAIRCUT}/prices/copy`)
      .set('Cookie', await api.cookie('E001'))
      .send({
        from_branch_id: from,
        to_branch_id: to,
        location_type: 1,
        effective_from: '2026-10-06',
      });

  it('Scenario: Haircut copied from B3 to B2 from 06/Oct — not_assigned_to_branch (Ko Aung), then price_raised_with_bookings [BW-B2]', async () => {
    const res = await copy(branches.B3, branches.B2);
    expect(res.status).toBe(200);
    expect(res.body.warnings.map((warning: { code: string }) => warning.code)).toStrictEqual([
      'not_assigned_to_branch',
      CODE,
    ]);
    expect(idsOf(res.body.warnings[1])).toStrictEqual([rows.B2]);
  });

  it('Scenario: the B2 → B3 copy lowers the price — no booking warning', async () => {
    const res = await copy(branches.B2, branches.B3);
    expect(res.status).toBe(200);
    expect(res.body.warnings).toStrictEqual([]);
  });
});
