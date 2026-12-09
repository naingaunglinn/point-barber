import { randomUUID } from 'node:crypto';

import {
  DailyClosingStatus,
  ErrorCode,
  LocationType,
  SaleItemLineType,
  VisitStatus,
  visitSchema,
} from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { homeAllowed, homeServiceSettings } from './builders/home-service.js';
import { homeVisit } from './builders/home-visit.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';
import { type WalkinHttp, walkinHttp } from './helpers/walkin-http.js';

// add-home-service-visits tasks 2.1 – 2.5 (money rules, tests first — CG-TEST-03) — visits spec "A HOME START writes exactly
// one TRANSPORT_FEE line at the branch fee of that moment", "The fee line stays as written at START, and a zero fee is still
// a line", "The location members of a START …" and "A HOME START takes the day lock and the unpaid block of a walk-in START"
// (P4-RULE-02 #4 / #5 / #7 / #8 · D-SVC-06 · D-VIS-07 · P4.VIS.03). Monday 05/Oct/2026 at B3: the fee 6,000, Ko Aung's Haircut
// 8,000 at the shop price, Ko Aung's `home_allowed` Haircut from 2026-09-01.
const { branches, services, users } = FIXTURE_IDS;
const AUNG = 'E004';
const MIN = 'E005';
const HTET = 'E006';
const ADDRESS = 'No. 7, Test Lane, Yangon';
const at = (local: string) => s.clock?.set(new Date(`2026-10-05T${local}+06:30`));

let s: SeededApp;
let api: WalkinHttp;

beforeAll(async () => {
  s = await seededApp(new Date('2026-10-05T12:30:00+06:30'));
  api = walkinHttp(s);
  await homeServiceSettings(s, { b3: 6000 });
  await homeAllowed(s, 'E004', 'HAIRCUT');
});
afterAll(() => s.close());

const home = (extra: object = {}) => ({
  branch_id: branches.B3,
  location_type: LocationType.HOME,
  home_address: ADDRESS,
  ...extra,
});
const start = (who: 'E004' | 'E005' | 'E006', body: object, key: string = randomUUID()) =>
  api.post(who, '/visits', body, key);
const counts = async () => ({
  visits: await s.prisma.visits.count(),
  sales: await s.prisma.sales.count(),
  items: await s.prisma.sale_items.count(),
});
const feeLines = (saleId: string) =>
  s.prisma.sale_items.findMany({
    where: { sale_id: saleId, line_type: SaleItemLineType.TRANSPORT_FEE },
  });
const saleOf = (saleId: string) => s.prisma.sales.findUniqueOrThrow({ where: { id: saleId } });

