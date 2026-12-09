import { ServiceStatus } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { type ConfigRows, configRows, idsOf } from './builders/config-warnings.js';
import {
  type CatalogueSnapshot,
  restoreCatalogue,
  snapshotCatalogue,
} from './helpers/catalogue-reset.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-booking-config-warnings tasks 2.2 · 2.3 (tests first) — P2.SVC.04 / 05 / 06 answer `service_inactive_with_bookings`
// with the BOOKED bookings that still hold the service (owner BW1 · BW2 · design D2 · D5 · API-DATA-10): from today's
// business date on, BOOKED only, by starts_at then id, never a customer member, no booking touched (D-BKG-19). Monday
// 05/Oct/2026 at 10:00 AM MMT; rows of design D9.
const { services, branches } = FIXTURE_IDS;
const NOW = '2026-10-05T10:00:00+06:30';
const CODE = 'service_inactive_with_bookings';
const ADMIN = 'E001';
const ZAW = 'E003';

let t: SeededApp;
let rows: ConfigRows;
let snapshot: CatalogueSnapshot;
const cookies: Record<string, string> = {};

beforeAll(async () => {
  t = await startSeededApp({ now: new Date(NOW) });
  snapshot = await snapshotCatalogue(t.prisma);
  rows = await configRows(t.prisma);
  for (const who of [ADMIN, ZAW] as const) cookies[who] = (await t.signIn(who)).cookie;
}, 60_000);
afterAll(() => t.close());
afterEach(async () => {
  await restoreCatalogue(t.prisma, snapshot);
});

const call = (
  method: 'get' | 'patch' | 'post' | 'put',
  who: string,
  path: string,
  body?: object,
) => {
  const request = t.http[method](`/api/v1${path}`).set('Cookie', cookies[who] ?? '');
  return method === 'get' ? request : request.send(body ?? {});
};
const detail = async (id: string) => (await call('get', ADMIN, `/services/${id}`)).body;
const edit = async (id: string, body: object) =>
  call('patch', ADMIN, `/services/${id}`, {
    ...body,
    expected_updated_at: (await detail(id)).updated_at,
  });
const bookings = () =>
  t.prisma.bookings.findMany({
    orderBy: { id: 'asc' },
    select: { id: true, status: true, starts_at: true, updated_at: true },
  });

