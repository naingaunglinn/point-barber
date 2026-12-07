import { PayrollRunStatus } from '@point/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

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
import { type SeededApp, startSeededApp } from './helpers/seeded.js';
import { storeSetting } from './helpers/settings.js';

// add-attendance-clock task 3.6 — a clock-in closes the open record first (P5-RULE-13 · design D4 · owner
// C10): the auto switch to another branch (at the end of its block, or now with EARLY_LEAVE), and the stale
// close of a record from an earlier date (INCOMPLETE once, none inside a finalized run, never before the
// clock-in). Monday 05/Oct/2026; U Kyaw Zin works B1 9:00 AM – 1:00 PM and B3 2:00 PM – 6:00 PM.
type Res = {
  id: string;
  business_date: string;
  late_minutes: number;
  warnings: { code: string; params?: Record<string, unknown> }[];
};

let t: SeededApp;
let admin: Caller;
let min: Caller;
let tokens: Record<'B1' | 'B3', string>;

const AT_B1_DOOR = { latitude: 16.78, longitude: 96.16, accuracy_meters: 15 };
const inB1 = () => clockIn(t, admin, { qr_token: tokens.B1, ...AT_B1_DOOR });
const inB3 = (caller: Caller) => clockIn(t, caller, { qr_token: tokens.B3, ...AT_THE_DOOR });
const recordsOf = (who: keyof typeof E) =>
  t.prisma.attendance_records.findMany({
    where: { employee_id: E[who] },
    orderBy: { clock_in_at: 'asc' },
  });
const exceptionsOf = (who: keyof typeof E) =>
  t.prisma.attendance_exceptions.findMany({ where: { employee_id: E[who] } });

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T08:58:00+06:30') });
  [admin, min] = await Promise.all([t.signIn('E001'), t.signIn('E005')]);
  tokens = { B1: await tokenOf(t, B.B1, admin), B3: await tokenOf(t, B.B3, admin) };
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  await resetAttendance(t);
  await storeSetting(t, 'payroll.late_grace_minutes', 0);
  at(t, '2026-10-05T08:58:00');
  await shiftAt(t, 'E001', B.B1, '2026-10-05', '09:00', '13:00');
  await shiftAt(t, 'E001', B.B3, '2026-10-05', '14:00', '18:00');
});

describe('add-attendance-clock · attendance · The auto switch to another branch', () => {
  it('after the morning block: the B1 record closes at 1:00 PM by the automatic rule', async () => {
    expect((await inB1()).status).toBe(201);
    at(t, '2026-10-05T13:55:00');
    const res = await inB3(admin);
    expect(res.status).toBe(201);
    const body = res.body as Res;
    const [b1, b3] = await recordsOf('E001');
    expect(b1?.clock_out_at).toEqual(new Date('2026-10-05T13:00:00+06:30'));
    expect(b1?.clock_out_source).toBe(3);
    expect(b1?.clock_out_latitude).toBeNull();
    expect(b3?.late_minutes).toBe(0);
    expect(body.warnings).toStrictEqual([
      {
        code: 'previous_record_closed',
        params: {
          record_id: b1?.id,
          branch_id: b1?.branch_id,
          clock_out_at: '2026-10-05T13:00:00+06:30',
        },
      },
    ]);
    expect(await exceptionsOf('E001')).toHaveLength(0);
    const rows = await auditOf(t, res);
    expect(rows.map((row) => row.action).sort()).toStrictEqual([
      'attendance.auto_switch',
      'attendance.clock_in',
    ]);
    const switched = rows.find((row) => row.action === 'attendance.auto_switch');
    expect(switched?.entity_id).toBe(b1?.id);
    expect(switched?.branch_id).toBe(B.B1);
  });

  it('leaving the block early: closed now by the person, EARLY_LEAVE of 30 minutes', async () => {
    await inB1();
    at(t, '2026-10-05T12:30:00');
    const res = await inB3(admin);
    expect(res.status).toBe(201);
    const [b1, b3] = await recordsOf('E001');
    expect(b1?.clock_out_at).toEqual(new Date('2026-10-05T12:30:00+06:30'));
    expect(b1?.clock_out_source).toBe(1);
    expect(b1?.early_leave_minutes).toBe(30);
    expect(await exceptionsOf('E001')).toMatchObject([
      { exception_type: 2, status: 1, minutes: 30, attendance_record_id: b1?.id },
    ]);
    expect(b3?.late_minutes).toBe(0);
    expect(b3?.schedule_shift_id).not.toBeNull();
  });
});

