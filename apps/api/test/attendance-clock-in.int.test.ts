import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { type SeededApp, startSeededApp } from './helpers/seeded.js';
import {
  AT_THE_DOOR,
  B,
  type Caller,
  E,
  at,
  auditOf,
  clockIn,
  resetAttendance,
  shiftAt,
  tokenOf,
} from './helpers/attendance-clock.js';
import { storeSetting } from './helpers/settings.js';

// add-attendance-clock tasks 3.3 – 3.5 — the own clock-in, P5.ATT.02 (P5-RULE-13 / 14 · design D3 / D6): the
// check order, the position and the GPS limits, the stored record, LATE beyond the grace, the shift match, the
// natural replay and the 409. Monday 05/Oct/2026; Ko Aung's B3 shift is 9:00 AM – 9:00 PM.
type Body = Record<string, unknown>;
type Problem = { code: string; context?: Record<string, unknown>; errors?: { field: string }[] };
type Record_ = {
  id: string;
  employee: { id: string };
  business_date: string;
  clock_in_at: string;
  clock_out_at: string | null;
  method: number;
  shift: { id: string } | null;
  late_minutes: number;
  clock_in_latitude: number;
  clock_in_longitude: number;
  clock_in_distance_meters: number;
  device_label: string | null;
  exceptions: { exception_type: number; status: number; minutes: number | null }[];
  warnings: { code: string; params?: Record<string, unknown> }[];
};

let t: SeededApp;
let admin: Caller;
let aung: Caller;
let min: Caller;
let htet: Caller;
let thura: Caller;
let b3 = '';
let b2 = '';

const send = (caller: Caller, extra: Body = {}, token = b3) =>
  clockIn(t, caller, { qr_token: token, ...AT_THE_DOOR, ...extra });
const records = (who: keyof typeof E) =>
  t.prisma.attendance_records.findMany({ where: { employee_id: E[who] } });

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T08:55:00+06:30') });
  [admin, aung, min, htet, thura] = await Promise.all([
    t.signIn('E001'),
    t.signIn('E004'),
    t.signIn('E005'),
    t.signIn('E006'),
    t.signIn('E007'),
  ]);
  b3 = await tokenOf(t, B.B3, admin);
  b2 = await tokenOf(t, B.B2, admin);
  await t.prisma.user_sessions.updateMany({
    where: { id: aung.sessionId },
    data: { device_label: 'Android · Chrome' },
  });
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  await resetAttendance(t);
  await storeSetting(t, 'attendance.qr_required', true);
  await storeSetting(t, 'attendance.gps_required', true);
  await storeSetting(t, 'payroll.late_grace_minutes', 0);
  at(t, '2026-10-05T08:55:00');
  await shiftAt(t, 'E004', B.B3, '2026-10-05', '09:00', '21:00');
});

describe('add-attendance-clock · attendance · The check order of a clock-in (P5-RULE-13)', () => {
  it('manual-only mode comes before a bad token, and writes nothing', async () => {
    await storeSetting(t, 'attendance.qr_required', false);
    const res = await send(aung, {}, 'x'.repeat(43));
    expect(res.status).toBe(422);
    expect((res.body as Problem).code).toBe('manual_only_mode');
    expect(await records('E004')).toHaveLength(0);
  });

  it('nobody clocks in for a colleague: an extra employee_id is stripped', async () => {
    const res = await send(aung, { employee_id: E.E005 });
    expect(res.status).toBe(201);
    expect((res.body as Record_).employee.id).toBe(E.E004);
    expect(await records('E005')).toHaveLength(0);
  });

  it('an unknown token → qr_invalid; a token of the wrong length → 400', async () => {
    const unknown = await send(aung, {}, 'a'.repeat(43));
    expect(unknown.status).toBe(422);
    expect((unknown.body as Problem).code).toBe('qr_invalid');
    const short = await send(aung, {}, 'a'.repeat(42));
    expect(short.status).toBe(400);
    const long = await send(aung, {}, 'a'.repeat(65));
    expect(long.status).toBe(400);
    expect(await records('E004')).toHaveLength(0);
  });

  it('a replaced token → qr_revoked; one revoked with no replacement → qr_invalid (AC-S4)', async () => {
    const old = b3;
    const regenerated = await t.http
      .post(`/api/v1/branches/${B.B3}/attendance-qr`)
      .set('Cookie', admin.cookie)
      .send({});
    b3 = (regenerated.body as { active: { token: string } }).active.token;
    const replaced = await send(aung, {}, old);
    expect(replaced.status).toBe(422);
    expect((replaced.body as Problem).code).toBe('qr_revoked');
    await t.http
      .post(`/api/v1/branches/${B.B3}/attendance-qr/revoke`)
      .set('Cookie', admin.cookie)
      .send({});
    const none = await send(aung, {}, b3);
    expect(none.status).toBe(422);
    expect((none.body as Problem).code).toBe('qr_invalid');
    b3 = await tokenOf(t, B.B3, admin);
    expect(await records('E004')).toHaveLength(0);
  });

  it("Ko Htet (B1) scanning B3's code → not_assigned_to_branch", async () => {
    const res = await send(htet);
    expect(res.status).toBe(422);
    expect((res.body as Problem).code).toBe('not_assigned_to_branch');
  });

  it('no position → 400 on latitude, nothing stored', async () => {
    const res = await clockIn(t, aung, { qr_token: b3 });
    expect(res.status).toBe(400);
    expect((res.body as Problem).errors?.[0]?.field).toBe('latitude');
    expect(await records('E004')).toHaveLength(0);
  });

  it('a branch without coordinates → branch_location_missing, even with GPS off', async () => {
    await storeSetting(t, 'attendance.gps_required', false);
    await shiftAt(t, 'E007', B.B2, '2026-10-05', '09:00', '17:00');
    const res = await clockIn(t, thura, { qr_token: b2, ...AT_THE_DOOR });
    expect(res.status).toBe(422);
    expect((res.body as Problem).code).toBe('branch_location_missing');
  });
});

