import {
  AttendanceExceptionStatus,
  AttendanceExceptionType,
  LeaveStatus,
  PayrollRunStatus,
} from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { TransactionRunner } from '../src/common/database/transaction-runner.js';
import { AttendanceDetector } from '../src/modules/scheduling/attendance/attendance-detector.js';
import { attendanceRecord } from './builders/attendance.js';
import { exceptionRow } from './builders/attendance-manager.js';
import { closureRow } from './builders/availability.js';
import { leaveRow } from './builders/leaves.js';
import { B, E, at, resetAttendance, shiftAt } from './helpers/attendance-clock.js';
import { type FixturePerson, type SeededApp, startSeededApp } from './helpers/seeded.js';
import { storeSetting } from './helpers/settings.js';

// add-attendance-records task 4.2 — `AttendanceDetector.redetect` (P5-RULE-14 · design D5 · AR5 ★ · AR7 ★), one case
// per row of the design's table: an OPEN exception that no longer holds is VOID (the actor), its minutes are
// refreshed, a resolved one keeps its status and only its `updated_at` moves, new ones are created, an APPROVED
// leave makes an OPEN ABSENT LEAVE and a cancelled one gives it back, a PENDING leave voids it, dates after today and
// finalized dates are left alone, and a pass that changes nothing touches nothing. Monday 05/Oct/2026, 6:15 PM.
const { users } = FIXTURE_IDS;
const REASON = 'Schedule / attendance changed';
const T = (time: string, date = '2026-10-05') => `${date}T${time}:00+06:30`;

let t: SeededApp;

/** `redetect` of the employee's dates, as a manager's write would call it inside its transaction. */
const redetect = (who: FixturePerson, dates: string[], actor = users.E002) =>
  t.app
    .get(TransactionRunner)
    .run((tx) =>
      t.app
        .get(AttendanceDetector)
        .redetect(tx, { employee_id: E[who], dates, actor_user_id: actor }),
    );

const rowsOf = (who: FixturePerson, date = '2026-10-05') =>
  t.prisma.attendance_exceptions.findMany({
    where: { employee_id: E[who], business_date: new Date(`${date}T00:00:00Z`) },
    orderBy: [{ exception_type: 'asc' }, { detected_at: 'asc' }],
  });

/** A record of the employee that stored `shiftId` as its matched shift (a clock-in would have). */
async function recordOn(who: FixturePerson, shiftId: string, inAt: string, outAt?: string) {
  const id = await attendanceRecord(t.prisma, {
    who,
    branch: B.B3,
    in: inAt,
    ...(outAt === undefined ? {} : { out: outAt }),
  });
  await t.prisma.attendance_records.update({ where: { id }, data: { schedule_shift_id: shiftId } });
  return id;
}

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T18:15:00+06:30') });
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  at(t, '2026-10-05T18:15:00');
  await resetAttendance(t);
  // hard-delete: CG-TEST-09 — each test builds its own leaves and closures
  await t.prisma.leaves.deleteMany();
  // hard-delete: CG-TEST-09 — each test builds its own leaves and closures
  await t.prisma.branch_closures.deleteMany();
  // hard-delete: CG-TEST-09 — each test builds its own payroll runs
  await t.prisma.payroll_runs.deleteMany();
  await storeSetting(t, 'payroll.late_grace_minutes', 0);
});

