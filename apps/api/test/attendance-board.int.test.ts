import {
  AttendanceExceptionStatus as Status,
  AttendanceExceptionType as Type,
  LeaveStatus,
  DayPortion,
} from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { LOGGER } from '../src/common/logging/logger.js';
import { attendanceRecord } from './builders/attendance.js';
import { exceptionRow } from './builders/attendance-manager.js';
import { leaveRow } from './builders/leaves.js';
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
import { createPerson } from './helpers/people.js';
import { insertShift } from './helpers/schedule-shifts.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';
import { storeSetting } from './helpers/settings.js';

// add-attendance-records task 5.4 — P5.ATR.08 (the month's counts · AR3 ★ · P5-RULE-07) and P5.ATR.09 ("who is in"
// today · AR2 ★) · design D8. Monday 05/Oct/2026, 10:30 AM, the grace 0. Ma Hnin manages B3, Ko Zaw B1, U Kyaw Zin the
// company. The clock-ins are the real ones, so the shifts they attend are the matched ones.
type Count = Record<string, unknown> & { employee: { id: string } };
type Summary = { month: string; items: Count[] };
type Today = {
  date: string;
  items: {
    employee: { id: string };
    state: string;
    blocks: { starts_at: string; ends_at: string }[];
    record: { id: string } | null;
    open_exceptions: {
      id: string;
      exception_type: number;
      status: number;
      minutes: number | null;
    }[];
  }[];
};

let t: SeededApp;
let kyawZin: Caller;
let hnin: Caller;
let zaw: Caller;
let min: Caller;

const T = (time: string, date = '2026-10-05') => `${date}T${time}:00+06:30`;
const get = (caller: Caller, path: string) =>
  t.http.get(`/api/v1${path}`).set('Cookie', caller.cookie);
const answered = async (caller: Caller, path: string): Promise<unknown> => {
  const res = await get(caller, path);
  expect([res.status, res.body.code]).toStrictEqual([200, undefined]);
  return res.body;
};
const summary = async (caller: Caller, query: string) =>
  (await answered(caller, `/attendance/summary${query}`)) as Summary;
const today = async (caller: Caller, branch: string) =>
  (await answered(caller, `/attendance/today?branch_id=${branch}`)) as Today;
const itemOf = (page: Summary, employee: string) =>
  page.items.find((item) => item.employee.id === employee);
const stateOf = (page: Today) =>
  Object.fromEntries(page.items.map((item) => [item.employee.id, item.state]));

/** A real QR clock-in or clock-out at the door of the branch; `iso` is a full ISO time with its +06:30 (see `T`). */
async function clockAt(
  caller: Caller,
  branch: string,
  door: object,
  iso: string,
  direction: 'in' | 'out',
): Promise<void> {
  // `at` appends the +06:30 itself; `iso` already has it, so set the clock from the Date directly.
  t.clock?.set(new Date(iso));
  if (direction === 'in') {
    const read = await get(kyawZin, `/branches/${branch}/attendance-qr`);
    expect([read.status, read.body.code]).toStrictEqual([200, undefined]);
    const token = await tokenOf(t, branch, kyawZin);
    const res = await clockIn(t, caller, { qr_token: token, ...door });
    expect(res.status).toBe(201);
  } else {
    const res = await clockOut(t, caller, { ...door });
    expect(res.status).toBe(200);
  }
}

beforeAll(async () => {
  // The sessions are made at 9:00 AM so that a scenario may move the clock back to 10:05 AM.
  t = await startSeededApp({ now: new Date(T('09:00')) });
  [kyawZin, hnin, zaw, min] = await Promise.all([
    t.signIn('E001'),
    t.signIn('E002'),
    t.signIn('E003'),
    t.signIn('E005'),
  ]);
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  at(t, '2026-10-05T10:30:00');
  await resetAttendance(t);
  // hard-delete: CG-TEST-09 — each test builds its own leaves
  await t.prisma.leaves.deleteMany();
  await storeSetting(t, 'payroll.late_grace_minutes', 0);
});

