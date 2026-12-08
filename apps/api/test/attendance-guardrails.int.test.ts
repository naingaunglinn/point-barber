import { PayrollRunStatus } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { attendanceRecord } from './builders/attendance.js';
import { B, type Caller, E, at, resetAttendance } from './helpers/attendance-clock.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';
import { statementsOf } from './helpers/statements.js';
import { storeSetting } from './helpers/settings.js';

// add-attendance-records task 3.1 — AttendanceGuardrails (P5-RULE-15 · P5-RULE-10 · owner C11 · design D2): nobody
// writes their own attendance (422 `self_action`, whatever codes they hold), nothing is written inside a finalized
// payroll period (423 `payroll_finalized` with `period`, the old and the new date of a correction both checked), and the
// payroll lock is taken before the attendance key. Monday 05/Oct/2026, 10:30 AM; September is FINALIZED.
const { users } = FIXTURE_IDS;
let t: SeededApp;
let hnin: Caller;
let kyawZin: Caller;

const T = (time: string, date = '2026-10-05') => `${date}T${time}:00+06:30`;
const post = (caller: Caller, path: string, body: object) =>
  t.http.post(`/api/v1${path}`).set('Cookie', caller.cookie).send(body);
const patch = (caller: Caller, path: string, body: object) =>
  t.http.patch(`/api/v1${path}`).set('Cookie', caller.cookie).send(body);
const stamp = async (id: string) =>
  (await t.prisma.attendance_records.findUniqueOrThrow({ where: { id } })).updated_at.toISOString();

beforeAll(async () => {
  t = await startSeededApp({ now: new Date(T('10:30')) });
  [kyawZin, hnin] = await Promise.all([t.signIn('E001'), t.signIn('E002')]);
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  at(t, '2026-10-05T10:30:00');
  await resetAttendance(t);
  // hard-delete: CG-TEST-09 — each test builds its own payroll runs
  await t.prisma.payroll_runs.deleteMany();
  await storeSetting(t, 'payroll.late_grace_minutes', 0);
});

