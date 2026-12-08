import { randomUUID } from 'node:crypto';

import {
  AttendanceExceptionStatus as Status,
  DayPortion,
  AttendanceExceptionType as Type,
  LeaveStatus,
  PayrollRunStatus,
  ScopeType,
  businessDateOf,
} from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { attendanceRecord } from './builders/attendance.js';
import { exceptionRow } from './builders/attendance-manager.js';
import { leaveRow } from './builders/leaves.js';
import {
  B,
  type Caller,
  at,
  auditOf,
  resetAttendance,
  shiftAt,
} from './helpers/attendance-clock.js';
import { assignRole } from './helpers/roles.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';
import { storeSetting } from './helpers/settings.js';

// add-attendance-records tasks 5.1 – 5.3 — P5.EXC.02 (P5-RULE-16 · D-ATT-03 · D-ATT-05 · AR5 ★ · AR6 ★ · design D2 / D9
// · readings 15 – 17): EXCUSED, CONFIRMED and VOID by another manager, LEAVE from a covering leave or a new one, and
// the undo. Monday 05/Oct/2026, 11:00 AM; September is FINALIZED. Ma Hnin (Manager · B3) and U Kyaw Zin (Admin) resolve;
// Ko Zaw manages B1; Ko Min and Ko Aung work at B3.
const { users, leaveTypes } = FIXTURE_IDS;
let t: SeededApp;
let hnin: Caller;
let zaw: Caller;
let kyawZin: Caller;

const T = (time: string, date = '2026-10-05') => `${date}T${time}:00+06:30`;
const resolve = (caller: Caller, id: string, body: object) =>
  t.http
    .post(`/api/v1/attendance/exceptions/${id}/resolve`)
    .set('Cookie', caller.cookie)
    .send(body);
const row = (id: string) => t.prisma.attendance_exceptions.findUniqueOrThrow({ where: { id } });
/** The audit rows written for one exception by the resolve route (never deleted: read by entity). */
const resolveRows = (id: string) =>
  t.prisma.audit_events.findMany({
    where: { action: 'attendance.exception_resolve', entity_id: id },
    orderBy: { occurred_at: 'asc' },
  });

/** A shift, a record and an OPEN LATE of 12 minutes of the person on the date. */
async function lateOf(
  who: 'E002' | 'E004' | 'E005',
  date: string,
  status: (typeof Status)[keyof typeof Status] = Status.OPEN,
): Promise<string> {
  const shiftId = await shiftAt(t, who, B.B3, date, '10:00', '20:00');
  const recordId = await attendanceRecord(t.prisma, {
    who,
    branch: B.B3,
    in: T('10:12', date),
    out: T('20:00', date),
  });
  return exceptionRow(t.prisma, {
    who,
    branch: B.B3,
    date,
    type: Type.LATE,
    minutes: 12,
    shiftId,
    recordId,
    status,
  });
}

/** An OPEN ABSENT of the person's shift on the date. */
async function absentOf(
  who: 'E004' | 'E005',
  date: string,
  status: (typeof Status)[keyof typeof Status] = Status.OPEN,
): Promise<string> {
  const shiftId = await shiftAt(t, who, B.B3, date, '09:00', '21:00');
  return exceptionRow(t.prisma, { who, branch: B.B3, date, type: Type.ABSENT, shiftId, status });
}

beforeAll(async () => {
  t = await startSeededApp({ now: new Date(T('11:00')) });
  [kyawZin, hnin, zaw] = await Promise.all([t.signIn('E001'), t.signIn('E002'), t.signIn('E003')]);
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  at(t, '2026-10-05T11:00:00');
  await resetAttendance(t);
  // hard-delete: CG-TEST-09 — each test builds its own leaves and payroll runs
  await t.prisma.leaves.deleteMany();
  // hard-delete: CG-TEST-09 — each test builds its own leaves and payroll runs
  await t.prisma.payroll_runs.deleteMany();
  await storeSetting(t, 'payroll.late_grace_minutes', 0);
});

/** A FINALIZED run of the period ending `end` (payroll_runs_status_fields_chk). */
async function finalize(start: string, end: string): Promise<void> {
  const company = await t.prisma.companies.findFirstOrThrow({ select: { id: true } });
  const when = new Date(T('09:00', '2026-10-01'));
  await t.prisma.payroll_runs.create({
    data: {
      id: randomUUID(),
      company_id: company.id,
      period_start: new Date(`${start}T00:00:00Z`),
      period_end: new Date(`${end}T00:00:00Z`),
      status: PayrollRunStatus.FINALIZED,
      calculated_at: when,
      calculated_by_user_id: users.E001,
      rules_snapshot: {},
      finalized_at: when,
      finalized_by_user_id: users.E001,
      created_by_user_id: users.E001,
    },
  });
}

