import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { Attendance } from '../src/modules/scheduling/index.js';
import {
  AT_THE_DOOR,
  B,
  type Caller,
  E,
  at,
  clockIn,
  resetAttendance,
  shiftAt,
  tokenOf,
} from './helpers/attendance-clock.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';
import { storeSetting } from './helpers/settings.js';

// add-attendance-clock tasks 4.2 – 4.4 — the own status (P5.ATT.01), the own list (P5.ATT.04 · AC5 ★), the two
// operational reads (P5-RULE-18) and `/me.today_branch_id` (AC1 ★). Monday 05/Oct/2026.
type Status = {
  mode: Record<string, unknown>;
  open_record: { id: string; branch_id: string } | null;
  today_blocks: { branch_id: string; starts_at: string; ends_at: string; shift_ids: string[] }[];
  branches: { id: string; radius_meters: number; has_location: boolean }[];
};
type Own = {
  items: { id: string; business_date: string; voided_at: string | null }[];
  exceptions: { exception_type: number; payroll_effect: string; status: number; locked: boolean }[];
};

let t: SeededApp;
let admin: Caller;
let aung: Caller;
let min: Caller;
let htet: Caller;
let b3 = '';
let b1 = '';

const get = (caller: Caller, path: string) =>
  t.http.get(`/api/v1${path}`).set('Cookie', caller.cookie);
const todayBranch = async (caller: Caller): Promise<unknown> =>
  (await get(caller, '/me')).body.today_branch_id;
const manual = async (
  who: keyof typeof E,
  date: string,
  from: string,
  out?: string,
  voided = false,
) => {
  const entered = await t.prisma.users.findFirstOrThrow({ where: { email: 'hnin@point.test' } });
  return t.prisma.attendance_records.create({
    data: {
      id: `00000000-0000-7000-8000-${Math.abs(hash(`${who}${date}${from}`))
        .toString()
        .padStart(12, '0')}`,
      employee_id: E[who],
      branch_id: B.B3,
      business_date: new Date(`${date}T00:00:00Z`),
      clock_in_at: new Date(`${date}T${from}:00+06:30`),
      clock_out_at: out === undefined ? null : new Date(`${date}T${out}:00+06:30`),
      clock_out_source: out === undefined ? null : 2,
      method: 2,
      manual_reason: 1,
      entered_by_user_id: entered.id,
      voided_at: voided ? new Date(`${date}T${from}:00+06:30`) : null,
      voided_by_user_id: voided ? entered.id : null,
      void_reason: voided ? 'Entered by mistake' : null,
      ...(out !== undefined && !voided
        ? {
            corrected_at: new Date(`${date}T${out}:00+06:30`),
            corrected_by_user_id: entered.id,
            correction_reason: 'Left on time',
          }
        : {}),
    },
  });
};
const hash = (text: string): number =>
  [...text].reduce((total, char) => (total * 31 + char.charCodeAt(0)) % 999_999_999, 7);

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T08:50:00+06:30') });
  [admin, aung, min, htet] = await Promise.all([
    t.signIn('E001'),
    t.signIn('E004'),
    t.signIn('E005'),
    t.signIn('E006'),
  ]);
  b3 = await tokenOf(t, B.B3, admin);
  b1 = await tokenOf(t, B.B1, admin);
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  await resetAttendance(t);
  await storeSetting(t, 'attendance.qr_required', true);
  await storeSetting(t, 'payroll.late_grace_minutes', 0);
  at(t, '2026-10-05T08:50:00');
  await shiftAt(t, 'E004', B.B3, '2026-10-05', '09:00', '21:00');
});

