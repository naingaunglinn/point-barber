import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import {
  AT_THE_DOOR,
  B,
  type Caller,
  E,
  at,
  auditOf,
  clockIn,
  clockOut,
  resetAttendance,
  shiftAt,
  tokenOf,
} from './helpers/attendance-clock.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';
import { storeSetting } from './helpers/settings.js';

// add-attendance-clock tasks 4.1 and 4.5 — the own clock-out, P5.ATT.03 (P5-RULE-13 · design D5 · owner C10),
// EARLY_LEAVE beyond the grace (owner C8 · AC3 ★), and the location privacy of every clock audit row and
// error context (owner AC-S1 = A · CG-SEC-07). Monday 05/Oct/2026; Ko Aung works B3 9:00 AM – 9:00 PM.
type Rec = {
  id: string;
  clock_out_at: string | null;
  clock_out_source: number | null;
  clock_out_distance_meters: number | null;
  clock_out_latitude: number | null;
  early_leave_minutes: number;
  worked_minutes: number | null;
  warnings: { code: string; params?: Record<string, unknown> }[];
};

let t: SeededApp;
let admin: Caller;
let aung: Caller;
let min: Caller;
let b3 = '';

const TOO_FAR = { latitude: 16.80216, longitude: 96.15, accuracy_meters: 15 };
const out = (caller: Caller, extra: object = {}) =>
  clockOut(t, caller, { ...AT_THE_DOOR, ...extra });
const aungIn = () => clockIn(t, aung, { qr_token: b3, ...AT_THE_DOOR });
const open = (who: keyof typeof E) =>
  t.prisma.attendance_records.findMany({ where: { employee_id: E[who], clock_out_at: null } });

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T08:55:00+06:30') });
  [admin, aung, min] = await Promise.all([t.signIn('E001'), t.signIn('E004'), t.signIn('E005')]);
  b3 = await tokenOf(t, B.B3, admin);
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  await resetAttendance(t);
  await storeSetting(t, 'attendance.gps_required', true);
  await storeSetting(t, 'payroll.late_grace_minutes', 0);
  await t.prisma.branches.update({
    where: { id: B.B3 },
    data: { latitude: 16.8, longitude: 96.15 },
  });
  at(t, '2026-10-05T08:55:00');
  await shiftAt(t, 'E004', B.B3, '2026-10-05', '09:00', '21:00');
});

describe('add-attendance-clock · attendance · Clock-out is a button with the position, no QR', () => {
  it('end of the day: closes at 9:00 PM by the person, distance 44, 725 minutes worked', async () => {
    await aungIn();
    at(t, '2026-10-05T21:00:00');
    const res = await out(aung);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      clock_out_at: '2026-10-05T21:00:00+06:30',
      clock_out_source: 1,
      clock_out_distance_meters: 44,
      early_leave_minutes: 0,
      worked_minutes: 725,
      warnings: [],
    });
  });

  it('not clocked in → 409, and an open record of Saturday stays open', async () => {
    const none = await out(min);
    expect(none.status).toBe(409);
    expect(none.body).toMatchObject({ code: 'not_clocked_in' });
    const entered = await t.prisma.users.findFirstOrThrow({ where: { email: 'hnin@point.test' } });
    const saturday = await t.prisma.attendance_records.create({
      data: {
        id: '00000000-0000-7000-8000-0000000b0003',
        employee_id: E.E005,
        branch_id: B.B3,
        business_date: new Date('2026-10-03T00:00:00Z'),
        clock_in_at: new Date('2026-10-03T10:00:00+06:30'),
        method: 2,
        manual_reason: 1,
        entered_by_user_id: entered.id,
      },
    });
    at(t, '2026-10-05T09:00:00');
    const stale = await out(min);
    expect(stale.status).toBe(409);
    expect(stale.body).toMatchObject({ code: 'not_clocked_in' });
    const after = await t.prisma.attendance_records.findUniqueOrThrow({
      where: { id: saturday.id },
    });
    expect(after.clock_out_at).toBeNull();
  });

  it('a repeat at 9:01:30 PM answers the same record, clock_out_at stays 9:00 PM', async () => {
    await aungIn();
    at(t, '2026-10-05T21:00:00');
    const first = await out(aung);
    at(t, '2026-10-05T21:01:30');
    const again = await out(aung);
    expect(again.status).toBe(200);
    expect((again.body as Rec).id).toBe((first.body as Rec).id);
    expect((again.body as Rec).clock_out_at).toBe('2026-10-05T21:00:00+06:30');
    expect(await auditOf(t, again)).toHaveLength(0);
  });

  it('gone home with GPS required: 240 m at 9:30 PM → too_far, the record stays open', async () => {
    await aungIn();
    at(t, '2026-10-05T21:30:00');
    const res = await out(aung, TOO_FAR);
    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({ code: 'too_far', context: { distance_meters: 240 } });
    expect(await open('E004')).toHaveLength(1);
  });

  it('the branch lost its coordinates: stored with the position and no distance', async () => {
    await aungIn();
    await t.prisma.branches.update({
      where: { id: B.B3 },
      data: { latitude: null, longitude: null },
    });
    at(t, '2026-10-05T21:00:00');
    const res = await out(aung);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      clock_out_distance_meters: null,
      clock_out_latitude: 16.8004,
    });
  });

  it('a missing position → 400 and the record stays open', async () => {
    await aungIn();
    const res = await clockOut(t, aung, {});
    expect(res.status).toBe(400);
    expect(await open('E004')).toHaveLength(1);
  });
});

