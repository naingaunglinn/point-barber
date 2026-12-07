import { randomUUID } from 'node:crypto';

import {
  AttendanceExceptionStatus,
  AttendanceExceptionType,
  DayPortion,
  LeaveStatus,
} from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { TransactionRunner } from '../src/common/database/transaction-runner.js';
import { PayrollInputRegistry } from '../src/modules/payroll/index.js';
import { leaveRow } from './builders/leaves.js';
import { insertShift } from './helpers/schedule-shifts.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-payroll-runs tasks 3.4 / 3.5 — `ScheduleInputs`, `LeaveInputs` and `AttendanceInputs` against the real
// tables (design D1 · P5-RULE-07): archived shifts and out-of-range rows are left out, PENDING and APPROVED
// leaves carry `is_paid`, only types 1 – 3 with status OPEN or CONFIRMED are exceptions, voided records are
// left out, and no coordinate is ever in an answer (CG-SEC-07).
const { B3 } = FIXTURE_IDS.branches;
const { E004, E005 } = FIXTURE_IDS.employees;
const range = { from: '2026-09-01', to: '2026-09-30' } as const;

let s: SeededApp;
let run: TransactionRunner;
const ids: Record<string, string> = {};

/** An exception row meeting `attendance_exceptions_type_refs_chk` and `_resolution_chk` for its status. */
const exception = async (spec: {
  employee: string;
  date: string;
  type: number;
  status: number;
  shift?: string;
  record?: string;
  minutes?: number;
  leave?: string;
}): Promise<string> => {
  const id = randomUUID();
  const resolved = spec.status === AttendanceExceptionStatus.OPEN;
  await s.prisma.attendance_exceptions.create({
    data: {
      id,
      employee_id: spec.employee,
      branch_id: B3,
      business_date: new Date(`${spec.date}T00:00:00Z`),
      exception_type: spec.type,
      schedule_shift_id: spec.shift ?? null,
      attendance_record_id: spec.record ?? null,
      minutes: spec.minutes ?? null,
      status: spec.status,
      leave_id: spec.leave ?? null,
      resolved_by_user_id: resolved ? null : FIXTURE_IDS.users.E001,
      resolved_at: resolved ? null : new Date('2026-10-02T10:00:00+06:30'),
      resolution_reason:
        spec.status === AttendanceExceptionStatus.EXCUSED ||
        spec.status === AttendanceExceptionStatus.VOID
          ? 'Checked with the manager'
          : null,
    },
  });
  return id;
};

/** A closed record at B3 straight in the table (the builder returns no id). */
const record = async (employee: string, date: string, voided: boolean): Promise<string> => {
  const id = randomUUID();
  await s.prisma.attendance_records.create({
    data: {
      id,
      employee_id: employee,
      branch_id: B3,
      business_date: new Date(`${date}T00:00:00Z`),
      clock_in_at: new Date(`${date}T09:11:00+06:30`),
      clock_out_at: new Date(`${date}T18:00:00+06:30`),
      clock_out_source: 1,
      method: 2,
      manual_reason: 1,
      entered_by_user_id: FIXTURE_IDS.users.E002,
      voided_at: voided ? new Date(`${date}T19:00:00+06:30`) : null,
      voided_by_user_id: voided ? FIXTURE_IDS.users.E002 : null,
      void_reason: voided ? 'Entered by mistake' : null,
    },
  });
  return id;
};