describe('add-booking-config-warnings · services-pricing · A switch-off, an archive or an un-sell lists the bookings that still hold the service', () => {
  it('Scenario: Shave switched off at 10:00 AM — BW-LATE (9:00 AM, not started) and BK-PHYO', async () => {
    const before = await bookings();
    const res = await edit(services.SHAVE, { status: ServiceStatus.INACTIVE });
    expect(res.status).toBe(200);
    expect(res.body.warnings).toHaveLength(1);
    expect(res.body.warnings[0]).toMatchObject({ code: CODE, params: { count: 2 } });
    expect(idsOf(res.body.warnings[0])).toStrictEqual([rows.LATE, rows.PHYO]);
    expect(res.body.warnings[0].items[1]).toStrictEqual({
      booking_id: rows.PHYO,
      employee_id: FIXTURE_IDS.employees.E005,
      branch_id: branches.B3,
      starts_at: '2026-10-05T16:00:00+06:30',
      ends_at: '2026-10-05T16:45:00+06:30',
    });
    expect(await bookings()).toStrictEqual(before);
  });

  it('Scenario: No customer, phone, amount or note in a booking warning (owner BW5)', async () => {
    const res = await edit(services.SHAVE, { status: ServiceStatus.INACTIVE });
    const text = JSON.stringify(res.body.warnings);
    for (const member of ['customer', 'phone', 'amount', 'note', 'Ko Phyo', 'Ma Su']) {
      expect(text).not.toContain(member);
    }
  });

  it('Scenario: Haircut archived — the six bookings in order; BW-CXL (CANCELLED) is not listed', async () => {
    const res = await call('post', ADMIN, `/services/${services.HAIRCUT}/archive`);
    expect(res.status).toBe(200);
    expect(res.body.warnings[0]).toMatchObject({ code: CODE, params: { count: 6 } });
    expect(idsOf(res.body.warnings[0])).toStrictEqual([
      rows.SU,
      rows.PHYO,
      rows.B1,
      rows.B2,
      rows.D07,
      rows.HOME,
    ]);
    expect(idsOf(res.body.warnings[0])).not.toContain(rows.CXL);
  });

  it('Scenario: Nothing holds the service — Hair wash switched off answers no warning', async () => {
    const res = await edit(services.HAIR_WASH, { status: ServiceStatus.INACTIVE });
    expect(res.status).toBe(200);
    expect(res.body.warnings).toStrictEqual([]);
  });

  it('Scenario: Shave already off, and a repeated archive — no warning', async () => {
    expect((await edit(services.SHAVE, { status: ServiceStatus.INACTIVE })).status).toBe(200);
    const again = await edit(services.SHAVE, { status: ServiceStatus.INACTIVE });
    expect(again.body.warnings).toStrictEqual([]);
    expect(
      (await call('post', ADMIN, `/services/${services.HAIR_WASH}/archive`)).body.warnings,
    ).toStrictEqual([]);
    const repeat = await call('post', ADMIN, `/services/${services.HAIR_WASH}/archive`);
    expect(repeat.status).toBe(200);
    expect(repeat.body.warnings).toStrictEqual([]);
  });

  it('Scenario: Switched on again — no warning', async () => {
    expect((await edit(services.SHAVE, { status: ServiceStatus.INACTIVE })).status).toBe(200);
    const res = await edit(services.SHAVE, { status: ServiceStatus.ACTIVE });
    expect(res.body.warnings).toStrictEqual([]);
  });
});

describe('add-booking-config-warnings · services-pricing · The sale per branch (P2.SVC.06)', () => {
  const sale = (who: string, serviceId: string, branchId: string, minutes: number, sold: boolean) =>
    call('put', who, `/services/${serviceId}/branches`, {
      items: [{ branch_id: branchId, sold, duration_minutes: minutes }],
    });
  const minutesOf = async (serviceId: string, branchId: string) =>
    (
      await t.prisma.branch_services.findFirstOrThrow({
        where: { service_id: serviceId, branch_id: branchId },
      })
    ).duration_minutes;

  it('Scenario: Shave un-sold at B3 — the two B3 bookings of 05/Oct', async () => {
    const res = await sale(
      ADMIN,
      services.SHAVE,
      branches.B3,
      await minutesOf(services.SHAVE, branches.B3),
      false,
    );
    expect(res.status).toBe(200);
    expect(res.body.warnings[0]).toMatchObject({ code: CODE, params: { count: 2 } });
    expect(idsOf(res.body.warnings[0])).toStrictEqual([rows.LATE, rows.PHYO]);
  });

  it('Scenario: Haircut un-sold at B1 by Ko Zaw — only BW-B1', async () => {
    const res = await sale(
      ZAW,
      services.HAIRCUT,
      branches.B1,
      await minutesOf(services.HAIRCUT, branches.B1),
      false,
    );
    expect(res.status).toBe(200);
    expect(idsOf(res.body.warnings[0])).toStrictEqual([rows.B1]);
  });

  it('Scenario: An item already not sold, and a re-sell — no warning', async () => {
    const minutes = await minutesOf(services.SHAVE, branches.B3);
    expect((await sale(ADMIN, services.SHAVE, branches.B3, minutes, false)).status).toBe(200);
    const again = await sale(ADMIN, services.SHAVE, branches.B3, minutes, false);
    expect(again.body.warnings).toStrictEqual([]);
    const resell = await sale(ADMIN, services.SHAVE, branches.B3, minutes, true);
    expect(resell.body.warnings).toStrictEqual([]);
  });
});