describe('add-attendance-records · attendance · An exception is excused, confirmed or voided by another manager', () => {
  it('Scenario: Excused — 200, resolved by Ma Hnin at 11:00 AM, not deducted, one audit row with before and after', async () => {
    const id = await lateOf('E005', '2026-10-05');
    const res = await resolve(hnin, id, { status: 2, reason: 'Bus broke down' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      id,
      status: Status.EXCUSED,
      resolution_reason: 'Bus broke down',
      resolved_by: { user_id: users.E002 },
      resolved_at: T('11:00'),
      payroll_effect: 'not_deducted',
    });
    const audit = await resolveRows(id);
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      reason: 'Bus broke down',
      actor_user_id: users.E002,
      branch_id: B.B3,
      before_data: { status: Status.OPEN },
      after_data: { status: Status.EXCUSED },
    });
  });

  it('Scenario: Confirmed without a reason — 200, status 3, deducted', async () => {
    const id = await lateOf('E005', '2026-10-05');
    const res = await resolve(hnin, id, { status: 3 });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      status: Status.CONFIRMED,
      resolution_reason: null,
      payroll_effect: 'deducted',
    });
  });

  it('Scenario: Excused without a reason — 400 reason_required and the exception stays OPEN', async () => {
    const id = await lateOf('E005', '2026-10-05');
    const missing = await resolve(hnin, id, { status: 2 });
    const blank = await resolve(hnin, id, { status: 2, reason: '   ' });
    expect([missing.status, missing.body.code]).toStrictEqual([400, 'reason_required']);
    expect([blank.status, blank.body.code]).toStrictEqual([400, 'reason_required']);
    expect((await row(id)).status).toBe(Status.OPEN);
    expect(await resolveRows(id)).toHaveLength(0);
  });

  it('a reason above 1,000 characters is 400 validation, not reason_required', async () => {
    const id = await lateOf('E005', '2026-10-05');
    const res = await resolve(hnin, id, { status: 2, reason: 'x'.repeat(1001) });
    expect([res.status, res.body.code]).toStrictEqual([400, 'validation']);
  });

  it('VOID needs a reason and keeps it; without one it is 400 reason_required', async () => {
    const id = await lateOf('E005', '2026-10-05');
    const none = await resolve(hnin, id, { status: 0 });
    expect([none.status, none.body.code]).toStrictEqual([400, 'reason_required']);
    const res = await resolve(hnin, id, { status: 0, reason: 'Counted twice' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      status: Status.VOID,
      resolution_reason: 'Counted twice',
      payroll_effect: 'not_deducted',
    });
  });

  it('the same status again — 200 unchanged and no second audit row', async () => {
    const id = await lateOf('E005', '2026-10-05');
    const first = await resolve(hnin, id, { status: 2, reason: 'Bus broke down' });
    at(t, '2026-10-05T11:30:00');
    const again = await resolve(hnin, id, { status: 2, reason: 'Bus broke down' });
    expect(again.status).toBe(200);
    expect(again.body).toMatchObject({
      resolved_at: first.body.resolved_at,
      status: Status.EXCUSED,
    });
    expect(await resolveRows(id)).toHaveLength(1);
  });

  it('Scenario: Another branch — Ko Zaw gets 403 forbidden and nothing is written', async () => {
    const id = await lateOf('E005', '2026-10-05');
    const res = await resolve(zaw, id, { status: 2, reason: 'Bus broke down' });
    expect([res.status, res.body.code]).toStrictEqual([403, 'forbidden']);
    expect((await row(id)).status).toBe(Status.OPEN);
  });

  it("Ma Hnin's own exception — 422 self_action, whatever she holds", async () => {
    const id = await lateOf('E002', '2026-10-05');
    const res = await resolve(hnin, id, { status: 3 });
    expect([res.status, res.body.code]).toStrictEqual([422, 'self_action']);
    expect((await row(id)).status).toBe(Status.OPEN);
  });

  it("U Kyaw Zin resolves Ma Hnin's exception — 200", async () => {
    const id = await lateOf('E002', '2026-10-05');
    const res = await resolve(kyawZin, id, { status: 3 });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      status: Status.CONFIRMED,
      resolved_by: { user_id: users.E001 },
    });
  });

  it('an exception of 29/Sep inside the FINALIZED September answers 423 payroll_finalized', async () => {
    await finalize('2026-09-01', '2026-09-30');
    const id = await lateOf('E005', '2026-09-29');
    const res = await resolve(hnin, id, { status: 2, reason: 'Bus broke down' });
    expect([res.status, res.body.code]).toStrictEqual([423, 'payroll_finalized']);
    expect(res.body.context).toMatchObject({ period: { start: '2026-09-01', end: '2026-09-30' } });
    expect((await row(id)).status).toBe(Status.OPEN);
  });

  it('an exception that does not exist is 404', async () => {
    const res = await resolve(hnin, randomUUID(), { status: 3 });
    expect(res.status).toBe(404);
  });
});

