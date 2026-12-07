import { randomUUID } from 'node:crypto';

import { ScopeType } from '@point/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { DomainEvents } from '../src/common/events/domain-events.js';
import {
  AT_THE_DOOR,
  B,
  type Caller,
  E,
  at,
  clockIn,
  clockOut,
  resetAttendance,
  shiftAt,
  tokenOf,
} from './helpers/attendance-clock.js';
import { assignRole } from './helpers/roles.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-attendance-clock task 8.1 (spec "Clock events reach the employee and the attendance viewers only" ·
// P5-RULE-19 · API-RT-01 / 02 · owner RT-11 = B): `attendance.clocked` after commit for a clock-in (`in`), a
// clock-out (`out`) and an automatic close at a clock-in (`auto_out`), to the employee's `user:` room and the
// `user:` rooms of the `attendance.view` holders of the branch, never a `branch:` or the `company` room, nothing
// after a rollback or a replay. Monday 05/Oct/2026. The code `attendance.view` comes with add-attendance-records;
// until it is in the catalogue the test adds the row itself (and does nothing once it is there).
interface Collected {
  readonly rooms: readonly string[] | undefined;
  readonly payload: Record<string, unknown>;
}

let t: SeededApp;
let admin: Caller;
let min: Caller;
let tokens: Record<'B1' | 'B3', string>;
const userOf: Record<string, string> = {};
const events: Collected[] = [];

const AT_B1_DOOR = { latitude: 16.78, longitude: 96.16, accuracy_meters: 15 };
const inB3 = (caller: Caller) => clockIn(t, caller, { qr_token: tokens.B3, ...AT_THE_DOOR });
const recordOf = (who: keyof typeof E) =>
  t.prisma.attendance_records.findFirstOrThrow({
    where: { employee_id: E[who] },
    orderBy: { clock_in_at: 'desc' },
  });
/** Domain events run as background tasks after the commit: wait for `count` of them, at most a second. */
async function settle(count = 0): Promise<void> {
  for (let tries = 0; tries < 100 && events.length < count; tries += 1) {
    await new Promise((done) => setTimeout(done, 10));
  }
  // A moment more, so an event that must NOT come would have come.
  await new Promise((done) => setTimeout(done, 100));
}

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T08:58:00+06:30') });
  [admin, min] = await Promise.all([t.signIn('E001'), t.signIn('E005')]);
  tokens = { B1: await tokenOf(t, B.B1, admin), B3: await tokenOf(t, B.B3, admin) };
  for (const person of ['E001', 'E002', 'E003', 'E004', 'E005'] as const) {
    userOf[person] = (
      await t.prisma.employees.findUniqueOrThrow({
        where: { id: E[person] },
        select: { user_id: true },
      })
    ).user_id;
  }
  await t.prisma.permissions.upsert({
    where: { code: 'attendance.view' },
    create: { id: randomUUID(), code: 'attendance.view', module: 'attendance', action: 'view' },
    update: {},
  });
  // Ma Hnin holds it for B3, U Kyaw Zin at company scope, Ko Zaw for B1 only; Ko Aung does not.
  await assignRole(t.prisma, {
    name: 'Attendance viewer B3',
    employeeId: E.E002,
    codes: ['attendance.view'],
    scope: ScopeType.BRANCHES,
    branchIds: [B.B3],
  });
  await assignRole(t.prisma, {
    name: 'Attendance viewer company',
    employeeId: E.E001,
    codes: ['attendance.view'],
    scope: ScopeType.COMPANY,
  });
  await assignRole(t.prisma, {
    name: 'Attendance viewer B1',
    employeeId: E.E003,
    codes: ['attendance.view'],
    scope: ScopeType.BRANCHES,
    branchIds: [B.B1],
  });
  t.app.get(DomainEvents).on('attendance.clocked', (event) => {
    events.push({ rooms: event.rooms, payload: { ...event.payload } });
  });
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  events.length = 0;
  await resetAttendance(t);
  at(t, '2026-10-05T08:58:00');
});

const rooms = (...people: (keyof typeof E)[]) => people.map((who) => `user:${userOf[who]}`).sort();

