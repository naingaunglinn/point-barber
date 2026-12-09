import {
  AttendanceExceptionStatus,
  AttendanceExceptionType,
  AuditSource,
  DayPortion,
  LeaveStatus,
  PayrollRunStatus,
} from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { TransactionRunner } from '../src/common/database/transaction-runner.js';
import { AttendanceDetector } from '../src/modules/scheduling/attendance/attendance-detector.js';
import { AttendanceDetectJob } from '../src/modules/scheduling/attendance/attendance-detect.job.js';
import { attendanceRecord } from './builders/attendance.js';
import { exceptionRow } from './builders/attendance-manager.js';
import { closureRow } from './builders/availability.js';
import { leaveRow } from './builders/leaves.js';
import { B, E, at, resetAttendance, shiftAt } from './helpers/attendance-clock.js';
import { type FixturePerson, type SeededApp, startSeededApp } from './helpers/seeded.js';
import { storeSetting } from './helpers/settings.js';

// add-attendance-records tasks 4.3 – 4.5 — the job `attendance.detect_exceptions` (P5-RULE-14 · design D6 · owner
// C9 · AR7 ★ · D-ATT-04): the 15-minute run writes ABSENT for ended shifts and never voids; with the automatic
// clock-out on it closes forgotten records at the block end (source 3, one `attendance.auto_switch` row); the 23:55
// run flags today's open or automatically closed records INCOMPLETE and leaves them as they are. Monday 05/Oct/2026.
const { users } = FIXTURE_IDS;
const AUTO = 'attendance.auto_clock_out_after_shift_minutes';
const T = (time: string, date = '2026-10-05') => `${date}T${time}:00+06:30`;

let t: SeededApp;

const every15 = () => t.app.get(AttendanceDetectJob).run({ mode: 'every15' });
const endOfDay = () => t.app.get(AttendanceDetectJob).run({ mode: 'endOfDay' });

const rowsOf = (who: FixturePerson, date = '2026-10-05') =>
  t.prisma.attendance_exceptions.findMany({
    where: { employee_id: E[who], business_date: new Date(`${date}T00:00:00Z`) },
    orderBy: [{ exception_type: 'asc' }, { detected_at: 'asc' }],
  });

const recordOf = (id: string) => t.prisma.attendance_records.findUniqueOrThrow({ where: { id } });