describe('A HOME START writes exactly one fee line at the branch fee (R1 · R3 · P4-RULE-02 #7 / #8)', () => {
  it('Scenario: Ko Aung with an address — 201, a HOME visit with no customer, one fee line 6,000, subtotal 6,000', async () => {
    const res = await start(AUNG, home({ home_address: `  ${ADDRESS}  ` }));
    expect(res.status).toBe(201);
    const visit = visitSchema.parse(res.body);
    expect([visit.status, visit.location_type, visit.home_address]).toStrictEqual([
      VisitStatus.STARTED,
      LocationType.HOME,
      ADDRESS,
    ]);
    const sale = await saleOf(visit.sale.id);
    expect([sale.customer_id, sale.subtotal_amount, sale.total_amount]).toStrictEqual([
      null,
      6_000n,
      6_000n,
    ]);
    const [line, ...rest] = await feeLines(sale.id);
    expect(rest).toStrictEqual([]);
    expect(line).toMatchObject({
      quantity: 1,
      list_price_amount: 6_000n,
      unit_price_amount: 6_000n,
      line_discount_amount: 0n,
      performed_by_employee_id: null,
      service_id: null,
      service_variant_id: null,
      product_id: null,
      booking_item_id: null,
      description_en: 'Transport fee',
      description_mm: 'ကားခ',
      sort_order: 1,
      removed_at: null,
    });
  });

  it('Scenario: A Haircut with the START — 8,000 + 6,000 = 14,000, the fee line written first, a second Haircut adds no second fee line', async () => {
    const res = await start(AUNG, home({ items: [{ service_id: services.HAIRCUT }] }));
    expect(res.status).toBe(201);
    const id = visitSchema.parse(res.body).sale.id;
    expect((await saleOf(id)).total_amount).toBe(14_000n);
    const added = await api.post(AUNG, `/sales/${id}/items`, {
      line_type: 1,
      service_id: services.HAIRCUT,
    });
    expect(added.status).toBe(200);
    expect(await feeLines(id)).toHaveLength(1);
    expect((await saleOf(id)).total_amount).toBe(22_000n);
  });

  it('Scenario: No address, and three spaces — 422 home_address_required with no row written', async () => {
    // Ko Aung's STARTED visits above do not block him; only a COMPLETED, unpaid one does.
    const before = await counts();
    for (const home_address of [undefined, null, '', '   ']) {
      const res = await start(AUNG, home({ home_address }));
      expect([res.status, res.body.code]).toStrictEqual([422, ErrorCode.HOME_ADDRESS_REQUIRED]);
    }
    expect(await counts()).toStrictEqual(before);
  });

  it('Scenario: The shop walk-in is unchanged — a BRANCH visit, no address, no fee line', async () => {
    const visit = await api.start(AUNG, [services.HAIRCUT]);
    expect([visit.location_type, visit.home_address]).toStrictEqual([LocationType.BRANCH, null]);
    expect(await feeLines(visit.sale.id)).toStrictEqual([]);
    const explicit = await start(AUNG, { branch_id: branches.B3, location_type: 1 });
    expect(explicit.status).toBe(201);
    expect(await feeLines(explicit.body.sale.id)).toStrictEqual([]);
  });

  it('Scenario: A sent transport_fee_amount is stripped; the fee is the setting — 6,000', async () => {
    const res = await start(AUNG, home({ transport_fee_amount: 1, fee: 1 }));
    expect(res.status).toBe(201);
    expect((await feeLines(res.body.sale.id))[0]?.unit_price_amount).toBe(6_000n);
  });

  it('Scenario: B3 override 3,000 against the company 2,000 — Ko Aung 3,000, Ko Htet at B1 2,000', async () => {
    await homeServiceSettings(s, { company: 2000, b3: 3000 });
    const aung = await start(AUNG, home());
    const htet = await start(HTET, home({ branch_id: branches.B1 }));
    expect([aung.status, htet.status]).toStrictEqual([201, 201]);
    expect((await feeLines(aung.body.sale.id))[0]?.unit_price_amount).toBe(3_000n);
    expect((await feeLines(htet.body.sale.id))[0]?.unit_price_amount).toBe(2_000n);
    await homeServiceSettings(s, { b3: 6000 });
  });

  it('Scenario: The audit row holds location_type 2 and transport_fee_amount 6,000, never the address', async () => {
    const res = await start(AUNG, home());
    const rows = await s.prisma.audit_events.findMany({
      where: { action: 'visit.start', entity_id: res.body.id },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.after_data).toMatchObject({ location_type: 2, transport_fee_amount: 6000 });
    expect(JSON.stringify(rows[0]?.after_data)).not.toContain('Test Lane');
  });
});

describe('A fee of 0 stays a line, and a later setting change never reaches it (R4 · D-SVC-06)', () => {
  it('Scenario: Fee 0 — one line of 0 and the total is the Haircut alone, 8,000 (8,000 + 0)', async () => {
    await homeServiceSettings(s, { b3: 0 });
    const res = await start(AUNG, home({ items: [{ service_id: services.HAIRCUT }] }));
    expect(res.status).toBe(201);
    const lines = await feeLines(res.body.sale.id);
    expect(lines.map((line) => [line.list_price_amount, line.unit_price_amount])).toStrictEqual([
      [0n, 0n],
    ]);
    expect((await saleOf(res.body.sale.id)).total_amount).toBe(8_000n);
  });

  it('Scenario: The setting rises to 7,000 after START — the line stays 6,000', async () => {
    const visit = await homeVisit(s, api, AUNG, 6000);
    await homeServiceSettings(s, { b3: 7000 });
    expect((await feeLines(visit.sale.id))[0]?.unit_price_amount).toBe(6_000n);
    const fresh = await start(AUNG, home());
    expect((await feeLines(fresh.body.sale.id))[0]?.unit_price_amount).toBe(7_000n);
    await homeServiceSettings(s, { b3: 6000 });
  });
});

// add-home-service-visits task 2.1 — the lock is `add-booking-visit-start`'s (its task 2.10); this only tests it on the line
// the walk-in's own START wrote. A failure here is reported to that change, not fixed here.
describe('The fee line of a HOME walk-in is under the lock (R7 · P4-RULE-04 · task 2.1)', () => {
  it('Scenario: Ko Aung removes the fee line — 422 transport_line_locked, the line stays, total 14,000', async () => {
    const res = await start(AUNG, home({ items: [{ service_id: services.HAIRCUT }] }));
    const saleId = res.body.sale.id as string;
    const [fee] = await feeLines(saleId);
    const removed = await api.post(AUNG, `/sales/${saleId}/items/${fee?.id}/remove`, {
      reason: 'Customer lives near',
    });
    expect([removed.status, removed.body.code]).toStrictEqual([
      422,
      ErrorCode.TRANSPORT_LINE_LOCKED,
    ]);
    expect((await feeLines(saleId))[0]?.removed_at).toBeNull();
    expect((await saleOf(saleId)).total_amount).toBe(14_000n);
  });

  it('Scenario: line_type 3 on POST /v1/sales/{id}/items — 400 validation on line_type', async () => {
    const visit = await homeVisit(s, api, AUNG);
    const res = await api.post(AUNG, `/sales/${visit.sale.id}/items`, { line_type: 3 });
    expect([res.status, res.body.code]).toStrictEqual([400, ErrorCode.VALIDATION]);
    expect(res.body.errors?.[0]?.field).toBe('line_type');
  });
});

// The unpaid block and the closed day are the walk-in's (P4-RULE-02 #4 / #5 · D-VIS-07). The day-closing row stays to the end
// of the file, so these two blocks are last.
describe('A HOME START takes the unpaid block and the day lock of a walk-in START (R9)', () => {
  it('Scenario: A COMPLETED, unpaid visit of Ko Min blocks a HOME START even without an address — 422 unpaid_visit_open with visit_id', async () => {
    const own = await api.start(MIN, [services.HAIRCUT]);
    await api.complete(MIN, own.id);
    const before = await counts();
    const res = await start(MIN, home({ home_address: '' }));
    expect([res.status, res.body.code]).toStrictEqual([422, ErrorCode.UNPAID_VISIT_OPEN]);
    expect(res.body.context).toStrictEqual({ visit_id: own.id });
    expect(await counts()).toStrictEqual(before);
  });

  it('Scenario: A STARTED shop walk-in does not block a HOME START — two STARTED visits', async () => {
    const shop = await api.start(HTET, [services.HAIRCUT]);
    const res = await start(HTET, home({ branch_id: branches.B1 }));
    expect(res.status).toBe(201);
    const open = await s.prisma.visits.count({
      where: { performed_by_employee_id: FIXTURE_IDS.employees.E006, status: VisitStatus.STARTED },
    });
    expect(open).toBeGreaterThanOrEqual(2);
    expect(shop.status).toBe(VisitStatus.STARTED);
  });

  it('Scenario: B3 is closed for 05/Oct — a HOME START without an address at 1:00 PM is 422 day_closed with correction_path reopen', async () => {
    await s.prisma.daily_closings.create({
      data: {
        id: randomUUID(),
        branch_id: branches.B3,
        business_date: new Date('2026-10-05T00:00:00Z'),
        status: DailyClosingStatus.CLOSED,
        counted_cash_amount: 0n,
        closed_at: new Date('2026-10-05T12:30:00+06:30'),
        closed_by_user_id: users.E002,
      },
    });
    at('13:00:00');
    const before = await counts();
    const res = await start(AUNG, home({ home_address: undefined }));
    expect([res.status, res.body.code]).toStrictEqual([422, ErrorCode.DAY_CLOSED]);
    expect(res.body.context).toMatchObject({ correction_path: 'reopen' });
    expect(await counts()).toStrictEqual(before);
  });
});