beforeAll(async () => {
  s = await seededApp(new Date('2026-10-05T10:00:00+06:30'));
  run = s.app.get(TransactionRunner);
  const shift = (employee_id: string, date: string, archived = false) =>
    insertShift(s, {
      employee_id,
      branch_id: B3,
      date,
      start: '09:00',
      end: '18:00',
      source: 2,
      archived,
    });
  ids.shiftIn = await shift(E004, '2026-09-10');
  ids.shiftArchived = await shift(E004, '2026-09-11', true);
  ids.shiftOut = await shift(E004, '2026-10-01');
  ids.paid = await leaveRow(s.prisma, {
    employee: 'E004',
    start: '2026-09-28',
    end: '2026-10-02',
    status: LeaveStatus.APPROVED,
  });
  ids.sick = await leaveRow(s.prisma, {
    employee: 'E005',
    start: '2026-09-15',
    status: LeaveStatus.PENDING,
    portion: DayPortion.MORNING,
    typeId: FIXTURE_IDS.leaveTypes.SICK_LEAVE,
  });
  await leaveRow(s.prisma, { employee: 'E005', start: '2026-09-16', status: LeaveStatus.REJECTED });
  await leaveRow(s.prisma, { employee: 'E005', start: '2026-10-05', status: LeaveStatus.APPROVED });
  const shift2 = (date: string) => shift(E005, date);
  ids.recordIn = await record(E004, '2026-09-10', false);
  const voided = await record(E005, '2026-09-12', true);
  const [sConfirmed, sExcused, sVoid, sLeave] = [
    await shift2('2026-09-12'),
    await shift2('2026-09-13'),
    await shift2('2026-09-14'),
    await shift2('2026-09-15'),
  ];
  const T = AttendanceExceptionType;
  const S = AttendanceExceptionStatus;
  ids.late = await exception({
    employee: E004,
    date: '2026-09-10',
    type: T.LATE,
    status: S.OPEN,
    shift: ids.shiftIn,
    record: ids.recordIn,
    minutes: 11,
  });
  ids.absent = await exception({
    employee: E005,
    date: '2026-09-12',
    type: T.ABSENT,
    status: S.CONFIRMED,
    shift: sConfirmed,
  });
  await exception({
    employee: E005,
    date: '2026-09-13',
    type: T.ABSENT,
    status: S.EXCUSED,
    shift: sExcused,
  });
  await exception({
    employee: E005,
    date: '2026-09-14',
    type: T.ABSENT,
    status: S.VOID,
    shift: sVoid,
  });
  await exception({
    employee: E005,
    date: '2026-09-15',
    type: T.ABSENT,
    status: S.LEAVE,
    shift: sLeave,
    leave: ids.sick,
  });
  await exception({
    employee: E005,
    date: '2026-09-12',
    type: T.INCOMPLETE,
    status: S.OPEN,
    record: voided,
  });
  // 01/Oct is outside the September range.
  await exception({
    employee: E004,
    date: '2026-10-01',
    type: T.ABSENT,
    status: S.OPEN,
    shift: ids.shiftOut,
  });
});
afterAll(() => s.close());

const registry = () => s.app.get(PayrollInputRegistry);

describe('add-payroll-runs · ScheduleInputs and LeaveInputs', () => {
  it('shifts: the active ones of the period only, with the business date', async () => {
    const rows = await run.run((tx) => registry().schedule.shifts(tx, range));
    const ko = rows.filter((r) => r.employee_id === E004);
    expect(ko.map((r) => [r.id, r.business_date])).toStrictEqual([[ids.shiftIn, '2026-09-10']]);
    expect(rows.filter((r) => r.employee_id === E005)).toHaveLength(4);
  });

  it('leaves: PENDING and APPROVED overlapping the period, with is_paid, portion and dates', async () => {
    const rows = await run.run((tx) => registry().leave.leaves(tx, range));
    expect(
      rows.map((r) => [r.id, r.start_date, r.end_date, r.day_portion, r.status, r.is_paid]).sort(),
    ).toStrictEqual(
      [
        [ids.paid, '2026-09-28', '2026-10-02', DayPortion.FULL, LeaveStatus.APPROVED, true],
        [ids.sick, '2026-09-15', '2026-09-15', DayPortion.MORNING, LeaveStatus.PENDING, false],
      ].sort(),
    );
  });
});

describe('add-payroll-runs · AttendanceInputs', () => {
  it('exceptions: types 1 – 3 with status OPEN or CONFIRMED in the range, no INCOMPLETE, EXCUSED, VOID or LEAVE', async () => {
    const rows = await run.run((tx) => registry().attendance.exceptions(tx, range));
    expect(rows.map((r) => r.id).sort()).toStrictEqual([ids.late, ids.absent].sort());
    const late = rows.find((r) => r.id === ids.late);
    expect(late).toMatchObject({
      employee_id: E004,
      branch_id: B3,
      business_date: '2026-09-10',
      type: AttendanceExceptionType.LATE,
      minutes: 11,
      status: AttendanceExceptionStatus.OPEN,
    });
  });

  it('records: the non-voided ones of the range, and no coordinate column in the answer', async () => {
    const rows = await run.run((tx) => registry().attendance.records(tx, range));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ employee_id: E004, business_date: '2026-09-10' });
    expect(Object.keys(rows[0] ?? {}).sort()).toStrictEqual(
      [
        'branch_id',
        'business_date',
        'clock_in_at',
        'clock_out_at',
        'employee_id',
        'id',
        'updated_at',
      ].sort(),
    );
  });
});
