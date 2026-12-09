import { AttendanceExceptionStatus, AttendanceExceptionType } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { attendanceRecord } from './builders/attendance.js';
import { exceptionRow } from './builders/attendance-manager.js';
import {
  B,
  type Caller,
  E,
  at,
  auditOf,
  resetAttendance,
  shiftAt,
} from './helpers/attendance-clock.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';
import { storeSetting } from './helpers/settings.js';

// add-attendance-records tasks 3.4 and 3.5 — P5.ATR.05 (a correction changes times only, with a reason) and P5.ATR.06
// (a wrong record is voided, never deleted): P5-RULE-15 · D-ATT-05 · owner AR-S2 = A · AR4 ★ · design D2 / D4.
// Ma Hnin (Manager · B3) writes. Monday 05/Oct/2026, 10:30 AM, the grace 0.
const { users } = FIXTURE_IDS;
const REASON = 'Schedule / attendance changed';
let t: SeededApp;
let hnin: Caller;

const T = (time: string, date = '2026-10-05') => `${date}T${time}:00+06:30`;
const fix = (id: string, body: object) =>
  t.http.patch(`/api/v1/attendance/records/${id}`).set('Cookie', hnin.cookie).send(body);
const voidIt = (id: string, body: object) =>
  t.http.post(`/api/v1/attendance/records/${id}/void`).set('Cookie', hnin.cookie).send(body);
const stamp = async (id: string) =>
  (await t.prisma.attendance_records.findUniqueOrThrow({ where: { id } })).updated_at.toISOString();
const exceptionsOf = (who: keyof typeof E) =>
  t.prisma.attendance_exceptions.findMany({
    where: { employee_id: E[who] },
    orderBy: [{ detected_at: 'asc' }, { id: 'asc' }],
  });

/** A record that stored `shift` as its matched shift, as an entry or a clock-in would have. */
async function recordOn(who: keyof typeof E, shift: string, inAt: string, outAt?: string) {
  const id = await attendanceRecord(t.prisma, {
    who,
    branch: B.B3,
    in: inAt,
    ...(outAt === undefined ? {} : { out: outAt }),
  });
  await t.prisma.attendance_records.update({ where: { id }, data: { schedule_shift_id: shift } });
  return id;
}

beforeAll(async () => {
  t = await startSeededApp({ now: new Date(T('10:30')) });
  hnin = await t.signIn('E002');
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  at(t, '2026-10-05T10:30:00');
  await resetAttendance(t);
  await storeSetting(t, 'payroll.late_grace_minutes', 0);
});

