import { AttendanceExceptionStatus, AttendanceExceptionType, ScopeType } from '@point/shared';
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
import { assignRole } from './helpers/roles.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';
import { storeSetting } from './helpers/settings.js';

// add-attendance-records tasks 3.2 and 3.3 — P5.ATR.03 (a manager enters a day by hand) and P5.ATR.04 (a forgotten
// clock-out is closed by hand): P5-RULE-15 · D-ATT-06 · design D2 / D3. Ma Hnin (Manager · B3) writes; Ko Min works B3
// 10:00 AM – 8:00 PM. Monday 05/Oct/2026, 10:30 AM, the grace 0.
const { users } = FIXTURE_IDS;
let t: SeededApp;
let hnin: Caller;
let zaw: Caller;

const T = (time: string, date = '2026-10-05') => `${date}T${time}:00+06:30`;
const enter = (caller: Caller, body: object) =>
  t.http.post('/api/v1/attendance/records').set('Cookie', caller.cookie).send(body);
const closeBy = (caller: Caller, id: string, body: object) =>
  t.http.post(`/api/v1/attendance/records/${id}/clock-out`).set('Cookie', caller.cookie).send(body);
const minPhone = (over: object = {}) => ({
  employee_id: E.E005,
  branch_id: B.B3,
  clock_in_at: T('10:05'),
  manual_reason: 1,
  ...over,
});
const exceptionsOf = (who: keyof typeof E) =>
  t.prisma.attendance_exceptions.findMany({
    where: { employee_id: E[who] },
    orderBy: { detected_at: 'asc' },
  });

beforeAll(async () => {
  t = await startSeededApp({ now: new Date(T('10:30')) });
  [hnin, zaw] = await Promise.all([t.signIn('E002'), t.signIn('E003')]);
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  at(t, '2026-10-05T10:30:00');
  await resetAttendance(t);
  await storeSetting(t, 'payroll.late_grace_minutes', 0);
});

describe('add-attendance-records · attendance · a manager enters a day by hand', () => {
  it('Scenario: His phone is broken — 201, MANUAL, his shift, late 5 and one LATE exception', async () => {
    const shift = await shiftAt(t, 'E005', B.B3, '2026-10-05', '10:00', '20:00');
    const res = await enter(hnin, minPhone());
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      method: 2,
      manual_reason: 1,
      entered_by: { user_id: users.E002 },
      clock_out_at: null,
      shift: { id: shift },
      late_minutes: 5,
      business_date: '2026-10-05',
      warnings: [{ code: 'late', params: { minutes: 5 } }],
    });
    expect(res.body.clock_in_latitude).toBeNull();
    const rows = await exceptionsOf('E005');
    expect(rows.map((row) => [row.exception_type, row.minutes, row.status])).toStrictEqual([
      [AttendanceExceptionType.LATE, 5, AttendanceExceptionStatus.OPEN],
    ]);
    const audit = await auditOf(t, res);
    expect(audit.map((row) => [row.action, row.branch_id, row.actor_user_id])).toStrictEqual([
      ['attendance.manual_create', B.B3, users.E002],
    ]);
    expect(JSON.stringify(audit[0]?.after_data)).not.toMatch(/latitude|longitude/);
  });

  it('Scenario: Other needs a note — 400 reason_required and nothing is written', async () => {
    const res = await enter(hnin, minPhone({ manual_reason: 9 }));
    expect([res.status, res.body.code]).toStrictEqual([400, 'reason_required']);
    expect(await t.prisma.attendance_records.count()).toBe(0);
    expect(
      (await enter(hnin, minPhone({ manual_reason: 9, manual_note: 'Phone left at home' }))).status,
    ).toBe(201);
  });

  it('Scenario: Wrong branch for the employee — Ko Htet (B1) at B3 is 422 not_assigned_to_branch', async () => {
    const res = await enter(hnin, minPhone({ employee_id: E.E006 }));
    expect([res.status, res.body.code]).toStrictEqual([422, 'not_assigned_to_branch']);
  });

  it("Scenario: Another branch's manager — Ko Zaw is 403 with the required code", async () => {
    const res = await enter(zaw, minPhone());
    expect(res.status).toBe(403);
    expect(res.body.context).toMatchObject({ required: 'attendance.create' });
    expect(await t.prisma.attendance_records.count()).toBe(0);
  });

  it('Scenarios: In the future and out before in — 422 clock_time_invalid', async () => {
    const future = await enter(hnin, minPhone({ clock_in_at: T('11:00') }));
    const reversed = await enter(
      hnin,
      minPhone({ clock_in_at: T('10:05'), clock_out_at: T('10:00') }),
    );
    const outInFuture = await enter(
      hnin,
      minPhone({ clock_in_at: T('10:00'), clock_out_at: T('10:31') }),
    );
    expect([future, reversed, outInFuture].map((res) => [res.status, res.body.code])).toStrictEqual(
      Array.from({ length: 3 }, () => [422, 'clock_time_invalid']),
    );
  });

  it('Scenario: Over his own clock-in — 409 attendance_overlap; a second open record — 409 already_clocked_in', async () => {
    const open = await attendanceRecord(t.prisma, { who: 'E004', branch: B.B3, in: T('08:55') });
    const overlap = await enter(
      hnin,
      minPhone({ employee_id: E.E004, clock_in_at: T('09:00'), clock_out_at: T('10:00') }),
    );
    expect([overlap.status, overlap.body.code]).toStrictEqual([409, 'attendance_overlap']);
    const second = await enter(hnin, minPhone({ employee_id: E.E004, clock_in_at: T('07:00') }));
    expect([second.status, second.body.code]).toStrictEqual([409, 'already_clocked_in']);
    expect(second.body.context).toMatchObject({ record_id: open });
  });

  it('a voided record never counts: Ko Aung can be entered over a voided one', async () => {
    await attendanceRecord(t.prisma, { who: 'E004', branch: B.B3, in: T('08:55'), voided: true });
    const res = await enter(
      hnin,
      minPhone({ employee_id: E.E004, clock_in_at: T('09:00'), clock_out_at: T('10:00') }),
    );
    expect(res.status).toBe(201);
  });

  it('Scenario: Saturday was worked — the OPEN ABSENT becomes VOID and the answer warns absent_voided', async () => {
    const shift = await shiftAt(t, 'E004', B.B3, '2026-10-03', '09:00', '21:00');
    const absent = await exceptionRow(t.prisma, {
      who: 'E004',
      branch: B.B3,
      date: '2026-10-03',
      type: AttendanceExceptionType.ABSENT,
      shiftId: shift,
    });
    const res = await enter(
      hnin,
      minPhone({
        employee_id: E.E004,
        clock_in_at: T('09:00', '2026-10-03'),
        clock_out_at: T('21:00', '2026-10-03'),
        manual_reason: 9,
        manual_note: 'Phone left at home',
      }),
    );
    expect(res.status).toBe(201);
    expect(res.body.warnings).toStrictEqual([{ code: 'absent_voided' }]);
    expect(res.body.clock_out_source).toBe(2);
    const row = await t.prisma.attendance_exceptions.findUniqueOrThrow({ where: { id: absent } });
    expect(row).toMatchObject({
      status: AttendanceExceptionStatus.VOID,
      resolution_reason: 'Schedule / attendance changed',
      resolved_by_user_id: users.E002,
    });
  });
});