describe("add-attendance-records · attendance · The month's counts per employee", () => {
  it("Scenario: Ko Min's October so far — 4 / 2 / 600 / 1 / 5 / 1 / 1 / 1 and the status counts", async () => {
    const days = ['2026-10-01', '2026-10-02', '2026-10-03', '2026-10-05'];
    const shifts: string[] = [];
    for (const day of days) shifts.push(await shiftAt(t, 'E005', B.B3, day, '10:00', '20:00'));
    // 03/Oct: a closed record entered by hand, 10:00 AM – 8:00 PM; 05/Oct: the real clock-in at 10:05 AM (LATE of 5).
    const closed = await attendanceRecord(t.prisma, {
      who: 'E005',
      branch: B.B3,
      in: T('10:00', '2026-10-03'),
      out: T('20:00', '2026-10-03'),
    });
    await clockAt(min, B.B3, AT_THE_DOOR, T('10:05'), 'in');
    await exceptionRow(t.prisma, {
      who: 'E005',
      branch: B.B3,
      date: '2026-10-01',
      type: Type.ABSENT,
      shiftId: shifts[0] ?? '',
      status: Status.EXCUSED,
    });
    await exceptionRow(t.prisma, {
      who: 'E005',
      branch: B.B3,
      date: '2026-10-02',
      type: Type.ABSENT,
      shiftId: shifts[1] ?? '',
    });
    await exceptionRow(t.prisma, {
      who: 'E005',
      branch: B.B3,
      date: '2026-10-03',
      type: Type.INCOMPLETE,
      recordId: closed,
    });
    at(t, '2026-10-05T10:30:00');

    const page = await summary(hnin, `?branch_id=${B.B3}&month=2026-10`);
    expect(page.month).toBe('2026-10');
    expect(itemOf(page, E.E005)).toMatchObject({
      scheduled_days: 4,
      present_days: 2,
      worked_minutes: 600,
      late_count: 1,
      late_minutes: 5,
      early_leave_count: 0,
      absent_days: 1,
      incomplete_count: 1,
      manual_count: 1,
      exceptions_by_status: { open: 3, excused: 1, confirmed: 0, leave: 0, void: 0 },
    });
  });

  it('the month defaults to the current one, and its dates after today are not counted', async () => {
    await shiftAt(t, 'E005', B.B3, '2026-10-05', '10:00', '20:00');
    await shiftAt(t, 'E005', B.B3, '2026-10-20', '10:00', '20:00');
    const page = await summary(hnin, `?branch_id=${B.B3}`);
    expect(page.month).toBe('2026-10');
    expect(itemOf(page, E.E005)).toMatchObject({ scheduled_days: 1 });
    const later = await summary(hnin, `?branch_id=${B.B3}&month=2026-11`);
    expect(later.items).toStrictEqual([]);
  });

  it('Scenario: Half a day — U Kyaw Zin attended his B1 block, his B3 shift has an OPEN ABSENT: absent_days 0.5', async () => {
    await shiftAt(t, 'E001', B.B1, '2026-10-05', '09:00', '13:00');
    const b3Shift = await shiftAt(t, 'E001', B.B3, '2026-10-05', '14:00', '18:00');
    await clockAt(
      kyawZin,
      B.B1,
      { latitude: 16.7804, longitude: 96.16, accuracy_meters: 15 },
      T('09:05'),
      'in',
    );
    at(t, '2026-10-05T18:30:00');
    await exceptionRow(t.prisma, {
      who: 'E001',
      branch: B.B3,
      date: '2026-10-05',
      type: Type.ABSENT,
      shiftId: b3Shift,
    });
    const page = await summary(kyawZin, '?month=2026-10');
    expect(itemOf(page, E.E001)).toMatchObject({
      scheduled_days: 1,
      present_days: 1,
      absent_days: 0.5,
    });
  });

  it("Ko Zaw's grants cover B1: B3 is an empty answer, and his own branch lists only his people", async () => {
    await shiftAt(t, 'E005', B.B3, '2026-10-05', '10:00', '20:00');
    const other = await summary(zaw, `?branch_id=${B.B3}`);
    expect([other.month, other.items]).toStrictEqual(['2026-10', []]);
    const own = await summary(zaw, '');
    expect(own.items.map((item) => item.employee.id)).not.toContain(E.E005);
  });

  it('employee_id narrows the answer to one employee', async () => {
    await shiftAt(t, 'E005', B.B3, '2026-10-05', '10:00', '20:00');
    await shiftAt(t, 'E004', B.B3, '2026-10-05', '09:00', '21:00');
    const page = await summary(hnin, `?branch_id=${B.B3}&employee_id=${E.E004}`);
    expect(page.items.map((item) => item.employee.id)).toStrictEqual([E.E004]);
  });

  it('a voided record is not present, and its worked minutes are not counted', async () => {
    await attendanceRecord(t.prisma, {
      who: 'E005',
      branch: B.B3,
      in: T('10:00', '2026-10-03'),
      out: T('20:00', '2026-10-03'),
      voided: true,
    });
    await shiftAt(t, 'E005', B.B3, '2026-10-03', '10:00', '20:00');
    const page = await summary(hnin, `?branch_id=${B.B3}`);
    expect(itemOf(page, E.E005)).toMatchObject({ present_days: 0, worked_minutes: 0 });
  });

  it('Scenario: 101 employees — the answer holds 100 and logs one warn line (D8)', async () => {
    const company = await t.prisma.companies.findFirstOrThrow({ select: { id: true } });
    for (let index = 0; index < 101; index += 1) {
      const person = await createPerson(t.prisma, company.id);
      await insertShift(t, {
        employee_id: person.employeeId,
        branch_id: B.B3,
        date: '2026-10-05',
        start: '09:00',
        end: '18:00',
        source: 2,
      });
    }
    const warn = vi.spyOn(t.app.get(LOGGER), 'warn');
    const page = await summary(kyawZin, `?branch_id=${B.B3}`);
    expect(page.items).toHaveLength(100);
    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({ cap: 100 }),
      expect.stringContaining('AttendanceBoard.summary'),
    );
    warn.mockRestore();
  });
});

