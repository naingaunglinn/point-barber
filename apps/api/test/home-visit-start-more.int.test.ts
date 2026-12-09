import { randomUUID } from 'node:crypto';

import {
  DailyClosingStatus,
  ErrorCode,
  LateEntryReason,
  LocationType,
  ProxyReason,
  SaleItemLineType,
  visitSchema,
} from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { Sales } from '../src/modules/sales/index.js';
import { homeAllowed, homePriceRow, homeServiceSettings } from './builders/home-service.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';
import { type WalkinHttp, walkinHttp } from './helpers/walkin-http.js';

// add-home-service-visits tasks 2.6 – 2.9 (tests first; the code expected to change is none for 2.6 and the performer
// passed to the HOME path for 2.9 — design D2 / D3) — visits spec "A HOME START is idempotent and writes its fee line
// once", "A late entry at the customer's home takes the fee current at the entry and the HOME prices of the service day"
// (owner HV-1 = A · D-VIS-13), "A HOME START recorded for another barber follows the performer's eligibility" (P4-RULE-22 ·
// API-IDEM-01 / 02 / 06). Monday 05/Oct/2026 at B3, 9:00 AM: the fee 6,000, Ko Aung's Haircut `home_allowed` from 2026-09-01.
const { branches, employees, services, users } = FIXTURE_IDS;
const ZIN = 'E001';
const AUNG = 'E004';
const HNIN = 'E002';
const ADDRESS = 'No. 7, Test Lane, Yangon';

let s: SeededApp;
let api: WalkinHttp;