describe('add-attendance-records · attendance · a correction changes times only, with a reason', () => {
  it("Scenario: A late start corrected — Ko Aung's 03/Oct 9:00 AM becomes 9:20 AM: late 20, one OPEN LATE, audit before / after", async () => {
    const shift = await shiftAt(t, 'E004', B.B3, '2026-10-03', '09:00', '21:00');
    const id = await recordOn('E004', shift, T('09:00', '2026-10-03'), T('21:00', '2026-10-03'));
    const res = await fix(id, {
      clock_in_at: T('09:20', '2026-10-03'),
      correction_reason: 'Arrived 9:20 per the shop log',
      expected_updated_at: await stamp(id),
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      late_minutes: 20,
      correction_reason: 'Arrived 9:20 per the shop log',
      corrected_by: { user_id: users.E002 },
    });
    expect(
      (await exceptionsOf('E004')).map((row) => [row.exception_type, row.minutes, row.status]),
    ).toStrictEqual([[AttendanceExceptionType.LATE, 20, AttendanceExceptionStatus.OPEN]]);
    const [audit] = await auditOf(t, res);
    expect(audit).toMatchObject({
      action: 'attendance.correct',
      branch_id: B.B3,
      reason: 'Arrived 9:20 per the shop log',
    });
    expect(audit?.before_data).toMatchObject({ clock_in_at: T('09:00', '2026-10-03') });
    expect(audit?.after_data).toMatchObject({ clock_in_at: T('09:20', '2026-10-03') });
  });

  it("Scenario: Lateness corrected away — Ko Min's 10:12 AM to 10:00 AM voids the LATE with the P5-RULE-14 text", async () => {
    const shift = await shiftAt(t, 'E005', B.B3, '2026-10-05', '10:00', '20:00');
    const id = await recordOn('E005', shift, T('10:12'));
    await exceptionRow(t.prisma, {
      who: 'E005',
      branch: B.B3,
      date: '2026-10-05',
      type: AttendanceExceptionType.LATE,
      minutes: 12,
      shiftId: shift,
      recordId: id,
    });
    await t.prisma.attendance_records.update({ where: { id }, data: { late_minutes: 12 } });
    const res = await fix(id, {
      clock_in_at: T('10:00'),
      correction_reason: 'Door log',
      expected_updated_at: await stamp(id),
    });
    expect(res.status).toBe(200);
    expect(res.body.late_minutes).toBe(0);
    expect(await exceptionsOf('E005')).toMatchObject([
      { status: 0, resolution_reason: REASON, resolved_by_user_id: users.E002 },
    ]);
  });

  it('the updated_at read from the record, with its milliseconds, is accepted as expected_updated_at (as the roster grid fix of Schedule Roster case 30)', async () => {
    const id = await attendanceRecord(t.prisma, {
      who: 'E004',
      branch: B.B3,
      in: T('09:00'),
      out: T('10:00'),
    });
    await t.prisma.attendance_records.update({
      where: { id },
      data: { updated_at: new Date('2026-10-05T04:30:00.456Z') },
    });
    const read = await t.http.get(`/api/v1/attendance/records/${id}`).set('Cookie', hnin.cookie);
    expect([read.status, read.body.updated_at]).toStrictEqual([
      200,
      '2026-10-05T11:00:00.456+06:30',
    ]);
    const res = await fix(id, {
      clock_in_at: T('09:10'),
      correction_reason: 'Door log',
      expected_updated_at: read.body.updated_at,
    });
    expect(res.status).toBe(200);
  });

  it('Scenario: Someone else saved first — a stale expected_updated_at is 409 conflict and nothing changes', async () => {
    const id = await attendanceRecord(t.prisma, {
      who: 'E004',
      branch: B.B3,
      in: T('09:00'),
      out: T('10:00'),
    });
    const stale = new Date(
      (
        await t.prisma.attendance_records.findUniqueOrThrow({ where: { id } })
      ).updated_at.getTime() - 1000,
    ).toISOString();
    const res = await fix(id, {
      clock_in_at: T('09:10'),
      correction_reason: 'Door log',
      expected_updated_at: stale,
    });
    expect([res.status, res.body.code]).toStrictEqual([409, 'conflict']);
    expect(
      (await t.prisma.attendance_records.findUniqueOrThrow({ where: { id } })).corrected_at,
    ).toBeNull();
  });

  it('Scenario: Nothing to change — 200, the record unchanged and no audit row', async () => {
    const id = await attendanceRecord(t.prisma, {
      who: 'E004',
      branch: B.B3,
      in: T('09:00'),
      out: T('10:00'),
    });
    const before = await stamp(id);
    const res = await fix(id, {
      clock_in_at: T('09:00'),
      correction_reason: 'Same',
      expected_updated_at: before,
    });
    expect(res.status).toBe(200);
    expect(await auditOf(t, res)).toHaveLength(0);
    expect(await stamp(id)).toBe(before);
  });

  it('a voided record is 422 record_voided; a blank reason is 400 reason_required', async () => {
    const voided = await attendanceRecord(t.prisma, {
      who: 'E004',
      branch: B.B3,
      in: T('09:00'),
      out: T('10:00'),
      voided: true,
    });
    const refused = await fix(voided, {
      clock_in_at: T('09:10'),
      correction_reason: 'Door log',
      expected_updated_at: await stamp(voided),
    });
    expect([refused.status, refused.body.code]).toStrictEqual([422, 'record_voided']);
    const blank = await fix(voided, {
      clock_in_at: T('09:10'),
      correction_reason: '  ',
      expected_updated_at: await stamp(voided),
    });
    expect([blank.status, blank.body.code]).toStrictEqual([400, 'reason_required']);
  });

  it('Scenario: Closing through a correction — an open record with clock_out_at is 409 invalid_transition and stays open (AR-S2 = A)', async () => {
    const id = await attendanceRecord(t.prisma, { who: 'E005', branch: B.B3, in: T('10:05') });
    const res = await fix(id, {
      clock_out_at: T('10:20'),
      correction_reason: 'Left',
      expected_updated_at: await stamp(id),
    });
    expect([res.status, res.body.code]).toStrictEqual([409, 'invalid_transition']);
    expect(
      (await t.prisma.attendance_records.findUniqueOrThrow({ where: { id } })).clock_out_at,
    ).toBeNull();
  });

  it('a correction over another record of the employee is 409 attendance_overlap; a time in the future is 422', async () => {
    await attendanceRecord(t.prisma, {
      who: 'E004',
      branch: B.B3,
      in: T('08:00'),
      out: T('09:00'),
    });
    const id = await attendanceRecord(t.prisma, {
      who: 'E004',
      branch: B.B3,
      in: T('09:30'),
      out: T('10:00'),
    });
    const overlap = await fix(id, {
      clock_in_at: T('08:30'),
      correction_reason: 'Door log',
      expected_updated_at: await stamp(id),
    });
    expect([overlap.status, overlap.body.code]).toStrictEqual([409, 'attendance_overlap']);
    const future = await fix(id, {
      clock_out_at: T('11:00'),
      correction_reason: 'Door log',
      expected_updated_at: await stamp(id),
    });
    expect([future.status, future.body.code]).toStrictEqual([422, 'clock_time_invalid']);
  });
});