describe('add-attendance-clock · attendance.clocked', () => {
  it('Scenario: Ko Min clocks in at B3 — his room, Ma Hnin and U Kyaw Zin; not Ko Aung, Ko Zaw or a branch room', async () => {
    at(t, '2026-10-05T10:12:00');
    const res = await inB3(min);
    expect(res.status).toBe(201);
    await settle(1);
    expect(events).toHaveLength(1);
    const [event] = events;
    expect([...(event?.rooms ?? [])].sort()).toStrictEqual(rooms('E005', 'E002', 'E001'));
    expect(event?.rooms?.[0]).toBe(`user:${userOf['E005']}`);
    expect(event?.rooms?.some((room) => room.startsWith('branch:') || room === 'company')).toBe(
      false,
    );
    expect(event?.payload).toStrictEqual({
      record_id: (await recordOf('E005')).id,
      employee_id: E.E005,
      branch_id: B.B3,
      action: 'in',
      at: '2026-10-05T10:12:00+06:30',
      actor_user_id: userOf['E005'],
    });
    expect(event?.payload).not.toHaveProperty('rooms');
  });

  it('Scenario: Ko Min clocks out — action out with the time of the clock-out', async () => {
    at(t, '2026-10-05T10:12:00');
    await inB3(min);
    at(t, '2026-10-05T18:30:00');
    const res = await clockOut(t, min, AT_THE_DOOR);
    expect(res.status).toBe(200);
    await settle(2);
    expect(events.map((event) => event.payload['action'])).toStrictEqual(['in', 'out']);
    expect(events[1]?.payload).toMatchObject({
      employee_id: E.E005,
      branch_id: B.B3,
      action: 'out',
      at: '2026-10-05T18:30:00+06:30',
      actor_user_id: userOf['E005'],
    });
    expect([...(events[1]?.rooms ?? [])].sort()).toStrictEqual(rooms('E005', 'E002', 'E001'));
  });

  it('Scenario: A clock-in at another branch closes the first — auto_out goes to the viewers of the CLOSED record’s branch', async () => {
    await shiftAt(t, 'E001', B.B1, '2026-10-05', '09:00', '13:00');
    at(t, '2026-10-05T08:58:00');
    await clockIn(t, admin, { qr_token: tokens.B1, ...AT_B1_DOOR });
    at(t, '2026-10-05T13:55:00');
    const res = await inB3(admin);
    expect(res.status).toBe(201);
    await settle(3);
    expect(events.map((event) => event.payload['action'])).toStrictEqual(['in', 'auto_out', 'in']);
    const [first, closed, second] = events;
    const b1 = await t.prisma.attendance_records.findFirstOrThrow({
      where: { employee_id: E.E001, branch_id: B.B1 },
    });
    expect(closed?.payload).toStrictEqual({
      record_id: b1.id,
      employee_id: E.E001,
      branch_id: B.B1,
      action: 'auto_out',
      at: '2026-10-05T13:00:00+06:30',
      actor_user_id: userOf['E001'],
    });
    // B1's viewers: Ko Zaw (B1) and U Kyaw Zin (company), the employee himself; not Ma Hnin (B3).
    expect([...(closed?.rooms ?? [])].sort()).toStrictEqual(rooms('E001', 'E003'));
    expect([...(first?.rooms ?? [])].sort()).toStrictEqual(rooms('E001', 'E003'));
    expect([...(second?.rooms ?? [])].sort()).toStrictEqual(rooms('E001', 'E002'));
    expect(second?.payload).toMatchObject({ branch_id: B.B3, action: 'in' });
  });

  it('Scenario: A refused clock-in is rolled back — no event', async () => {
    const res = await clockIn(t, min, {
      qr_token: tokens.B3,
      latitude: 16.80216,
      longitude: 96.15,
      accuracy_meters: 15,
    });
    expect(res.status).toBe(422);
    await settle();
    expect(events).toHaveLength(0);
  });

  it('Scenario: A repeat within 120 s answers the same record — one event only', async () => {
    expect((await inB3(min)).status).toBe(201);
    at(t, '2026-10-05T08:59:00');
    expect((await inB3(min)).status).toBe(200);
    await settle();
    expect(events).toHaveLength(1);
  });
});