beforeAll(async () => {
  s = await seededApp(new Date('2026-10-05T09:00:00+06:30'));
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
const start = (who: 'E001' | 'E002' | 'E004', body: object, key: string = randomUUID()) =>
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

describe('A HOME START is idempotent and writes its fee line once (R8 · API-IDEM-01 / 02 · P4-RULE-22)', () => {
  it('Scenario: The same key twice — 201 then 200 with one visit, one sale and one fee line', async () => {
    const key = randomUUID();
    const first = await start(AUNG, home(), key);
    const again = await start(AUNG, home(), key);
    expect([first.status, again.status]).toStrictEqual([201, 200]);
    expect(again.headers['idempotent-replayed']).toBe('true');
    expect(again.body.id).toBe(first.body.id);
    expect(await s.prisma.visits.count({ where: { client_request_id: key } })).toBe(1);
    expect(await s.prisma.sales.count({ where: { client_request_id: key } })).toBe(1);
    expect(await feeLines(first.body.sale.id)).toHaveLength(1);
  });

  it('Scenario: A retry with another address — 200 and the stored address', async () => {
    const key = randomUUID();
    const first = await start(AUNG, home(), key);
    const again = await start(AUNG, home({ home_address: 'No. 9, Other Lane' }), key);
    expect([first.status, again.status]).toStrictEqual([201, 200]);
    expect(visitSchema.parse(again.body).home_address).toBe(ADDRESS);
  });

  it('Scenario: Same key, another branch — 422 idempotency_mismatch and nothing is written for B1', async () => {
    const key = randomUUID();
    expect((await start(ZIN, home(), key)).status).toBe(201);
    const other = await start(ZIN, home({ branch_id: branches.B1 }), key);
    expect([other.status, other.body.code]).toStrictEqual([422, ErrorCode.IDEMPOTENCY_MISMATCH]);
    expect(await s.prisma.visits.count({ where: { client_request_id: key } })).toBe(1);
    expect(await s.prisma.visits.count({ where: { branch_id: branches.B1 } })).toBe(0);
  });

  it('Scenario: Two taps at once, two connections — one visit and one fee line; the loser is told to retry (409) or replays (200)', async () => {
    const key = randomUUID();
    const [a, b] = await Promise.all([start(AUNG, home(), key), start(AUNG, home(), key)]);
    const winner = a.status === 201 ? a : b;
    const loser = a.status === 201 ? b : a;
    expect(winner.status).toBe(201);
    // A key held by a running request answers 409 idempotency_in_progress without waiting; a late arrival replays.
    expect([200, 409]).toContain(loser.status);
    if (loser.status === 409) expect(loser.body.code).toBe(ErrorCode.IDEMPOTENCY_IN_PROGRESS);
    expect(await s.prisma.visits.count({ where: { client_request_id: key } })).toBe(1);
    expect(await feeLines(winner.body.sale.id)).toHaveLength(1);
  });
});

describe('A late entry at the customer’s home (R10 · HV-1 = A · D-VIS-13 · P4-RULE-13)', () => {
  const late = (extra: object = {}) =>
    home({
      late_entry: {
        reason: LateEntryReason.INTERNET_OUTAGE,
        started_at: '2026-10-04T15:00:00+06:30',
      },
      ...extra,
    });

  it('Scenario: Entered at 9:00 AM for 04/Oct 3:00 PM — the fee of the entry 6,000, Haircut 8,000 (the 05/Oct Home row of 12,000 is not used), subtotal 14,000, business date 2026-10-04', async () => {
    // The setting is 6,000 at the moment of the entry (it was 5,000 until 8:00 AM, and the entry does not read the history).
    const row = await homePriceRow(s, 'HAIRCUT', 12_000n, '2026-10-05');
    try {
      const res = await start(AUNG, late({ items: [{ service_id: services.HAIRCUT }] }));
      expect(res.status).toBe(201);
      const visit = visitSchema.parse(res.body);
      expect(visit.business_date).toBe('2026-10-04');
      expect((await feeLines(visit.sale.id))[0]?.unit_price_amount).toBe(6_000n);
      expect(visit.sale.items.map((item) => item.unit_price_amount)).toContain(8_000);
      expect((await saleOf(visit.sale.id)).subtotal_amount).toBe(14_000n);
    } finally {
      // hard-delete: CG-TEST-09 — puts the fixture prices back for the next test
      await s.prisma.service_prices.delete({ where: { id: row } });
    }
  });

  it('Scenario: The home_allowed row starts 05/Oct — a late entry for 04/Oct with a Haircut is 422 not_eligible, nothing written', async () => {
    await homeAllowed(s, 'E004', 'HAIRCUT', { from: '2026-10-05' });
    const before = await counts();
    const res = await start(AUNG, late({ items: [{ service_id: services.HAIRCUT }] }));
    expect([res.status, res.body.code]).toStrictEqual([422, ErrorCode.NOT_ELIGIBLE]);
    expect(await counts()).toStrictEqual(before);
    await homeAllowed(s, 'E004', 'HAIRCUT');
  });
});

describe('A HOME START recorded for another barber follows the performer’s eligibility (R11 · D2 · API-IDEM-06)', () => {
  const forBarber = (employee: string) =>
    home({
      performed_by_employee_id: employee,
      proxy_reason: ProxyReason.OTHER,
      items: [{ service_id: services.HAIRCUT }],
    });

  it('Scenario: Ma Hnin records for Ko Aung — 201, 14,000 (8,000 + 6,000), the Haircut is Ko Aung’s', async () => {
    const res = await start(HNIN, forBarber(employees.E004));
    expect(res.status).toBe(201);
    const visit = visitSchema.parse(res.body);
    expect(visit.performed_by.id).toBe(employees.E004);
    expect((await saleOf(visit.sale.id)).total_amount).toBe(14_000n);
  });

  it('Scenario: Ma Hnin records for Ko Min, who has no home_allowed row — 422 not_eligible, 0 rows', async () => {
    const before = await counts();
    const res = await start(HNIN, forBarber(employees.E005));
    expect([res.status, res.body.code]).toStrictEqual([422, ErrorCode.NOT_ELIGIBLE]);
    expect(await counts()).toStrictEqual(before);
  });

  it('Scenario: A fault after the fee insert leaves no visit, no sale and no line', async () => {
    const before = await counts();
    const spy = vi
      .spyOn(s.app.get(Sales), 'addServiceLines')
      .mockRejectedValueOnce(new Error('injected after the fee insert'));
    const res = await start(AUNG, home({ items: [{ service_id: services.HAIRCUT }] }));
    spy.mockRestore();
    expect(res.status).toBe(500);
    expect(await counts()).toStrictEqual(before);
  });
});

// The closed 04/Oct stays to the end of the file, so this block is last.
describe('A late entry for a closed day (R10 · P4-RULE-02 #4)', () => {
  it('Scenario: 04/Oct is closed — 422 day_closed, nothing written', async () => {
    await s.prisma.daily_closings.create({
      data: {
        id: randomUUID(),
        branch_id: branches.B3,
        business_date: new Date('2026-10-04T00:00:00Z'),
        status: DailyClosingStatus.CLOSED,
        counted_cash_amount: 0n,
        closed_at: new Date('2026-10-04T21:05:00+06:30'),
        closed_by_user_id: users.E002,
      },
    });
    const before = await counts();
    const res = await start(
      AUNG,
      home({
        late_entry: {
          reason: LateEntryReason.INTERNET_OUTAGE,
          started_at: '2026-10-04T15:00:00+06:30',
        },
      }),
    );
    expect([res.status, res.body.code]).toStrictEqual([422, ErrorCode.DAY_CLOSED]);
    expect(await counts()).toStrictEqual(before);
  });
});