describe('add-attendance-records · attendance · An exception becomes leave, from an existing or a new leave', () => {
  it('Scenario: Linking the sick leave — U Kyaw Zin links the 04/Oct – 06/Oct Sick leave; 200, status 4, not deducted', async () => {
    const id = await lateOf('E005', '2026-10-05');
    const leave = await leaveRow(t.prisma, {
      employee: 'E005',
      requestedBy: 'E002',
      start: '2026-10-04',
      end: '2026-10-06',
      typeId: leaveTypes.SICK_LEAVE,
    });
    const res = await resolve(kyawZin, id, { status: 4, leave_id: leave });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      status: Status.LEAVE,
      leave_id: leave,
      payroll_effect: 'not_deducted',
    });
    expect((await row(id)).leave_id).toBe(leave);
  });

  it("Scenario: A leave of other dates — Ma Hnin's Paid leave of 12/Oct is 422 leave_not_covering", async () => {
    const id = await lateOf('E005', '2026-10-05');
    const other = await leaveRow(t.prisma, { employee: 'E002', start: '2026-10-12' });
    const res = await resolve(kyawZin, id, { status: 4, leave_id: other });
    expect([res.status, res.body.code]).toStrictEqual([422, 'leave_not_covering']);
    expect((await row(id)).status).toBe(Status.OPEN);
  });

  it('a leave of another employee, or one REJECTED or CANCELLED, is 422 leave_not_covering', async () => {
    const id = await lateOf('E005', '2026-10-05');
    const aungs = await leaveRow(t.prisma, { employee: 'E004', start: '2026-10-05' });
    const rejected = await leaveRow(t.prisma, {
      employee: 'E005',
      start: '2026-10-05',
      status: LeaveStatus.REJECTED,
    });
    const cancelled = await leaveRow(t.prisma, {
      employee: 'E005',
      start: '2026-10-05',
      status: LeaveStatus.CANCELLED,
    });
    const answers = [
      await resolve(hnin, id, { status: 4, leave_id: aungs }),
      await resolve(hnin, id, { status: 4, leave_id: rejected }),
      await resolve(hnin, id, { status: 4, leave_id: cancelled }),
      await resolve(hnin, id, { status: 4, leave_id: randomUUID() }),
    ];
    expect(answers.map((res) => [res.status, res.body.code])).toStrictEqual(
      Array.from({ length: 4 }, () => [422, 'leave_not_covering']),
    );
  });

  it('leave_id and create_leave belong to LEAVE only: EXCUSED with create_leave is 400 validation and writes no leave', async () => {
    const id = await lateOf('E005', '2026-10-05');
    const leave = await leaveRow(t.prisma, { employee: 'E005', start: '2026-10-05' });
    const answers = [
      await resolve(hnin, id, {
        status: 2,
        reason: 'Bus broke down',
        create_leave: { leave_type_id: leaveTypes.PAID_LEAVE, day_portion: DayPortion.FULL },
      }),
      await resolve(hnin, id, { status: 3, leave_id: leave }),
      await resolve(hnin, id, { status: 1, leave_id: leave }),
    ];
    expect(answers.map((res) => [res.status, res.body.code])).toStrictEqual(
      Array.from({ length: 3 }, () => [400, 'validation']),
    );
    expect(await t.prisma.leaves.count()).toBe(1);
    expect((await row(id)).status).toBe(Status.OPEN);
  });

  it('LEAVE needs exactly one of leave_id and create_leave — both, or neither, is 400 validation', async () => {
    const id = await lateOf('E005', '2026-10-05');
    const leave = await leaveRow(t.prisma, { employee: 'E005', start: '2026-10-05' });
    const answers = [
      await resolve(hnin, id, { status: 4 }),
      await resolve(hnin, id, {
        status: 4,
        leave_id: leave,
        create_leave: { leave_type_id: leaveTypes.PAID_LEAVE, day_portion: DayPortion.FULL },
      }),
    ];
    expect(answers.map((res) => [res.status, res.body.code])).toStrictEqual([
      [400, 'validation'],
      [400, 'validation'],
    ]);
  });

  it('Scenario: A new leave for Saturday — a PENDING Paid leave of 03/Oct by Ma Hnin, the exception LEAVE with it, the resolve row once', async () => {
    const id = await absentOf('E004', '2026-10-03');
    const res = await resolve(hnin, id, {
      status: 4,
      create_leave: { leave_type_id: leaveTypes.PAID_LEAVE, day_portion: DayPortion.FULL },
    });
    expect(res.status).toBe(200);
    const leave = await t.prisma.leaves.findFirstOrThrow({
      where: { employee_id: FIXTURE_IDS.employees.E004 },
    });
    expect(leave).toMatchObject({
      leave_type_id: leaveTypes.PAID_LEAVE,
      status: LeaveStatus.PENDING,
      day_portion: DayPortion.FULL,
      requested_by_user_id: users.E002,
    });
    expect(businessDateOf(leave.start_date)).toBe('2026-10-03');
    expect(businessDateOf(leave.end_date)).toBe('2026-10-03');
    // Re-detection of the new leave voided the exception on the way; the resolution is the final state (D9).
    expect(res.body).toMatchObject({ status: Status.LEAVE, leave_id: leave.id });
    expect(await row(id)).toMatchObject({
      status: Status.LEAVE,
      leave_id: leave.id,
      resolved_by_user_id: users.E002,
      resolution_reason: null,
    });
    const audit = await auditOf(t, res);
    // AR9 = A ★: one resolve row and the leave's own request row (owner AR9, point-sdd #98).
    expect(audit.filter((item) => item.action === 'attendance.exception_resolve')).toHaveLength(1);
    expect(audit.filter((item) => item.action === 'leave.request')).toHaveLength(1);
    expect(audit.filter((item) => item.action === 'leave.request')[0]).toMatchObject({
      entity_id: leave.id,
    });
  });

  it('Scenario: Without the leave code — attendance.resolve without leave.create is 403 with context.required, and no leave', async () => {
    await assignRole(t.prisma, {
      name: 'Attendance resolver',
      employeeId: FIXTURE_IDS.employees.E006,
      codes: ['attendance.view', 'attendance.resolve'],
      scope: ScopeType.BRANCHES,
      branchIds: [B.B3],
    });
    const resolver = await t.signIn('E006');
    const id = await absentOf('E004', '2026-10-03');
    const res = await resolve(resolver, id, {
      status: 4,
      create_leave: { leave_type_id: leaveTypes.PAID_LEAVE, day_portion: DayPortion.FULL },
    });
    expect([res.status, res.body.code]).toStrictEqual([403, 'forbidden']);
    expect(res.body.context).toMatchObject({ required: 'leave.create' });
    expect(await t.prisma.leaves.count()).toBe(0);
    expect((await row(id)).status).toBe(Status.OPEN);
  });

  it("AR12 = A: leave.create is checked against the employee, not the exception's branch — B3 reach does not cover Ko Htet (B1)", async () => {
    await assignRole(t.prisma, {
      name: 'Attendance and leave at B3',
      employeeId: FIXTURE_IDS.employees.E007,
      codes: ['attendance.view', 'attendance.resolve', 'leave.create'],
      scope: ScopeType.BRANCHES,
      branchIds: [B.B3],
    });
    const reach = await t.signIn('E007');
    // Ko Htet works at B1 and has a guest shift at B3: the exception belongs to B3, the employee to B1.
    const shiftId = await shiftAt(t, 'E006', B.B3, '2026-10-03', '09:00', '21:00');
    const guest = await exceptionRow(t.prisma, {
      who: 'E006',
      branch: B.B3,
      date: '2026-10-03',
      type: Type.ABSENT,
      shiftId,
    });
    const body = {
      status: 4,
      create_leave: { leave_type_id: leaveTypes.PAID_LEAVE, day_portion: DayPortion.FULL },
    };
    const refused = await resolve(reach, guest, body);
    expect([refused.status, refused.body.code]).toStrictEqual([403, 'forbidden']);
    expect(refused.body.context).toMatchObject({ required: 'leave.create' });
    expect(await t.prisma.leaves.count()).toBe(0);
    expect((await row(guest)).status).toBe(Status.OPEN);
    // The same caller reaches Ko Aung, who works at B3.
    const own = await absentOf('E004', '2026-10-03');
    const allowed = await resolve(reach, own, body);
    expect(allowed.status).toBe(200);
  });

  it("a refusal of Part 2 passes through — Ko Aung's own PENDING leave of 03/Oct makes create_leave 409 leave_overlap", async () => {
    const id = await absentOf('E004', '2026-10-03');
    await leaveRow(t.prisma, { employee: 'E004', start: '2026-10-03' });
    const res = await resolve(hnin, id, {
      status: 4,
      create_leave: { leave_type_id: leaveTypes.PAID_LEAVE, day_portion: DayPortion.FULL },
    });
    expect([res.status, res.body.code]).toStrictEqual([409, 'leave_overlap']);
    expect((await row(id)).status).toBe(Status.OPEN);
    expect(await t.prisma.leaves.count()).toBe(1);
  });

  it('the start bound is the day after the last FINALIZED period, not today − 7', async () => {
    await finalize('2026-09-01', '2026-09-30');
    at(t, '2026-10-12T11:00:00');
    const id = await absentOf('E004', '2026-10-01');
    const res = await resolve(hnin, id, {
      status: 4,
      create_leave: { leave_type_id: leaveTypes.PAID_LEAVE, day_portion: DayPortion.FULL },
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: Status.LEAVE });
  });

  it('with no FINALIZED period there is no bound at all', async () => {
    at(t, '2026-10-12T11:00:00');
    const id = await absentOf('E004', '2026-09-10');
    const res = await resolve(hnin, id, {
      status: 4,
      create_leave: { leave_type_id: leaveTypes.PAID_LEAVE, day_portion: DayPortion.FULL },
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: Status.LEAVE });
  });
});