describe('add-attendance-records · attendance · redetect — new exceptions', () => {
  it("creates Ma Hnin's ABSENT for an ended shift with no record, once", async () => {
    const shift = await shiftAt(t, 'E002', B.B3, '2026-10-05', '09:00', '18:00');
    await redetect('E002', ['2026-10-05']);
    await redetect('E002', ['2026-10-05']);
    const rows = await rowsOf('E002');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      exception_type: AttendanceExceptionType.ABSENT,
      schedule_shift_id: shift,
      status: AttendanceExceptionStatus.OPEN,
      branch_id: B.B3,
      minutes: null,
    });
  });

  it("creates Ko Min's LATE of 12 from his record and leaves it untouched on the next pass", async () => {
    const shift = await shiftAt(t, 'E005', B.B3, '2026-10-05', '10:00', '20:00');
    await recordOn('E005', shift, T('10:12'));
    await redetect('E005', ['2026-10-05']);
    const [first] = await rowsOf('E005');
    expect(first).toMatchObject({ exception_type: 1, minutes: 12, status: 1 });
    await redetect('E005', ['2026-10-05']);
    const [second] = await rowsOf('E005');
    expect(second?.id).toBe(first?.id);
    expect(second?.updated_at).toEqual(first?.updated_at);
    expect(await rowsOf('E005')).toHaveLength(1);
  });

  it('creates nothing for an unended shift, a closed branch, or a date after today', async () => {
    await shiftAt(t, 'E002', B.B3, '2026-10-05', '09:00', '19:00');
    await redetect('E002', ['2026-10-05']);
    expect(await rowsOf('E002')).toHaveLength(0);
    await shiftAt(t, 'E004', B.B3, '2026-10-04', '09:00', '18:00');
    await closureRow(t.prisma, { branch: B.B3, start: '2026-10-04', end: '2026-10-04' });
    await redetect('E004', ['2026-10-04', '2026-10-06']);
    expect(await rowsOf('E004', '2026-10-04')).toHaveLength(0);
  });

  it('INCOMPLETE only for a date before today', async () => {
    const shift = await shiftAt(t, 'E004', B.B3, '2026-10-03', '09:00', '21:00');
    await recordOn('E004', shift, T('09:00', '2026-10-03'));
    const today = await shiftAt(t, 'E005', B.B3, '2026-10-05', '09:00', '21:00');
    await recordOn('E005', today, T('09:00'));
    await redetect('E004', ['2026-10-03']);
    await redetect('E005', ['2026-10-05']);
    expect((await rowsOf('E004', '2026-10-03')).map((row) => row.exception_type)).toEqual([4]);
    expect(await rowsOf('E005')).toHaveLength(0);
  });
});

describe('add-attendance-records · attendance · redetect — an OPEN exception that changed', () => {
  it("a correction to 10:00 AM voids Ko Min's LATE: VOID, the actor and the P5-RULE-14 text", async () => {
    const shift = await shiftAt(t, 'E005', B.B3, '2026-10-05', '10:00', '20:00');
    const record = await recordOn('E005', shift, T('10:12'));
    await redetect('E005', ['2026-10-05']);
    await t.prisma.attendance_records.update({
      where: { id: record },
      data: { clock_in_at: new Date(T('10:00')), late_minutes: 0 },
    });
    await redetect('E005', ['2026-10-05']);
    const [row] = await rowsOf('E005');
    expect(row).toMatchObject({
      status: AttendanceExceptionStatus.VOID,
      resolution_reason: REASON,
      resolved_by_user_id: users.E002,
    });
  });

  it('a smaller lateness refreshes the minutes of an OPEN LATE', async () => {
    const shift = await shiftAt(t, 'E005', B.B3, '2026-10-05', '10:00', '20:00');
    const record = await recordOn('E005', shift, T('10:12'));
    await redetect('E005', ['2026-10-05']);
    await t.prisma.attendance_records.update({
      where: { id: record },
      data: { clock_in_at: new Date(T('10:05')) },
    });
    await redetect('E005', ['2026-10-05']);
    expect((await rowsOf('E005')).map((row) => [row.status, row.minutes])).toEqual([[1, 5]]);
  });

  it('a record that now overlaps the shift voids its OPEN ABSENT', async () => {
    const shift = await shiftAt(t, 'E004', B.B3, '2026-10-03', '09:00', '21:00');
    await redetect('E004', ['2026-10-03']);
    expect((await rowsOf('E004', '2026-10-03'))[0]?.status).toBe(1);
    await recordOn('E004', shift, T('09:00', '2026-10-03'), T('21:00', '2026-10-03'));
    await redetect('E004', ['2026-10-03']);
    expect((await rowsOf('E004', '2026-10-03'))[0]).toMatchObject({
      status: 0,
      resolution_reason: REASON,
    });
  });
});

describe('add-attendance-records · attendance · redetect — a resolved exception (AR5)', () => {
  it("keeps a CONFIRMED LATE of 12 after Ko Min's clock-in is corrected, and touches updated_at", async () => {
    const shift = await shiftAt(t, 'E005', B.B3, '2026-10-05', '10:00', '20:00');
    const record = await recordOn('E005', shift, T('10:12'));
    const id = await exceptionRow(t.prisma, {
      who: 'E005',
      branch: B.B3,
      date: '2026-10-05',
      type: AttendanceExceptionType.LATE,
      status: AttendanceExceptionStatus.CONFIRMED,
      minutes: 12,
      shiftId: shift,
      recordId: record,
      resolvedAt: T('11:00'),
    });
    await redetect('E005', ['2026-10-05']);
    expect(
      (await t.prisma.attendance_exceptions.findUniqueOrThrow({ where: { id } })).updated_at,
    ).toEqual(new Date(T('11:00')));
    await t.prisma.attendance_records.update({
      where: { id: record },
      data: { clock_in_at: new Date(T('10:00')) },
    });
    await redetect('E005', ['2026-10-05']);
    const row = await t.prisma.attendance_exceptions.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({ status: 3, minutes: 12 });
    expect(row.updated_at.getTime()).toBeGreaterThan(row.resolved_at?.getTime() ?? 0);
  });
});