describe('add-attendance-records · attendance · a wrong record is voided, never deleted', () => {
  it("Scenario: Entered for the wrong barber — Ko Min's record is voided, his LATE is VOID, he can enter again", async () => {
    const shift = await shiftAt(t, 'E005', B.B3, '2026-10-05', '10:00', '20:00');
    const id = await recordOn('E005', shift, T('10:05'));
    await exceptionRow(t.prisma, {
      who: 'E005',
      branch: B.B3,
      date: '2026-10-05',
      type: AttendanceExceptionType.LATE,
      minutes: 5,
      shiftId: shift,
      recordId: id,
    });
    at(t, '2026-10-05T10:40:00');
    const res = await voidIt(id, { void_reason: 'Wrong person — was Ko Aung' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      voided_at: T('10:40'),
      voided_by: { user_id: users.E002 },
      void_reason: 'Wrong person — was Ko Aung',
    });
    expect(await exceptionsOf('E005')).toMatchObject([
      { status: 0, resolution_reason: REASON, resolved_by_user_id: users.E002 },
    ]);
    const [audit] = await auditOf(t, res);
    expect(audit).toMatchObject({
      action: 'attendance.void',
      branch_id: B.B3,
      reason: 'Wrong person — was Ko Aung',
      actor_user_id: users.E002,
    });
    at(t, '2026-10-05T10:45:00');
    const again = await t.http
      .post('/api/v1/attendance/records')
      .set('Cookie', hnin.cookie)
      .send({ employee_id: E.E005, branch_id: B.B3, clock_in_at: T('10:45'), manual_reason: 1 });
    expect(again.status).toBe(201);
  });

  it('every non-void exception of the record becomes VOID, a resolved one too (AR4 ★)', async () => {
    const shift = await shiftAt(t, 'E005', B.B3, '2026-10-05', '10:00', '20:00');
    const id = await recordOn('E005', shift, T('10:05'));
    await exceptionRow(t.prisma, {
      who: 'E005',
      branch: B.B3,
      date: '2026-10-05',
      type: AttendanceExceptionType.LATE,
      status: AttendanceExceptionStatus.CONFIRMED,
      minutes: 5,
      shiftId: shift,
      recordId: id,
    });
    await voidIt(id, { void_reason: 'Duplicate' });
    expect((await exceptionsOf('E005')).map((row) => row.status)).toStrictEqual([0]);
  });

  it("Scenario: The day becomes absent again — voiding Ko Aung's only 03/Oct record makes a new OPEN ABSENT", async () => {
    const shift = await shiftAt(t, 'E004', B.B3, '2026-10-03', '09:00', '21:00');
    const id = await recordOn('E004', shift, T('09:00', '2026-10-03'), T('21:00', '2026-10-03'));
    const res = await voidIt(id, { void_reason: 'Wrong day' });
    expect(res.status).toBe(200);
    expect(
      (await exceptionsOf('E004')).map((row) => [
        row.exception_type,
        row.schedule_shift_id,
        row.status,
      ]),
    ).toStrictEqual([[AttendanceExceptionType.ABSENT, shift, AttendanceExceptionStatus.OPEN]]);
  });

  it('Scenario: Twice — 200 and voided_at stays; a blank reason is 400', async () => {
    const id = await attendanceRecord(t.prisma, { who: 'E004', branch: B.B3, in: T('09:00') });
    at(t, '2026-10-05T10:40:00');
    await voidIt(id, { void_reason: 'Wrong day' });
    at(t, '2026-10-05T10:50:00');
    const again = await voidIt(id, { void_reason: 'Wrong day' });
    expect(again.status).toBe(200);
    expect(again.body.voided_at).toBe(T('10:40'));
    expect(await auditOf(t, again)).toHaveLength(0);
    const other = await attendanceRecord(t.prisma, { who: 'E005', branch: B.B3, in: T('10:05') });
    const blank = await voidIt(other, { void_reason: ' ' });
    expect([blank.status, blank.body.code]).toStrictEqual([400, 'reason_required']);
  });
});