/** A record that stored the shift it matched, as a clock-in would write it. */
async function recordOn(
  who: FixturePerson,
  branch: string,
  shiftId: string,
  inAt: string,
  outAt?: string,
) {
  const id = await attendanceRecord(t.prisma, {
    who,
    branch,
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
  // hard-delete: CG-TEST-09 — each test builds its own leaves, closures and payroll runs
  await t.prisma.leaves.deleteMany();
  // hard-delete: CG-TEST-09 — each test builds its own leaves, closures and payroll runs
  await t.prisma.branch_closures.deleteMany();
  // hard-delete: CG-TEST-09 — each test builds its own leaves, closures and payroll runs
  await t.prisma.payroll_runs.deleteMany();
  await storeSetting(t, 'payroll.late_grace_minutes', 0);
  await storeSetting(t, AUTO, 0);
});

describe('add-attendance-records · attendance · the 15-minute run — ABSENT', () => {
  it("writes Ma Hnin's ABSENT at 6:15 PM and none again at 6:30 PM", async () => {
    const shift = await shiftAt(t, 'E002', B.B3, '2026-10-05', '09:00', '18:00');
    await every15();
    const [row, ...rest] = await rowsOf('E002');
    expect(rest).toHaveLength(0);
    expect(row).toMatchObject({
      exception_type: AttendanceExceptionType.ABSENT,
      status: AttendanceExceptionStatus.OPEN,
      schedule_shift_id: shift,
      branch_id: B.B3,
      minutes: null,
    });
    at(t, '2026-10-05T18:30:00');
    await every15();
    expect(await rowsOf('E002')).toHaveLength(1);
  });

  it("writes U Kyaw Zin's B3 shift only when his B1 block was worked", async () => {
    const b1 = await shiftAt(t, 'E001', B.B1, '2026-10-05', '09:00', '13:00');
    const b3 = await shiftAt(t, 'E001', B.B3, '2026-10-05', '14:00', '18:00');
    await recordOn('E001', B.B1, b1, T('09:00'), T('13:00'));
    await every15();
    const rows = await rowsOf('E001');
    expect(rows.map((row) => row.schedule_shift_id)).toStrictEqual([b3]);
  });

  it('writes nothing for an APPROVED morning leave, a closed branch, an INACTIVE employee or a shift not ended', async () => {
    await shiftAt(t, 'E002', B.B3, '2026-10-05', '09:00', '13:00');
    await leaveRow(t.prisma, {
      employee: 'E002',
      start: '2026-10-05',
      status: LeaveStatus.APPROVED,
      portion: DayPortion.MORNING,
    });
    await shiftAt(t, 'E004', B.B3, '2026-10-05', '09:00', '18:00');
    await closureRow(t.prisma, { branch: B.B3, start: '2026-10-05', end: '2026-10-05' });
    await shiftAt(t, 'E009', B.B3, '2026-10-05', '09:00', '18:00');
    await shiftAt(t, 'E005', B.B1, '2026-10-05', '10:00', '19:00');
    await every15();
    expect(await t.prisma.attendance_exceptions.count()).toBe(0);
  });

  it('skips a date inside a FINALIZED payroll period', async () => {
    at(t, '2026-09-30T10:00:00');
    const admin = await t.prisma.users.findFirstOrThrow({ select: { id: true } });
    const company = await t.prisma.companies.findFirstOrThrow({ select: { id: true } });
    const stamp = new Date('2026-09-30T09:00:00+06:30');
    await t.prisma.payroll_runs.create({
      data: {
        id: '00000000-0000-7000-8000-0000000d0004',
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
    await shiftAt(t, 'E004', B.B3, '2026-09-30', '06:00', '09:00');
    await every15();
    expect(await t.prisma.attendance_exceptions.count()).toBe(0);
  });

  it('never voids or changes an exception that exists', async () => {
    const shift = await shiftAt(t, 'E004', B.B3, '2026-10-05', '09:00', '18:00');
    await recordOn('E004', B.B3, shift, T('09:00'), T('17:30'));
    const open = await exceptionRow(t.prisma, {
      who: 'E004',
      branch: B.B3,
      date: '2026-10-05',
      type: AttendanceExceptionType.ABSENT,
      shiftId: shift,
    });
    const before = await t.prisma.attendance_exceptions.findUniqueOrThrow({ where: { id: open } });
    await every15();
    const after = await t.prisma.attendance_exceptions.findUniqueOrThrow({ where: { id: open } });
    expect(after).toStrictEqual(before);
    expect(after.status).toBe(AttendanceExceptionStatus.OPEN);
  });

  it("AR11 = A: Ko Aung's ABSENT that a manager VOIDed stays VOID after the next run, and no new OPEN ABSENT appears", async () => {
    const shift = await shiftAt(t, 'E004', B.B3, '2026-10-05', '09:00', '18:00');
    const voided = await exceptionRow(t.prisma, {
      who: 'E004',
      branch: B.B3,
      date: '2026-10-05',
      type: AttendanceExceptionType.ABSENT,
      shiftId: shift,
      status: AttendanceExceptionStatus.VOID,
      reason: 'Phone left at home, he was here',
    });
    await every15();
    at(t, '2026-10-05T18:30:00');
    await every15();
    const rows = await rowsOf('E004');
    expect(rows.map((row) => [row.id, row.status])).toStrictEqual([
      [voided, AttendanceExceptionStatus.VOID],
    ]);
  });

  it('the system\'s own VOID ("Schedule / attendance changed") is not a person\'s: the job writes a new ABSENT while the shift still holds', async () => {
    const shift = await shiftAt(t, 'E004', B.B3, '2026-10-05', '09:00', '18:00');
    await exceptionRow(t.prisma, {
      who: 'E004',
      branch: B.B3,
      date: '2026-10-05',
      type: AttendanceExceptionType.ABSENT,
      shiftId: shift,
      status: AttendanceExceptionStatus.VOID,
      reason: 'Schedule / attendance changed',
    });
    await every15();
    const rows = await rowsOf('E004');
    expect(rows.map((row) => row.status).sort()).toStrictEqual([
      AttendanceExceptionStatus.VOID,
      AttendanceExceptionStatus.OPEN,
    ]);
  });

  it('AR13 = B — A real shift change after the void re-checks the day: re-detection writes a new OPEN ABSENT and the job adds no second one', async () => {
    const shift = await shiftAt(t, 'E004', B.B3, '2026-10-05', '09:00', '18:00');
    const voided = await exceptionRow(t.prisma, {
      who: 'E004',
      branch: B.B3,
      date: '2026-10-05',
      type: AttendanceExceptionType.ABSENT,
      shiftId: shift,
      status: AttendanceExceptionStatus.VOID,
      reason: 'He was here, the phone was at home',
    });
    await every15();
    expect(await rowsOf('E004')).toHaveLength(1);
    // The shift is moved to 10:00 AM – 6:00 PM by a manager: the day is re-checked by the shift write's re-detection.
    await t.prisma
      .$executeRaw`UPDATE schedule_shifts SET starts_at = ${new Date(T('10:00'))} WHERE id = ${shift}::uuid`;
    await t.app.get(TransactionRunner).run((tx) =>
      t.app.get(AttendanceDetector).redetect(tx, {
        employee_id: E.E004,
        dates: ['2026-10-05'],
        actor_user_id: users.E002,
      }),
    );
    const afterChange = await rowsOf('E004');
    expect(afterChange.map((row) => row.status).sort()).toStrictEqual([
      AttendanceExceptionStatus.VOID,
      AttendanceExceptionStatus.OPEN,
    ]);
    expect(afterChange.find((row) => row.id === voided)?.status).toBe(
      AttendanceExceptionStatus.VOID,
    );
    at(t, '2026-10-05T18:30:00');
    await every15();
    expect(await rowsOf('E004')).toHaveLength(2);
  });

  it("AR14 = A — An automatic void is not a person's void: after re-detection voided the ABSENT because a record covered the shift and the record was then voided, the ABSENT holds again", async () => {
    await shiftAt(t, 'E004', B.B3, '2026-10-05', '09:00', '18:00');
    await every15();
    const [absent] = await rowsOf('E004');
    expect(absent?.status).toBe(AttendanceExceptionStatus.OPEN);
    const record = await attendanceRecord(t.prisma, {
      who: 'E004',
      branch: B.B3,
      in: T('09:00'),
      out: T('18:00'),
    });
    const redetect = () =>
      t.app.get(TransactionRunner).run((tx) =>
        t.app.get(AttendanceDetector).redetect(tx, {
          employee_id: E.E004,
          dates: ['2026-10-05'],
          actor_user_id: users.E002,
        }),
      );
    await redetect();
    expect((await rowsOf('E004')).map((row) => row.status)).toStrictEqual([
      AttendanceExceptionStatus.VOID,
    ]);
    expect((await rowsOf('E004'))[0]?.resolution_reason).toBe('Schedule / attendance changed');
    await t.prisma.attendance_records.update({
      where: { id: record },
      data: {
        voided_at: new Date(T('18:20')),
        voided_by_user_id: users.E002,
        void_reason: 'Wrong day',
      },
    });
    await redetect();
    at(t, '2026-10-05T18:30:00');
    await every15();
    expect((await rowsOf('E004')).map((row) => row.status).sort()).toStrictEqual([
      AttendanceExceptionStatus.VOID,
      AttendanceExceptionStatus.OPEN,
    ]);
  });

  it("a manager's write racing the job on the same employee leaves one ABSENT", async () => {
    await shiftAt(t, 'E002', B.B3, '2026-10-05', '09:00', '18:00');
    await Promise.all([
      every15(),
      t.app.get(TransactionRunner).run((tx) =>
        t.app.get(AttendanceDetector).redetect(tx, {
          employee_id: E.E002,
          dates: ['2026-10-05'],
          actor_user_id: users.E001,
        }),
      ),
    ]);
    expect(await rowsOf('E002')).toHaveLength(1);
  });
});

describe('add-attendance-records · attendance · the automatic clock-out', () => {
  it('M = 30: 8:30 PM leaves Ko Min open, 8:45 PM closes him at 8:00 PM with source 3 and one audit row', async () => {
    await storeSetting(t, AUTO, 30);
    const shift = await shiftAt(t, 'E005', B.B3, '2026-10-05', '10:00', '20:00');
    const record = await recordOn('E005', B.B3, shift, T('10:00'));
    at(t, '2026-10-05T20:30:00');
    await every15();
    expect((await recordOf(record)).clock_out_at).toBeNull();
    at(t, '2026-10-05T20:45:00');
    await every15();
    const closed = await recordOf(record);
    expect(closed).toMatchObject({ clock_out_source: 3, early_leave_minutes: 0 });
    expect(closed.clock_out_at).toEqual(new Date(T('20:00')));
    const audit = await t.prisma.audit_events.findMany({
      where: { action: 'attendance.auto_switch', entity_id: record },
    });
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      entity_id: record,
      branch_id: B.B3,
      source: AuditSource.SYSTEM_JOB,
      actor_user_id: null,
    });
    at(t, '2026-10-05T21:00:00');
    await every15();
    expect(
      await t.prisma.audit_events.count({
        where: { action: 'attendance.auto_switch', entity_id: record },
      }),
    ).toBe(1);
    at(t, '2026-10-05T23:55:00');
    await endOfDay();
    const rows = await rowsOf('E005');
    expect(rows.map((row) => [row.exception_type, row.attendance_record_id])).toStrictEqual([
      [AttendanceExceptionType.INCOMPLETE, record],
    ]);
  });

  it('AR10 = A: closing a record dated before today writes its INCOMPLETE in the same run', async () => {
    await storeSetting(t, AUTO, 30);
    const shift = await shiftAt(t, 'E005', B.B3, '2026-10-04', '10:00', '20:00');
    const record = await recordOn('E005', B.B3, shift, T('10:00', '2026-10-04'));
    at(t, '2026-10-05T10:30:00');
    await every15();
    const closed = await recordOf(record);
    expect(closed).toMatchObject({ clock_out_source: 3 });
    expect(closed.clock_out_at).toEqual(new Date(T('20:00', '2026-10-04')));
    const rows = await rowsOf('E005', '2026-10-04');
    expect(
      rows.map((row) => [row.exception_type, row.attendance_record_id, row.status]),
    ).toStrictEqual([[AttendanceExceptionType.INCOMPLETE, record, AttendanceExceptionStatus.OPEN]]);
    // A second run writes nothing more.
    at(t, '2026-10-05T10:45:00');
    await every15();
    expect(await rowsOf('E005', '2026-10-04')).toHaveLength(1);
  });

  it('closing a record of today leaves the INCOMPLETE to the 23:55 run', async () => {
    await storeSetting(t, AUTO, 30);
    const shift = await shiftAt(t, 'E005', B.B3, '2026-10-05', '08:00', '09:00');
    const record = await recordOn('E005', B.B3, shift, T('08:00'));
    at(t, '2026-10-05T10:00:00');
    await every15();
    expect((await recordOf(record)).clock_out_source).toBe(3);
    expect(await rowsOf('E005')).toStrictEqual([]);
  });

  it('M = 0 closes nothing, however late', async () => {
    const shift = await shiftAt(t, 'E005', B.B3, '2026-10-05', '10:00', '20:00');
    const record = await recordOn('E005', B.B3, shift, T('10:00'));
    at(t, '2026-10-05T23:45:00');
    await every15();
    expect((await recordOf(record)).clock_out_at).toBeNull();
    expect(
      await t.prisma.audit_events.count({
        where: { action: 'attendance.auto_switch', entity_id: record },
      }),
    ).toBe(0);
  });

  it("closes at the end of the whole block, not at the first shift's end", async () => {
    await storeSetting(t, AUTO, 30);
    const morning = await shiftAt(t, 'E004', B.B3, '2026-10-05', '09:00', '13:00');
    await shiftAt(t, 'E004', B.B3, '2026-10-05', '13:00', '17:00');
    const record = await recordOn('E004', B.B3, morning, T('09:00'));
    at(t, '2026-10-05T17:31:00');
    await every15();
    expect((await recordOf(record)).clock_out_at).toEqual(new Date(T('17:00')));
  });
});

describe('add-attendance-records · attendance · the 23:55 run — INCOMPLETE', () => {
  it("flags Ko Aung's open record and a source-3 record, leaves both as they are and flags none twice", async () => {
    const aung = await shiftAt(t, 'E004', B.B3, '2026-10-05', '09:00', '21:00');
    const open = await recordOn('E004', B.B3, aung, T('09:00'));
    const min = await shiftAt(t, 'E005', B.B3, '2026-10-05', '10:00', '20:00');
    const auto = await recordOn('E005', B.B3, min, T('10:00'), T('20:00'));
    await t.prisma.attendance_records.update({
      where: { id: auto },
      data: { clock_out_source: 3 },
    });
    const other = await attendanceRecord(t.prisma, {
      who: 'E006',
      branch: B.B1,
      in: T('09:00'),
      out: T('18:00'),
    });
    const voided = await attendanceRecord(t.prisma, {
      who: 'E003',
      branch: B.B1,
      in: T('09:00'),
      voided: true,
    });
    at(t, '2026-10-05T23:55:00');
    await endOfDay();
    await endOfDay();
    const incomplete = await t.prisma.attendance_exceptions.findMany({
      where: { exception_type: AttendanceExceptionType.INCOMPLETE },
      orderBy: { attendance_record_id: 'asc' },
    });
    expect(incomplete.map((row) => row.attendance_record_id).sort()).toStrictEqual(
      [open, auto].sort(),
    );
    expect(incomplete.every((row) => row.status === AttendanceExceptionStatus.OPEN)).toBe(true);
    expect((await recordOf(open)).clock_out_at).toBeNull();
    expect((await recordOf(auto)).clock_out_source).toBe(3);
    expect(incomplete.some((row) => row.attendance_record_id === other)).toBe(false);
    expect(incomplete.some((row) => row.attendance_record_id === voided)).toBe(false);
  });
});
