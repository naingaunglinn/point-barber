import { AttendanceExceptionStatus, AttendanceExceptionType } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { TransactionRunner } from '../src/common/database/transaction-runner.js';
import { AttendanceDetector } from '../src/modules/scheduling/attendance/attendance-detector.js';
import { exceptionRow } from './builders/attendance-manager.js';
import { B, type Caller, E, at, resetAttendance, shiftAt } from './helpers/attendance-clock.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';
import { storeSetting } from './helpers/settings.js';

// add-attendance-records — owner AR11 = A (explicit, 08/Dec/2026): "a manager's VOID stands; no re-created OPEN ABSENT,
// no surprise deduction", for every automatic re-detection and not only the 15-minute job (P5-RULE-14). Monday
// 05/Oct/2026, 6:15 PM; Ko Aung's 03/Oct shift 9:00 AM – 9:00 PM has no record and his ABSENT was VOIDed by Ma Hnin.
const { users } = FIXTURE_IDS;
let t: SeededApp;
let hnin: Caller;

const T = (time: string, date = '2026-10-05') => `${date}T${time}:00+06:30`;
const rowsOf = () =>
  t.prisma.attendance_exceptions.findMany({
    where: { employee_id: E.E004, business_date: new Date('2026-10-03T00:00:00Z') },
    orderBy: [{ detected_at: 'asc' }, { id: 'asc' }],
  });

beforeAll(async () => {
  t = await startSeededApp({ now: new Date(T('18:15')) });
  hnin = await t.signIn('E002');
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  at(t, '2026-10-05T18:15:00');
  await resetAttendance(t);
  await storeSetting(t, 'payroll.late_grace_minutes', 0);
});

async function voidedAbsent(reason: string) {
  const shift = await shiftAt(t, 'E004', B.B3, '2026-10-03', '09:00', '21:00');
  return exceptionRow(t.prisma, {
    who: 'E004',
    branch: B.B3,
    date: '2026-10-03',
    type: AttendanceExceptionType.ABSENT,
    shiftId: shift,
    status: AttendanceExceptionStatus.VOID,
    reason,
  });
}

describe("add-attendance-records · attendance · A person's VOID stands through every re-detection", () => {
  it("a manager's write on Ko Aung's day does not bring the voided ABSENT back", async () => {
    const voided = await voidedAbsent('He was here, the phone was at home');
    // Ma Hnin enters his day by hand, then voids the entry: the shift holds again with no record.
    const entered = await t.http
      .post('/api/v1/attendance/records')
      .set('Cookie', hnin.cookie)
      .send({
        employee_id: E.E004,
        branch_id: B.B3,
        clock_in_at: T('09:00', '2026-10-03'),
        clock_out_at: T('21:00', '2026-10-03'),
        manual_reason: 9,
        manual_note: 'Phone left at home',
      });
    expect(entered.status).toBe(201);
    const gone = await t.http
      .post(`/api/v1/attendance/records/${entered.body.id}/void`)
      .set('Cookie', hnin.cookie)
      .send({ void_reason: 'Entered by mistake' });
    expect(gone.status).toBe(200);
    expect((await rowsOf()).map((row) => [row.id, row.status])).toStrictEqual([
      [voided, AttendanceExceptionStatus.VOID],
    ]);
  });

  it("a plain re-detection of the date writes no ABSENT after a person's VOID, but one after the system's own VOID", async () => {
    const redetect = () =>
      t.app.get(TransactionRunner).run((tx) =>
        t.app.get(AttendanceDetector).redetect(tx, {
          employee_id: E.E004,
          dates: ['2026-10-03'],
          actor_user_id: users.E002,
        }),
      );
    const person = await voidedAbsent('He was here, the phone was at home');
    await redetect();
    expect((await rowsOf()).map((row) => [row.id, row.status])).toStrictEqual([
      [person, AttendanceExceptionStatus.VOID],
    ]);
    await resetAttendance(t);
    await voidedAbsent('Schedule / attendance changed');
    await redetect();
    expect((await rowsOf()).map((row) => row.status)).toStrictEqual([
      AttendanceExceptionStatus.VOID,
      AttendanceExceptionStatus.OPEN,
    ]);
  });
});