describe('add-attendance-records · attendance · A resolution can be undone', () => {
  it('Scenario: Back to open — the EXCUSED LATE is OPEN again with no reason, resolver or time', async () => {
    const id = await lateOf('E005', '2026-10-05');
    await resolve(hnin, id, { status: 2, reason: 'Bus broke down' });
    const res = await resolve(hnin, id, { status: 1 });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      status: Status.OPEN,
      resolution_reason: null,
      resolved_by: null,
      resolved_at: null,
      leave_id: null,
      payroll_effect: 'deducted',
    });
    expect(await row(id)).toMatchObject({
      resolved_by_user_id: null,
      resolved_at: null,
      resolution_reason: null,
      leave_id: null,
    });
    const audit = await resolveRows(id);
    expect(audit.map((item) => [item.before_data, item.after_data])).toMatchObject([
      [{ status: Status.OPEN }, { status: Status.EXCUSED }],
      [{ status: Status.EXCUSED }, { status: Status.OPEN }],
    ]);
  });

  it('undoing a LEAVE clears its leave_id', async () => {
    const id = await lateOf('E005', '2026-10-05');
    const leave = await leaveRow(t.prisma, { employee: 'E005', start: '2026-10-05' });
    await resolve(hnin, id, { status: 4, leave_id: leave });
    const res = await resolve(hnin, id, { status: 1 });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: Status.OPEN, leave_id: null });
  });

  it('undoing an OPEN exception is 200 unchanged with no audit row', async () => {
    const id = await lateOf('E005', '2026-10-05');
    const res = await resolve(hnin, id, { status: 1 });
    expect(res.status).toBe(200);
    expect(await resolveRows(id)).toHaveLength(0);
  });

  it('Scenario: A newer exception exists — the first VOID ABSENT of 03/Oct next to the newer OPEN one is 409 already_exists and nothing is written', async () => {
    const shiftId = await shiftAt(t, 'E004', B.B3, '2026-10-03', '09:00', '21:00');
    const first = await exceptionRow(t.prisma, {
      who: 'E004',
      branch: B.B3,
      date: '2026-10-03',
      type: Type.ABSENT,
      shiftId,
      status: Status.VOID,
      reason: 'Schedule / attendance changed',
    });
    const newer = await exceptionRow(t.prisma, {
      who: 'E004',
      branch: B.B3,
      date: '2026-10-03',
      type: Type.ABSENT,
      shiftId,
    });
    const res = await resolve(hnin, first, { status: 1 });
    expect([res.status, res.body.code]).toStrictEqual([409, 'already_exists']);
    expect(await row(first)).toMatchObject({
      status: Status.VOID,
      resolution_reason: 'Schedule / attendance changed',
    });
    expect((await row(newer)).status).toBe(Status.OPEN);
    expect(await resolveRows(first)).toHaveLength(0);
  });

  it('the undo of a VOID with no twin is 200', async () => {
    const id = await lateOf('E005', '2026-10-05', Status.VOID);
    const res = await resolve(hnin, id, { status: 1 });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: Status.OPEN, resolution_reason: null });
  });
});
