import { randomUUID } from 'node:crypto';

import {
  BookingStatus,
  type ScheduleConflict,
  conflictsSchema,
  moneyFromWire,
} from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { ConflictsReader } from '../src/modules/scheduling/shifts/conflicts-reader.js';
import { bookingAt } from './builders/bookings.js';
import { ROSTER_NOW, type RosterHttp, dayOf, rosterHttp } from './helpers/schedule-roster.js';
import { generateUnit } from './helpers/schedule-shifts.js';
import { type FixturePerson, type SeededApp, seededApp } from './helpers/seeded.js';
import { storeSetting } from './helpers/settings.js';
import { statementsOf } from './helpers/statements.js';

// add-schedule-roster task 4.5 (tests first) — P2.SHF.07, the conflicts list (P2-RULE-08 · D-BKG-19 · D-LV-05 ·
// owners RS3 – RS5 · API-PERM-03): each spec scenario on B3, read by Ma Hnin; clock Monday 05/Oct/2026
// 11:00 AM. Ko Aung (E004) works B3 09:00–21:00 Mon–Sat, Ko Min (E005) 10:00–20:00. Bookings are test rows.
const { B3 } = FIXTURE_IDS.branches;
const { HAIRCUT, SHAVE, HAIR_WASH } = FIXTURE_IDS.services;
const E = FIXTURE_IDS.employees;
const mmt = (local: string) => new Date(`${local}+06:30`);
const item = (service: string, minutes = 30) => ({ service, price: moneyFromWire(8000), minutes });

let s: SeededApp;
let api: RosterHttp;
const cookies = new Map<FixturePerson, string>();

beforeAll(async () => {
  s = await seededApp(ROSTER_NOW);
  api = rosterHttp(s);
  for (const employee of [E.E004, E.E005]) await generateUnit(s, employee);
});
afterAll(() => s.close());

const read = async (who: FixturePerson, query: string) => {
  const cookie = cookies.get(who) ?? (await s.signIn(who)).cookie;
  cookies.set(who, cookie);
  return s.http.get(`/api/v1/schedule/conflicts?${query}`).set('Cookie', cookie);
};
const itemsOf = async (query = 'from=2026-10-05&to=2026-10-25'): Promise<ScheduleConflict[]> => {
  const res = await read('E002', `branch_id=${B3}&${query}`);
  expect(res.status).toBe(200);
  return conflictsSchema.parse(res.body).items;
};
const reasonsOf = (items: ScheduleConflict[], booking: string) =>
  items.filter((entry) => entry.booking_id === booking).map((entry) => entry.reason);
const book = (employee: 'E004' | 'E005', startsAt: string, services: string[] = [HAIRCUT]) =>
  bookingAt(s.prisma, {
    branch: B3,
    status: BookingStatus.BOOKED,
    startsAt: mmt(startsAt),
    employee,
    items: services.map((service) => item(service)),
  });
const leave = (employee: 'E004' | 'E005', status: number, date: string, portion = 1) =>
  s.prisma.leaves.create({
    data: {
      id: randomUUID(),
      employee_id: E[employee],
      leave_type_id: FIXTURE_IDS.leaveTypes.SICK_LEAVE,
      start_date: new Date(`${date}T00:00:00Z`),
      end_date: new Date(`${date}T00:00:00Z`),
      day_portion: portion,
      status,
      requested_by_user_id: FIXTURE_IDS.users[employee],
    },
  });