async function finalizeSeptember(): Promise<void> {
  const company = await t.prisma.companies.findFirstOrThrow({ select: { id: true } });
  const when = new Date(T('09:00', '2026-10-01'));
  await t.prisma.payroll_runs.create({
    data: {
      id: '00000000-0000-7000-8000-0000000d0003',
      company_id: company.id,
      period_start: new Date('2026-09-01T00:00:00Z'),
      period_end: new Date('2026-09-30T00:00:00Z'),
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

describe('add-attendance-records · attendance · nobody writes their own attendance', () => {
  it("Ma Hnin's own record: manual entry, clock-out, correction and void each answer 422 self_action", async () => {
    const own = await attendanceRecord(t.prisma, { who: 'E002', branch: B.B3, in: T('09:00') });
    const answers = [
      await post(hnin, '/attendance/records', {
        employee_id: E.E002,
        branch_id: B.B3,
        clock_in_at: T('10:05', '2026-10-04'),
        manual_reason: 1,
      }),
      await post(hnin, `/attendance/records/${own}/clock-out`, {
        clock_out_at: T('10:00'),
        reason: 'Left early',
      }),
      await patch(hnin, `/attendance/records/${own}`, {
        clock_in_at: T('08:50'),
        correction_reason: 'Arrived early',
        expected_updated_at: await stamp(own),
      }),
      await post(hnin, `/attendance/records/${own}/void`, { void_reason: 'Wrong day' }),
    ];
    expect(answers.map((res) => [res.status, res.body.code])).toStrictEqual(
      Array.from({ length: 4 }, () => [422, 'self_action']),
    );
    const row = await t.prisma.attendance_records.findUniqueOrThrow({ where: { id: own } });
    expect([row.clock_out_at, row.voided_at, row.corrected_at]).toStrictEqual([null, null, null]);
    expect(await t.prisma.attendance_records.count()).toBe(1);
  });

  it("U Kyaw Zin's own record is refused too, whatever his company grants", async () => {
    const res = await post(kyawZin, '/attendance/records', {
      employee_id: E.E001,
      branch_id: B.B3,
      clock_in_at: T('09:00', '2026-10-04'),
      manual_reason: 1,
    });
    expect([res.status, res.body.code]).toStrictEqual([422, 'self_action']);
  });

  it('the admin may write for Ma Hnin', async () => {
    const own = await attendanceRecord(t.prisma, { who: 'E002', branch: B.B3, in: T('09:00') });
    const res = await post(kyawZin, `/attendance/records/${own}/void`, {
      void_reason: 'Wrong day',
    });
    expect(res.status).toBe(200);
  });
});

describe('add-attendance-records · attendance · a finalized payroll period is frozen', () => {
  it("correcting Ko Min's 30/Sep record answers 423 with the period", async () => {
    await finalizeSeptember();
    const id = await attendanceRecord(t.prisma, {
      who: 'E005',
      branch: B.B3,
      in: T('10:05', '2026-09-30'),
      out: T('20:00', '2026-09-30'),
    });
    const res = await patch(hnin, `/attendance/records/${id}`, {
      clock_in_at: T('10:00', '2026-09-30'),
      correction_reason: 'Shop log',
      expected_updated_at: await stamp(id),
    });
    expect([res.status, res.body.code]).toStrictEqual([423, 'payroll_finalized']);
    expect(res.body.context).toMatchObject({
      employee_id: E.E005,
      period: { start: '2026-09-01', end: '2026-09-30' },
    });
  });

  it('moving a 01/Oct 00:10 AM record into 30/Sep 11:50 PM answers 423 (the new date is checked)', async () => {
    await finalizeSeptember();
    const id = await attendanceRecord(t.prisma, {
      who: 'E005',
      branch: B.B3,
      in: T('00:10', '2026-10-01'),
      out: T('02:00', '2026-10-01'),
    });
    const res = await patch(hnin, `/attendance/records/${id}`, {
      clock_in_at: T('23:50', '2026-09-30'),
      correction_reason: 'Worked past midnight',
      expected_updated_at: await stamp(id),
    });
    expect([res.status, res.body.code]).toStrictEqual([423, 'payroll_finalized']);
  });

  it('a manual entry, a manual clock-out and a void of a 30/Sep record answer 423', async () => {
    await finalizeSeptember();
    const open = await attendanceRecord(t.prisma, {
      who: 'E005',
      branch: B.B3,
      in: T('10:05', '2026-09-30'),
    });
    const answers = [
      await post(hnin, '/attendance/records', {
        employee_id: E.E004,
        branch_id: B.B3,
        clock_in_at: T('09:00', '2026-09-30'),
        manual_reason: 1,
      }),
      await post(hnin, `/attendance/records/${open}/clock-out`, {
        clock_out_at: T('20:00', '2026-09-30'),
        reason: 'Forgot',
      }),
      await post(hnin, `/attendance/records/${open}/void`, { void_reason: 'Wrong day' }),
    ];
    expect(answers.map((res) => [res.status, res.body.code])).toStrictEqual(
      Array.from({ length: 3 }, () => [423, 'payroll_finalized']),
    );
  });
});

describe('add-attendance-records · attendance · the lock order', () => {
  it('a correction takes the shared payroll lock before the attendance key', async () => {
    const id = await attendanceRecord(t.prisma, {
      who: 'E005',
      branch: B.B3,
      in: T('10:05'),
      out: T('10:20'),
    });
    const body = {
      clock_in_at: T('10:00'),
      correction_reason: 'Shop log',
      expected_updated_at: await stamp(id),
    };
    let status = 0;
    const sql = await statementsOf(async () => {
      status = (await patch(hnin, `/attendance/records/${id}`, body)).status;
    });
    expect(status).toBe(200);
    const payroll = sql.findIndex((line) => line.includes('pg_advisory_xact_lock_shared'));
    const attendance = sql.findIndex((line) => /pg_advisory_xact_lock\(/.test(line));
    const row = sql.findIndex((line) => /FROM attendance_records[^;]*FOR UPDATE/s.test(line));
    expect(payroll).toBeGreaterThanOrEqual(0);
    expect(attendance).toBeGreaterThan(payroll);
    expect(row).toBeGreaterThan(attendance);
  });
});