describe('add-attendance-clock · attendance · The own status feeds the clock screen', () => {
  it('before clocking in at 8:50 AM: the mode, no open record, one block, B3 with its radius', async () => {
    const res = await get(aung, '/me/attendance/status');
    expect(res.status).toBe(200);
    const status = res.body as Status;
    expect(status.mode).toStrictEqual({
      qr_required: true,
      gps_required: true,
      manual_only: false,
      max_gps_accuracy_meters: 100,
    });
    expect(status.open_record).toBeNull();
    expect(status.today_blocks).toMatchObject([
      {
        branch_id: B.B3,
        starts_at: '2026-10-05T09:00:00+06:30',
        ends_at: '2026-10-05T21:00:00+06:30',
      },
    ]);
    expect(status.today_blocks[0]?.shift_ids).toHaveLength(1);
    expect(status.branches).toMatchObject([{ id: B.B3, radius_meters: 100, has_location: true }]);
    expect(JSON.stringify(status.branches)).not.toMatch(/latitude|longitude/);
  });

  it('manual-only mode shows manual_only', async () => {
    await storeSetting(t, 'attendance.qr_required', false);
    const res = await get(aung, '/me/attendance/status');
    expect((res.body as Status).mode).toMatchObject({ qr_required: false, manual_only: true });
  });

  it('after the clock-in the open record is the status', async () => {
    const inRes = await clockIn(t, aung, { qr_token: b3, ...AT_THE_DOOR });
    const status = (await get(aung, '/me/attendance/status')).body as Status;
    expect(status.open_record?.id).toBe((inRes.body as { id: string }).id);
  });

  it("U Kyaw Zin's three branches and two blocks", async () => {
    await shiftAt(t, 'E001', B.B1, '2026-10-05', '09:00', '13:00');
    await shiftAt(t, 'E001', B.B3, '2026-10-05', '14:00', '18:00');
    const status = (await get(admin, '/me/attendance/status')).body as Status;
    expect(status.today_blocks.map((block) => block.branch_id)).toStrictEqual([B.B1, B.B3]);
    expect(status.branches.map((branch) => branch.id).sort()).toStrictEqual(
      [B.B1, B.B2, B.B3].sort(),
    );
    expect(status.branches.find((branch) => branch.id === B.B2)?.has_location).toBe(false);
  });
});

describe('add-attendance-clock · attendance · Staff read their own attendance', () => {
  it("Ko Min's month: 05/Oct first then 03/Oct, the voided one marked, the exceptions with their effect", async () => {
    const saturday = await manual('E005', '2026-10-03', '10:00');
    const voided = await manual('E005', '2026-10-01', '10:00', '18:00', true);
    await shiftAt(t, 'E005', B.B3, '2026-10-05', '10:00', '20:00');
    at(t, '2026-10-05T10:12:00');
    const res = await clockIn(t, min, { qr_token: b3, ...AT_THE_DOOR });
    expect(res.status).toBe(201);
    const own = (await get(min, '/me/attendance')).body as Own;
    expect(own.items.map((item) => item.business_date)).toStrictEqual([
      '2026-10-05',
      '2026-10-03',
      '2026-10-01',
    ]);
    expect(own.items.find((item) => item.id === voided.id)?.voided_at).not.toBeNull();
    expect(own.items.find((item) => item.id === saturday.id)?.voided_at).toBeNull();
    const types = own.exceptions.map((row) => [row.exception_type, row.payroll_effect]).sort();
    expect(types).toStrictEqual([
      [1, 'deducted'],
      [4, 'not_deductible'],
    ]);
    expect(own.exceptions.every((row) => !row.locked)).toBe(true);
  });

  it("another employee's records are never included", async () => {
    await clockIn(t, aung, { qr_token: b3, ...AT_THE_DOOR });
    const own = (await get(min, '/me/attendance')).body as Own;
    expect(own.items).toHaveLength(0);
  });

  it('31 dates pass, 32 are refused on to; the wrong way round is end_before_start', async () => {
    expect((await get(min, '/me/attendance?from=2026-09-05&to=2026-10-05')).status).toBe(200);
    const long = await get(min, '/me/attendance?from=2026-09-04&to=2026-10-05');
    expect(long.status).toBe(400);
    expect(long.body).toMatchObject({ code: 'validation', errors: [{ field: 'to' }] });
    const back = await get(min, '/me/attendance?from=2026-10-05&to=2026-10-01');
    expect(back.status).toBe(400);
    expect(back.body).toMatchObject({ errors: [{ field: 'to', code: 'end_before_start' }] });
  });

  it('101 records answer 100', async () => {
    const entered = await t.prisma.users.findFirstOrThrow({ where: { email: 'hnin@point.test' } });
    const rows = Array.from({ length: 101 }, (_, index) => ({
      id: `00000000-0000-7000-8000-${String(900_000 + index).padStart(12, '0')}`,
      employee_id: E.E005,
      branch_id: B.B3,
      business_date: new Date('2026-10-02T00:00:00Z'),
      clock_in_at: new Date(Date.parse('2026-10-02T00:00:00+06:30') + index * 600_000),
      clock_out_at: new Date(Date.parse('2026-10-02T00:00:00+06:30') + index * 600_000 + 60_000),
      clock_out_source: 2,
      method: 2,
      manual_reason: 1,
      entered_by_user_id: entered.id,
    }));
    await t.prisma.attendance_records.createMany({ data: rows });
    const own = (await get(min, '/me/attendance?from=2026-10-01&to=2026-10-05')).body as Own;
    expect(own.items).toHaveLength(100);
  });
});