describe('add-attendance-clock · attendance · EARLY_LEAVE beyond the grace', () => {
  it('half an hour early with grace 0: 30 minutes, one EARLY_LEAVE exception and the warning', async () => {
    await aungIn();
    at(t, '2026-10-05T20:30:00');
    const res = await out(aung);
    const record = res.body as Rec;
    expect(record.early_leave_minutes).toBe(30);
    expect(record.warnings).toStrictEqual([{ code: 'early_leave', params: { minutes: 30 } }]);
    const rows = await t.prisma.attendance_exceptions.findMany({
      where: { attendance_record_id: record.id },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ exception_type: 2, status: 1, minutes: 30 });
  });

  it('inside a grace of 10: 8 minutes early, no exception, no warning', async () => {
    await storeSetting(t, 'payroll.late_grace_minutes', 10);
    await aungIn();
    at(t, '2026-10-05T20:52:00');
    const res = await out(aung);
    expect(res.body).toMatchObject({ early_leave_minutes: 8, warnings: [] });
    expect(await t.prisma.attendance_exceptions.count({ where: { employee_id: E.E004 } })).toBe(0);
  });
});

describe('add-attendance-clock · attendance · Location is never written to an audit row or an error', () => {
  const COORDINATE = /latitude|longitude/i;

  it('the clock-in and clock-out audit rows hold the distances and the accuracy, no coordinate', async () => {
    const inRes = await aungIn();
    at(t, '2026-10-05T20:30:00');
    const outRes = await out(aung);
    const rows = [...(await auditOf(t, inRes)), ...(await auditOf(t, outRes))];
    expect(rows.map((row) => row.action).sort()).toStrictEqual([
      'attendance.clock_in',
      'attendance.clock_out',
    ]);
    for (const row of rows) {
      expect(row.branch_id, row.action).toBe(B.B3);
      expect(JSON.stringify(row.after_data), row.action).not.toMatch(COORDINATE);
      expect(row.after_data).toMatchObject({ accuracy_meters: 15 });
    }
    expect(rows.find((row) => row.action === 'attendance.clock_in')?.after_data).toMatchObject({
      clock_in_distance_meters: 44,
    });
    expect(rows.find((row) => row.action === 'attendance.clock_out')?.after_data).toMatchObject({
      clock_out_distance_meters: 44,
    });
  });

  it('a refusal writes no audit row and its context holds no coordinate', async () => {
    const refused = await clockIn(t, aung, { qr_token: b3, ...TOO_FAR });
    expect(refused.status).toBe(422);
    expect(JSON.stringify(refused.body)).not.toMatch(COORDINATE);
    expect(await auditOf(t, refused)).toHaveLength(0);
    await aungIn();
    at(t, '2026-10-05T21:30:00');
    const outRefused = await out(aung, TOO_FAR);
    expect(JSON.stringify(outRefused.body)).not.toMatch(COORDINATE);
    const inaccurate = await out(aung, { accuracy_meters: 500 });
    expect(JSON.stringify(inaccurate.body)).not.toMatch(COORDINATE);
  });
});