describe('add-attendance-records · attendance · "Who is in" today', () => {
  const FIXTURE = FIXTURE_IDS.employees;

  it('Scenario: B3 at 10:30 AM — Ko Aung clocked_in, Ko Min clocked_in with his LATE of 12, Ma Hnin late, U Kyaw Zin not_yet; the others are not listed', async () => {
    await shiftAt(t, 'E004', B.B3, '2026-10-05', '09:00', '21:00');
    const minShift = await shiftAt(t, 'E005', B.B3, '2026-10-05', '10:00', '20:00');
    await shiftAt(t, 'E002', B.B3, '2026-10-05', '09:00', '18:00');
    await shiftAt(t, 'E001', B.B3, '2026-10-05', '14:00', '20:00');
    await attendanceRecord(t.prisma, { who: 'E004', branch: B.B3, in: T('08:55') });
    const record = await attendanceRecord(t.prisma, { who: 'E005', branch: B.B3, in: T('10:12') });
    const late = await exceptionRow(t.prisma, {
      who: 'E005',
      branch: B.B3,
      date: '2026-10-05',
      type: Type.LATE,
      minutes: 12,
      shiftId: minShift,
      recordId: record,
    });
    const page = await today(kyawZin, B.B3);
    expect(page.date).toBe('2026-10-05');
    expect(stateOf(page)).toStrictEqual({
      [FIXTURE.E004]: 'clocked_in',
      [FIXTURE.E002]: 'late',
      [FIXTURE.E005]: 'clocked_in',
      [FIXTURE.E001]: 'not_yet',
    });
    const ko = page.items.find((item) => item.employee.id === FIXTURE.E005);
    expect(ko).toMatchObject({
      record: { id: record },
      open_exceptions: [{ id: late, exception_type: Type.LATE, status: Status.OPEN, minutes: 12 }],
      blocks: [{ starts_at: T('10:00'), ends_at: T('20:00') }],
    });
    // By the first block's start, then by name: the two 9:00 AM blocks first, then Ko Min, then U Kyaw Zin.
    const order = page.items.map((item) => item.employee.id);
    expect(order.slice(0, 2).sort()).toStrictEqual([FIXTURE.E002, FIXTURE.E004].sort());
    expect(order.slice(2)).toStrictEqual([FIXTURE.E005, FIXTURE.E001]);
  });

  it('Scenario: On leave — an APPROVED leave of 05/Oct makes Ma Hnin on_leave; a PENDING one does too', async () => {
    await shiftAt(t, 'E002', B.B3, '2026-10-05', '09:00', '18:00');
    await shiftAt(t, 'E005', B.B3, '2026-10-05', '10:00', '20:00');
    await leaveRow(t.prisma, {
      employee: 'E002',
      start: '2026-10-05',
      status: LeaveStatus.APPROVED,
    });
    await leaveRow(t.prisma, { employee: 'E005', start: '2026-10-05' });
    expect(stateOf(await today(hnin, B.B3))).toStrictEqual({
      [FIXTURE.E002]: 'on_leave',
      [FIXTURE.E005]: 'on_leave',
    });
  });

  it('a morning leave does not cover a 2:00 PM block; a leave of another day does not either', async () => {
    await shiftAt(t, 'E001', B.B3, '2026-10-05', '14:00', '20:00');
    await shiftAt(t, 'E002', B.B3, '2026-10-05', '09:00', '18:00');
    await leaveRow(t.prisma, {
      employee: 'E001',
      start: '2026-10-05',
      portion: DayPortion.MORNING,
      status: LeaveStatus.APPROVED,
    });
    await leaveRow(t.prisma, {
      employee: 'E002',
      start: '2026-10-06',
      status: LeaveStatus.APPROVED,
    });
    expect(stateOf(await today(hnin, B.B3))).toStrictEqual({
      [FIXTURE.E001]: 'not_yet',
      [FIXTURE.E002]: 'late',
    });
  });

  it('absent, clocked_out and unscheduled_in; a voided record alone lists nobody', async () => {
    const aungShift = await shiftAt(t, 'E004', B.B3, '2026-10-05', '09:00', '10:00');
    await exceptionRow(t.prisma, {
      who: 'E004',
      branch: B.B3,
      date: '2026-10-05',
      type: Type.ABSENT,
      shiftId: aungShift,
    });
    await shiftAt(t, 'E005', B.B3, '2026-10-05', '09:00', '10:00');
    await attendanceRecord(t.prisma, {
      who: 'E005',
      branch: B.B3,
      in: T('09:00'),
      out: T('10:00'),
    });
    await attendanceRecord(t.prisma, { who: 'E002', branch: B.B3, in: T('09:30') });
    await attendanceRecord(t.prisma, {
      who: 'E001',
      branch: B.B3,
      in: T('09:00'),
      out: T('10:00'),
      voided: true,
    });
    expect(stateOf(await today(hnin, B.B3))).toStrictEqual({
      [FIXTURE.E004]: 'absent',
      [FIXTURE.E005]: 'clocked_out',
      [FIXTURE.E002]: 'unscheduled_in',
    });
  });

  it('the grace moves late to not_yet: 9:00 AM block, grace 90, 10:30 AM', async () => {
    await shiftAt(t, 'E002', B.B3, '2026-10-05', '09:00', '18:00');
    await storeSetting(t, 'payroll.late_grace_minutes', 90);
    expect(stateOf(await today(hnin, B.B3))).toStrictEqual({ [FIXTURE.E002]: 'not_yet' });
  });

  it("a record or shift of another branch is not listed: B1's U Kyaw Zin block is not on B3's board", async () => {
    await shiftAt(t, 'E001', B.B1, '2026-10-05', '09:00', '13:00');
    expect((await today(hnin, B.B3)).items).toStrictEqual([]);
  });
});