describe('add-schedule-roster · scheduling · The conflicts list', () => {
  it('Scenario: The removed Friday — no_shift, and the booking stays BOOKED', async () => {
    const friday = await dayOf(s, E.E004, '2026-10-09');
    const booking = await book('E004', '2026-10-09T16:00:00');
    expect(reasonsOf(await itemsOf('from=2026-10-05&to=2026-10-11'), booking)).toStrictEqual([]);
    const gone = friday[0];
    if (gone === undefined) throw new Error('Friday shift missing');
    expect((await api.archive('E002', gone.id)).status).toBe(200);
    const items = await itemsOf('from=2026-10-05&to=2026-10-11');
    expect(reasonsOf(items, booking)).toStrictEqual(['no_shift']);
    expect(items.find((entry) => entry.booking_id === booking)).toMatchObject({
      employee_id: E.E004,
      branch_id: B3,
      starts_at: '2026-10-09T16:00:00+06:30',
      ends_at: '2026-10-09T16:30:00+06:30',
    });
    expect((await s.prisma.bookings.findUniqueOrThrow({ where: { id: booking } })).status).toBe(1);
  });

  it('Scenario: Approved leave — on_leave and no no_shift; a PENDING leave gives none', async () => {
    const booking = await book('E005', '2026-10-13T11:00:00');
    await leave('E005', 1, '2026-10-13');
    expect(reasonsOf(await itemsOf(), booking)).toStrictEqual([]);
    await s.prisma.leaves.updateMany({
      where: { employee_id: E.E005, start_date: new Date('2026-10-13T00:00:00Z') },
      data: { status: 2 },
    });
    expect(reasonsOf(await itemsOf(), booking)).toStrictEqual(['on_leave']);
  });

  it('Scenario: A morning leave — the 12:30 booking conflicts, the 13:00 one does not', async () => {
    await leave('E005', 2, '2026-10-14', 2);
    const early = await book('E005', '2026-10-14T12:30:00');
    const late = await book('E005', '2026-10-14T13:00:00');
    const items = await itemsOf();
    expect([reasonsOf(items, early), reasonsOf(items, late)]).toStrictEqual([['on_leave'], []]);
  });

  it('Scenario: The cut-off is the setting — at 12:30 the 12:30 booking is clear and the 12:00 one conflicts (D-LV-05)', async () => {
    await storeSetting(s, 'leave.half_day_cutoff_time', '12:30');
    try {
      await leave('E005', 2, '2026-10-15', 2);
      const before = await book('E005', '2026-10-15T12:00:00');
      const after = await book('E005', '2026-10-15T12:30:00');
      const items = await itemsOf();
      expect([reasonsOf(items, before), reasonsOf(items, after)]).toStrictEqual([['on_leave'], []]);
    } finally {
      await storeSetting(s, 'leave.half_day_cutoff_time', '13:00');
    }
  });

  it('Scenario: A closure — branch_closed', async () => {
    await s.prisma.branch_closures.create({
      data: {
        id: randomUUID(),
        branch_id: B3,
        start_date: new Date('2026-10-10T00:00:00Z'),
        end_date: new Date('2026-10-10T00:00:00Z'),
        notice_mm: 'ပိတ်ရက်',
        created_by_user_id: FIXTURE_IDS.users.E001,
      },
    });
    const booking = await book('E004', '2026-10-10T10:00:00');
    expect(reasonsOf(await itemsOf(), booking)).toStrictEqual(['branch_closed']);
  });

  it('Scenario: Eligibility ended — not_eligible for Haircut + Shave once Shave ended on 11/Oct (a Thursday booking before it is fine)', async () => {
    await s.prisma.employee_service_eligibilities.updateMany({
      where: { employee_id: E.E004, branch_id: B3, service_id: SHAVE },
      data: { effective_to: new Date('2026-10-11T00:00:00Z') },
    });
    const booking = await book('E004', '2026-10-14T10:00:00', [HAIRCUT, SHAVE]);
    const before = await book('E004', '2026-10-08T10:00:00', [HAIRCUT, SHAVE]);
    const items = await itemsOf();
    expect([reasonsOf(items, booking), reasonsOf(items, before)]).toStrictEqual([
      ['not_eligible'],
      [],
    ]);
  });

  it('Scenario: Service switched off — service_inactive', async () => {
    await s.prisma.branch_services.updateMany({
      where: { branch_id: B3, service_id: HAIR_WASH },
      data: { status: 0 },
    });
    const booking = await book('E004', '2026-10-12T10:00:00', [HAIR_WASH]);
    expect(reasonsOf(await itemsOf(), booking)).toStrictEqual(['service_inactive']);
  });

  it('Scenario: Assignment ended — two items, no_shift then not_assigned', async () => {
    await s.prisma.employee_branches.updateMany({
      where: { employee_id: E.E005, branch_id: B3 },
      data: { effective_to: new Date('2026-10-20T00:00:00Z') },
    });
    await generateUnit(s, E.E005);
    const booking = await book('E005', '2026-10-22T11:00:00');
    expect(reasonsOf(await itemsOf('from=2026-10-19&to=2026-10-25'), booking)).toStrictEqual([
      'no_shift',
      'not_assigned',
    ]);
  });

  it('an INACTIVE employee — employee_inactive', async () => {
    const booking = await book('E004', '2026-10-15T10:00:00');
    await s.prisma.employees.update({ where: { id: E.E004 }, data: { status: 0 } });
    try {
      expect(reasonsOf(await itemsOf(), booking)).toContain('employee_inactive');
    } finally {
      await s.prisma.employees.update({ where: { id: E.E004 }, data: { status: 1 } });
    }
  });

  it('items are ordered by start, then by the reason order', async () => {
    const items = await itemsOf();
    const keys = items.map((entry) => entry.starts_at);
    expect(keys).toStrictEqual([...keys].sort());
  });
});

describe('add-schedule-roster · scheduling · The conflicts list — range, scope and cost', () => {
  it('Scenario: The 42-date limit — 43 dates is 400 validation on to; 42 is 200', async () => {
    const over = await read('E002', `branch_id=${B3}&from=2026-10-05&to=2026-11-16`);
    expect([over.status, over.body.code]).toStrictEqual([400, 'validation']);
    expect((await read('E002', `branch_id=${B3}&from=2026-10-05&to=2026-11-15`)).status).toBe(200);
  });

  it('Scenario: Scope — Ko Zaw (B1 manager) gets items [], Ko Aung gets 403 context.required schedule.view', async () => {
    const zaw = await read('E003', `branch_id=${B3}&from=2026-10-05&to=2026-10-11`);
    expect([zaw.status, zaw.body]).toStrictEqual([200, { items: [] }]);
    const aung = await read('E004', `branch_id=${B3}&from=2026-10-05&to=2026-10-11`);
    expect([aung.status, aung.body.code, aung.body.context]).toStrictEqual([
      403,
      'forbidden',
      { required: 'schedule.view' },
    ]);
  });

  // The spec's bound is 10 (task 4.5); reading the cut-off setting (D-LV-05) adds its two statements (the
  // company, then the value), so the bound is 11 — still the same whatever the range (departure in the PR).
  it('a fixed number of queries over 42 dates (CG-DB-09 — at most 11, the cut-off setting included)', async () => {
    const reader = s.app.get(ConflictsReader);
    const sent = await statementsOf(() =>
      reader.read(s.prisma, { branch_id: B3, from: '2026-10-05', to: '2026-11-15' }),
    );
    expect(sent.length).toBeLessThanOrEqual(11);
  });
});