describe('add-attendance-records · attendance · redetect — leave (AR7)', () => {
  const openAbsent = async () => {
    const shift = await shiftAt(t, 'E004', B.B3, '2026-10-03', '09:00', '21:00');
    await redetect('E004', ['2026-10-03']);
    return shift;
  };

  it('an APPROVED leave resolves the OPEN ABSENT to LEAVE with the leave and the actor', async () => {
    await openAbsent();
    const leave = await leaveRow(t.prisma, {
      employee: 'E004',
      start: '2026-10-03',
      status: LeaveStatus.APPROVED,
    });
    await redetect('E004', ['2026-10-03']);
    expect((await rowsOf('E004', '2026-10-03'))[0]).toMatchObject({
      status: AttendanceExceptionStatus.LEAVE,
      leave_id: leave,
      resolved_by_user_id: users.E002,
    });
  });

  it('a pass over a LEAVE exception whose leave stands changes nothing', async () => {
    await openAbsent();
    await leaveRow(t.prisma, {
      employee: 'E004',
      start: '2026-10-03',
      status: LeaveStatus.APPROVED,
    });
    await redetect('E004', ['2026-10-03']);
    const [before] = await rowsOf('E004', '2026-10-03');
    await redetect('E004', ['2026-10-03']);
    expect((await rowsOf('E004', '2026-10-03'))[0]?.updated_at).toEqual(before?.updated_at);
  });

  it('a cancelled leave returns the exception to OPEN with no resolution', async () => {
    await openAbsent();
    const leave = await leaveRow(t.prisma, {
      employee: 'E004',
      start: '2026-10-03',
      status: LeaveStatus.APPROVED,
    });
    await redetect('E004', ['2026-10-03']);
    await t.prisma.leaves.update({ where: { id: leave }, data: { status: LeaveStatus.CANCELLED } });
    await redetect('E004', ['2026-10-03']);
    expect((await rowsOf('E004', '2026-10-03'))[0]).toMatchObject({
      status: 1,
      leave_id: null,
      resolved_by_user_id: null,
      resolution_reason: null,
    });
  });

  it('a PENDING leave voids the OPEN ABSENT', async () => {
    await openAbsent();
    await leaveRow(t.prisma, {
      employee: 'E004',
      start: '2026-10-03',
      status: LeaveStatus.PENDING,
    });
    await redetect('E004', ['2026-10-03']);
    expect((await rowsOf('E004', '2026-10-03'))[0]).toMatchObject({
      status: 0,
      resolution_reason: REASON,
    });
  });

  it('a half-day MORNING leave keeps the afternoon shift ABSENT and covers the morning one', async () => {
    const morning = await shiftAt(t, 'E004', B.B3, '2026-10-03', '09:00', '13:00');
    const afternoon = await shiftAt(t, 'E004', B.B3, '2026-10-03', '13:00', '21:00');
    await leaveRow(t.prisma, {
      employee: 'E004',
      start: '2026-10-03',
      status: LeaveStatus.APPROVED,
      portion: 2,
    });
    await redetect('E004', ['2026-10-03']);
    expect((await rowsOf('E004', '2026-10-03')).map((row) => row.schedule_shift_id)).toEqual([
      afternoon,
    ]);
    expect(morning).not.toBe(afternoon);
  });
});

describe('add-attendance-records · attendance · redetect — finalized dates', () => {
  it('30/Sep inside the FINALIZED run 01/Sep – 30/Sep is skipped', async () => {
    const admin = await t.prisma.users.findFirstOrThrow({ select: { id: true } });
    const company = await t.prisma.companies.findFirstOrThrow({ select: { id: true } });
    const stamp = new Date('2026-10-01T09:00:00+06:30');
    await t.prisma.payroll_runs.create({
      data: {
        id: '00000000-0000-7000-8000-0000000d0002',
        company_id: company.id,
        period_start: new Date('2026-09-01T00:00:00Z'),
        period_end: new Date('2026-09-30T00:00:00Z'),
        status: PayrollRunStatus.FINALIZED,
        calculated_at: stamp,
        calculated_by_user_id: admin.id,
        rules_snapshot: {},
        finalized_at: stamp,
        finalized_by_user_id: admin.id,
        created_by_user_id: admin.id,
      },
    });
    await shiftAt(t, 'E004', B.B3, '2026-09-30', '09:00', '21:00');
    await redetect('E004', ['2026-09-30']);
    expect(await rowsOf('E004', '2026-09-30')).toHaveLength(0);
  });
});