describe('add-attendance-records · attendance · a forgotten clock-out is closed by hand', () => {
  const opened = async () => {
    await shiftAt(t, 'E005', B.B3, '2026-10-05', '10:00', '20:00');
    const res = await enter(hnin, minPhone());
    return res.body.id as string;
  };

  it('Scenario: Ko Min left without clocking out — source 2, corrected, worked 595, no early leave', async () => {
    const id = await opened();
    at(t, '2026-10-05T21:30:00');
    const res = await closeBy(hnin, id, {
      clock_out_at: T('20:00'),
      reason: 'Left at 8:00 PM, forgot to clock out',
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      clock_out_at: T('20:00'),
      clock_out_source: 2,
      corrected_by: { user_id: users.E002 },
      correction_reason: 'Left at 8:00 PM, forgot to clock out',
      early_leave_minutes: 0,
      worked_minutes: 595,
    });
    const audit = await auditOf(t, res);
    expect(audit.map((row) => [row.action, row.reason])).toStrictEqual([
      ['attendance.manual_clock_out', 'Left at 8:00 PM, forgot to clock out'],
    ]);
  });

  it('closing early records EARLY_LEAVE beyond the grace', async () => {
    const id = await opened();
    at(t, '2026-10-05T21:30:00');
    const res = await closeBy(hnin, id, { clock_out_at: T('19:30'), reason: 'Left early' });
    expect(res.body).toMatchObject({
      early_leave_minutes: 30,
      warnings: [{ code: 'early_leave' }],
    });
    expect(
      (await exceptionsOf('E005'))
        .filter((row) => row.exception_type === 2)
        .map((row) => row.minutes),
    ).toStrictEqual([30]);
  });

  it('Scenarios: Already closed — 409 not_clocked_in; a voided record — 422 record_voided', async () => {
    const id = await opened();
    at(t, '2026-10-05T21:30:00');
    await closeBy(hnin, id, { clock_out_at: T('20:00'), reason: 'Forgot' });
    const again = await closeBy(hnin, id, { clock_out_at: T('20:00'), reason: 'Forgot' });
    expect([again.status, again.body.code]).toStrictEqual([409, 'not_clocked_in']);
    const voided = await attendanceRecord(t.prisma, {
      who: 'E004',
      branch: B.B3,
      in: T('09:00'),
      voided: true,
    });
    const refused = await closeBy(hnin, voided, { clock_out_at: T('20:00'), reason: 'Forgot' });
    expect([refused.status, refused.body.code]).toStrictEqual([422, 'record_voided']);
  });

  it('Scenarios: No reason — 400 reason_required; out before in — 422 clock_time_invalid', async () => {
    const id = await opened();
    at(t, '2026-10-05T21:30:00');
    const blank = await closeBy(hnin, id, { clock_out_at: T('20:00'), reason: ' ' });
    expect([blank.status, blank.body.code]).toStrictEqual([400, 'reason_required']);
    const early = await closeBy(hnin, id, { clock_out_at: T('10:00'), reason: 'Forgot' });
    expect([early.status, early.body.code]).toStrictEqual([422, 'clock_time_invalid']);
    const row = await t.prisma.attendance_records.findUniqueOrThrow({ where: { id } });
    expect(row.clock_out_at).toBeNull();
  });

  it('a clerk holding attendance.create without attendance.update gets the coordinates of a QR record as null', async () => {
    const id = await opened();
    await t.prisma.attendance_records.update({
      where: { id },
      data: { clock_in_latitude: 16.8004, clock_in_longitude: 96.15 },
    });
    await assignRole(t.prisma, {
      name: 'Attendance clerk',
      employeeId: E.E004,
      codes: ['attendance.create'],
      scope: ScopeType.BRANCHES,
      branchIds: [B.B3],
    });
    const clerk = await t.signIn('E004');
    at(t, '2026-10-05T21:30:00');
    const res = await closeBy(clerk, id, { clock_out_at: T('20:00'), reason: 'Forgot' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ clock_in_latitude: null, clock_in_longitude: null });
  });
});