describe('add-attendance-clock · attendance · The distance and the GPS limits (AC-S2)', () => {
  it('at the door: 201 with the distance 44 stored', async () => {
    const res = await send(aung);
    expect(res.status).toBe(201);
    expect((res.body as Record_).clock_in_distance_meters).toBe(44);
  });

  it('too far: 240 m refuses with the radius and the branch, and writes nothing', async () => {
    const res = await send(aung, { latitude: 16.80216 });
    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({
      code: 'too_far',
      context: { distance_meters: 240, radius_meters: 100, branch_id: B.B3 },
    });
    expect(await records('E004')).toHaveLength(0);
  });

  it('on the radius line: 99.998 m is 100 and passes, 100.998 m is 101 and refuses', async () => {
    const inside = await send(aung, { latitude: 16.8008993 });
    expect(inside.status).toBe(201);
    expect((inside.body as Record_).clock_in_distance_meters).toBe(100);
    await resetAttendance(t);
    await shiftAt(t, 'E004', B.B3, '2026-10-05', '09:00', '21:00');
    const outside = await send(aung, { latitude: 16.8009083 });
    expect(outside.status).toBe(422);
    expect(outside.body).toMatchObject({ code: 'too_far', context: { distance_meters: 101 } });
  });

  it('not precise enough: 120 m accuracy against the limit 100', async () => {
    const res = await send(aung, { accuracy_meters: 120 });
    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({
      code: 'gps_inaccurate',
      context: { accuracy_meters: 120, max_meters: 100 },
    });
  });

  it('GPS not required: 240 m and 120 m accuracy still clock in, the distance stored', async () => {
    await storeSetting(t, 'attendance.gps_required', false);
    const res = await send(aung, { latitude: 16.80216, accuracy_meters: 120 });
    expect(res.status).toBe(201);
    expect((res.body as Record_).clock_in_distance_meters).toBe(240);
  });
});

describe('add-attendance-clock · attendance · The stored record and the shift match', () => {
  it('stores what P5-RULE-13 lists and answers it with its coordinates and no warning', async () => {
    const res = await send(aung);
    expect(res.status).toBe(201);
    const record = res.body as Record_;
    expect(record).toMatchObject({
      business_date: '2026-10-05',
      clock_in_at: '2026-10-05T08:55:00+06:30',
      clock_out_at: null,
      method: 1,
      clock_in_latitude: 16.8004,
      clock_in_longitude: 96.15,
      clock_in_distance_meters: 44,
      device_label: 'Android · Chrome',
      late_minutes: 0,
      warnings: [],
      exceptions: [],
    });
    expect(record.shift).not.toBeNull();
    const row = await t.prisma.attendance_records.findUniqueOrThrow({ where: { id: record.id } });
    expect(row.qr_token_id).not.toBeNull();
    expect(row.schedule_shift_id).toBe(record.shift?.id);
  });

  it("the phone's own clock is never read: a time member in the body is ignored", async () => {
    const res = await send(aung, { clock_in_at: '2026-10-05T11:00:00+06:30' });
    expect((res.body as Record_).clock_in_at).toBe('2026-10-05T08:55:00+06:30');
  });

  it('just after midnight the business date is the date of the clock-in', async () => {
    await shiftAt(t, 'E004', B.B3, '2026-10-06', '00:00', '02:00');
    at(t, '2026-10-06T00:01:00');
    const res = await send(aung);
    expect(res.status).toBe(201);
    expect((res.body as Record_).business_date).toBe('2026-10-06');
  });

  it('before the 120-minute window: no shift, no lateness, the warning no_shift_today', async () => {
    at(t, '2026-10-05T06:30:00');
    const res = await send(aung);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      shift: null,
      late_minutes: 0,
      warnings: [{ code: 'no_shift_today' }],
    });
  });

  it("11:30 PM matches the next date's 00:00 shift, the business date stays the 5th", async () => {
    await shiftAt(t, 'E004', B.B3, '2026-10-06', '00:00', '02:00');
    at(t, '2026-10-05T23:30:00');
    const res = await send(aung);
    expect(res.body).toMatchObject({ business_date: '2026-10-05', late_minutes: 0 });
    expect((res.body as Record_).shift).not.toBeNull();
  });

  it('two touching shifts, the first missed: Ko Min at 1:05 PM → the second shift, 5 minutes late (R1-14)', async () => {
    await shiftAt(t, 'E005', B.B3, '2026-10-05', '09:00', '13:00');
    await shiftAt(t, 'E005', B.B3, '2026-10-05', '13:00', '20:00');
    at(t, '2026-10-05T13:05:00');
    const res = await send(min);
    expect(res.status).toBe(201);
    const record = res.body as Record_;
    expect(record.late_minutes).toBe(5);
    const shift = await t.prisma.schedule_shifts.findUniqueOrThrow({
      where: { id: record.shift?.id ?? '' },
    });
    expect(shift.starts_at).toEqual(new Date('2026-10-05T13:00:00+06:30'));
  });
});