describe('add-attendance-clock · attendance · A stale open record is closed at the next clock-in', () => {
  const saturday = (clockIn_: string, shift?: [string, string]) =>
    (async () => {
      const entered = await t.prisma.users.findFirstOrThrow({
        where: { email: 'hnin@point.test' },
      });
      const shiftId =
        shift === undefined
          ? null
          : await shiftAt(t, 'E005', B.B3, '2026-10-03', shift[0], shift[1]);
      const id = '00000000-0000-7000-8000-0000000b0003';
      await t.prisma.attendance_records.create({
        data: {
          id,
          employee_id: E.E005,
          branch_id: B.B3,
          business_date: new Date(`${clockIn_.slice(0, 10)}T00:00:00Z`),
          clock_in_at: new Date(clockIn_),
          method: 2,
          manual_reason: 1,
          entered_by_user_id: entered.id,
          schedule_shift_id: shiftId,
        },
      });
      return id;
    })();

  it('Saturday 03/Oct: closed at the block end 8:00 PM, one INCOMPLETE, the new record created', async () => {
    const id = await saturday('2026-10-03T10:00:00+06:30', ['10:00', '20:00']);
    await shiftAt(t, 'E005', B.B3, '2026-10-05', '10:00', '20:00');
    at(t, '2026-10-05T09:58:00');
    const res = await inB3(min);
    expect(res.status).toBe(201);
    const closed = await t.prisma.attendance_records.findUniqueOrThrow({ where: { id } });
    expect(closed.clock_out_at).toEqual(new Date('2026-10-03T20:00:00+06:30'));
    expect(closed.clock_out_source).toBe(3);
    const incomplete = await exceptionsOf('E005');
    expect(incomplete).toHaveLength(1);
    expect(incomplete[0]).toMatchObject({
      exception_type: 4,
      status: 1,
      minutes: null,
      attendance_record_id: id,
    });
    expect((res.body as Res).warnings[0]).toMatchObject({ code: 'previous_record_closed' });
    expect(await recordsOf('E005')).toHaveLength(2);
  });

  it('a record with no block, clocked in at 23:59:30, closes at 23:59:59 — never before its clock-in', async () => {
    const id = await saturday('2026-10-03T23:59:30+06:30');
    at(t, '2026-10-05T09:58:00');
    const res = await inB3(min);
    expect(res.status).toBe(201);
    const closed = await t.prisma.attendance_records.findUniqueOrThrow({ where: { id } });
    expect(closed.clock_out_at).toEqual(new Date('2026-10-03T23:59:59+06:30'));
    expect(closed.clock_out_source).toBe(3);
  });

  it('a second stale close never writes a second INCOMPLETE for one record', async () => {
    const id = await saturday('2026-10-03T10:00:00+06:30', ['10:00', '20:00']);
    await t.prisma.attendance_exceptions.create({
      data: {
        id: '00000000-0000-7000-8000-0000000c0001',
        employee_id: E.E005,
        branch_id: B.B3,
        business_date: new Date('2026-10-03T00:00:00Z'),
        exception_type: 4,
        attendance_record_id: id,
        status: 1,
      },
    });
    at(t, '2026-10-05T09:58:00');
    expect((await inB3(min)).status).toBe(201);
    expect(await exceptionsOf('E005')).toHaveLength(1);
  });

  it('inside a FINALIZED run (01/Sep – 30/Sep): closed at 30/Sep 8:00 PM, no exception', async () => {
    const admin_ = await t.prisma.users.findFirstOrThrow({ select: { id: true } });
    const company = await t.prisma.companies.findFirstOrThrow({ select: { id: true } });
    const stamp = new Date('2026-10-01T09:00:00+06:30');
    await t.prisma.payroll_runs.create({
      data: {
        id: '00000000-0000-7000-8000-0000000d0001',
        company_id: company.id,
        period_start: new Date('2026-09-01T00:00:00Z'),
        period_end: new Date('2026-09-30T00:00:00Z'),
        status: PayrollRunStatus.FINALIZED,
        calculated_at: stamp,
        calculated_by_user_id: admin_.id,
        rules_snapshot: {},
        finalized_at: stamp,
        finalized_by_user_id: admin_.id,
        created_by_user_id: admin_.id,
      },
    });
    const shift = await shiftAt(t, 'E005', B.B3, '2026-09-30', '10:00', '20:00');
    const entered = await t.prisma.users.findFirstOrThrow({ where: { email: 'hnin@point.test' } });
    const id = '00000000-0000-7000-8000-0000000b0030';
    await t.prisma.attendance_records.create({
      data: {
        id,
        employee_id: E.E005,
        branch_id: B.B3,
        business_date: new Date('2026-09-30T00:00:00Z'),
        clock_in_at: new Date('2026-09-30T10:00:00+06:30'),
        method: 2,
        manual_reason: 1,
        entered_by_user_id: entered.id,
        schedule_shift_id: shift,
      },
    });
    at(t, '2026-10-05T09:58:00');
    expect((await inB3(min)).status).toBe(201);
    const closed = await t.prisma.attendance_records.findUniqueOrThrow({ where: { id } });
    expect(closed.clock_out_at).toEqual(new Date('2026-09-30T20:00:00+06:30'));
    expect(closed.clock_out_source).toBe(3);
    expect(await exceptionsOf('E005')).toHaveLength(0);
    // hard-delete: CG-TEST-09 — the finalized run would refuse every other test of this file
    await t.prisma.payroll_runs.deleteMany({
      where: { id: '00000000-0000-7000-8000-0000000d0001' },
    });
  });
});