describe('add-attendance-clock · attendance · The operational reads and today_branch_id', () => {
  it('openRecordsAt(B3) lists Ko Aung then Ko Min, openRecordOf gives U Kyaw Zin his B1 record', async () => {
    await shiftAt(t, 'E001', B.B1, '2026-10-05', '08:00', '13:00');
    await shiftAt(t, 'E005', B.B3, '2026-10-05', '10:00', '20:00');
    at(t, '2026-10-05T08:55:00');
    await clockIn(t, aung, { qr_token: b3, ...AT_THE_DOOR });
    at(t, '2026-10-05T10:12:00');
    await clockIn(t, min, { qr_token: b3, ...AT_THE_DOOR });
    await clockIn(t, admin, {
      qr_token: b1,
      latitude: 16.78,
      longitude: 96.16,
      accuracy_meters: 15,
    });
    const attendance = t.app.get(Attendance);
    const here = await attendance.openRecordsAt(t.prisma, B.B3);
    expect(here.map((row) => row.employee_id)).toStrictEqual([E.E004, E.E005]);
    expect((await attendance.openRecordOf(t.prisma, E.E001))?.branch_id).toBe(B.B1);
  });

  it('Ko Aung clocked in at B3 → B3', async () => {
    await clockIn(t, aung, { qr_token: b3, ...AT_THE_DOOR });
    expect(await todayBranch(aung)).toBe(B.B3);
  });

  it('U Kyaw Zin (B1 9–1, B3 2–6) not clocked in: B1 at 8:00 AM, B3 at 1:30 PM and 7:00 PM', async () => {
    await shiftAt(t, 'E001', B.B1, '2026-10-05', '09:00', '13:00');
    await shiftAt(t, 'E001', B.B3, '2026-10-05', '14:00', '18:00');
    const seen: unknown[] = [];
    for (const time of ['08:00', '13:30', '19:00']) {
      at(t, `2026-10-05T${time}:00`);
      seen.push(await todayBranch(admin));
    }
    expect(seen).toStrictEqual([B.B1, B.B3, B.B3]);
  });

  it('Ko Htet with no shift and no record: null; Ko Min with only a Saturday record open: his block today', async () => {
    expect(await todayBranch(htet)).toBeNull();
    await manual('E005', '2026-10-03', '10:00');
    await shiftAt(t, 'E005', B.B1, '2026-10-05', '09:00', '20:00');
    expect(await todayBranch(min)).toBe(B.B1);
  });
});