describe('add-attendance-clock · attendance · LATE beyond the grace (owner C8)', () => {
  const lateOf = (id: string) =>
    t.prisma.attendance_exceptions.findMany({ where: { attendance_record_id: id } });

  it('Ko Min 12 minutes late with no grace: one OPEN LATE exception and the late warning', async () => {
    await shiftAt(t, 'E005', B.B3, '2026-10-05', '10:00', '20:00');
    at(t, '2026-10-05T10:12:00');
    const res = await send(min);
    const record = res.body as Record_;
    expect(record.late_minutes).toBe(12);
    expect(record.warnings).toStrictEqual([{ code: 'late', params: { minutes: 12 } }]);
    const rows = await lateOf(record.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      exception_type: 1,
      status: 1,
      minutes: 12,
      branch_id: B.B3,
      employee_id: E.E005,
    });
    expect(rows[0]?.schedule_shift_id).toBe(record.shift?.id);
  });

  it.each([
    ['09:04:00', 4, false],
    ['09:10:00', 10, false],
    ['09:11:00', 11, true],
  ])('grace 10, Ko Aung at %s: %s minutes late, exception %s', async (time, minutes, exception) => {
    await storeSetting(t, 'payroll.late_grace_minutes', 10);
    at(t, `2026-10-05T${time}`);
    const res = await send(aung);
    const record = res.body as Record_;
    expect(record.late_minutes).toBe(minutes);
    expect(await lateOf(record.id)).toHaveLength(exception ? 1 : 0);
    expect(record.warnings).toStrictEqual(exception ? [{ code: 'late', params: { minutes } }] : []);
  });
});

describe('add-attendance-clock · attendance · A repeat within 120 seconds (API-IDEM-02)', () => {
  it('replays at 9:04:00, answers 409 at 9:04:01 with the record', async () => {
    at(t, '2026-10-05T09:02:00');
    const first = await send(aung);
    expect(first.status).toBe(201);
    const id = (first.body as Record_).id;
    at(t, '2026-10-05T09:04:00');
    const replay = await send(aung);
    expect(replay.status).toBe(200);
    expect(replay.headers['idempotent-replayed']).toBe('true');
    expect((replay.body as Record_).id).toBe(id);
    expect(await auditOf(t, replay)).toHaveLength(0);
    expect(await records('E004')).toHaveLength(1);
    at(t, '2026-10-05T09:04:01');
    const late = await send(aung);
    expect(late.status).toBe(409);
    expect(late.body).toMatchObject({ code: 'already_clocked_in', context: { record_id: id } });
  });

  it('two concurrent clock-ins of Ko Aung leave one record', async () => {
    const [one, two] = await Promise.all([send(aung), send(aung)]);
    expect([one.status, two.status].sort()).toStrictEqual([200, 201]);
    expect(await records('E004')).toHaveLength(1);
  });

  it("an open record of an earlier date never answers 409: Ko Min's Saturday record is closed", async () => {
    await shiftAt(t, 'E005', B.B3, '2026-10-05', '10:00', '20:00');
    await t.prisma.attendance_records.create({
      data: {
        id: '00000000-0000-7000-8000-0000000a0001',
        employee_id: E.E005,
        branch_id: B.B3,
        business_date: new Date('2026-10-03T00:00:00Z'),
        clock_in_at: new Date('2026-10-03T10:00:00+06:30'),
        method: 2,
        manual_reason: 1,
        entered_by_user_id: (
          await t.prisma.users.findFirstOrThrow({ where: { email: 'hnin@point.test' } })
        ).id,
      },
    });
    at(t, '2026-10-05T09:58:00');
    const res = await send(min);
    expect(res.status).toBe(201);
    const closed = await t.prisma.attendance_records.findUniqueOrThrow({
      where: { id: '00000000-0000-7000-8000-0000000a0001' },
    });
    expect(closed.clock_out_at).not.toBeNull();
    expect(closed.clock_out_source).toBe(3);
  });
});
