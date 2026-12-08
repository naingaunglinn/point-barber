import { ScopeType } from '@point/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { attendanceRecord } from './builders/attendance.js';
import { evidenceVisit } from './builders/attendance-manager.js';
import {
  AT_THE_DOOR,
  B,
  type Caller,
  E,
  at,
  clockIn,
  shiftAt,
  tokenOf,
} from './helpers/attendance-clock.js';
import { assignRole } from './helpers/roles.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-attendance-records tasks 2.2 – 2.4 — the managers' reads of records (P5.ATR.01 · P5.ATR.02 · P5.ATR.07 ·
// P5-RULE-13 · P5-RULE-18 · CG-SEC-07 · AR8 ★ · reading 11). Monday 05/Oct/2026. The clock-ins are the real ones, so
// the distances are the ones the clock measured.
type Item = Record<string, unknown> & { id: string; employee: { id: string } };
type Page = { items: Item[]; next_cursor: string | null };
type Evidence = {
  employee: { id: string };
  visits: { visit_id: string; branch_id: string; role: string; started_at: string }[];
  shifts: { id: string; branch_id: string; starts_at: string }[];
  records: { id: string }[];
};

let t: SeededApp;
let kyawZin: Caller;
let hnin: Caller;
let zaw: Caller;
let aung: Caller;
let min: Caller;
let viewer: Caller;
let b3 = '';
let b1 = '';
const B1_DOOR = { latitude: 16.7804, longitude: 96.16, accuracy_meters: 15 } as const;

const get = (caller: Caller, path: string) =>
  t.http.get(`/api/v1${path}`).set('Cookie', caller.cookie);
const ids = (page: Page) => page.items.map((item) => item.employee.id);

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T08:55:00+06:30') });
  [kyawZin, hnin, zaw, aung, min] = await Promise.all([
    t.signIn('E001'),
    t.signIn('E002'),
    t.signIn('E003'),
    t.signIn('E004'),
    t.signIn('E005'),
  ]);
  await assignRole(t.prisma, {
    name: 'Attendance viewer',
    employeeId: E.E007,
    codes: ['attendance.view'],
    scope: ScopeType.BRANCHES,
    branchIds: [B.B3],
  });
  viewer = await t.signIn('E007');
  b3 = await tokenOf(t, B.B3, kyawZin);
  b1 = await tokenOf(t, B.B1, kyawZin);
  at(t, '2026-10-05T08:30:00');
  await clockIn(t, kyawZin, { qr_token: b1, ...B1_DOOR });
  at(t, '2026-10-05T08:55:00');
  await clockIn(t, aung, { qr_token: b3, ...AT_THE_DOOR });
  at(t, '2026-10-05T10:12:00');
  await clockIn(t, min, { qr_token: b3, ...AT_THE_DOOR });
  at(t, '2026-10-05T10:30:00');
});
afterAll(async () => {
  await t.close();
});

describe('add-attendance-records · attendance · The records list shows distances only, within the caller’s branches', () => {
  it('Scenario: Ma Hnin’s today — Ko Min then Ko Aung, distance 44, no coordinate member, not the B1 record', async () => {
    const res = await get(hnin, '/attendance/records');
    expect(res.status).toBe(200);
    const page = res.body as Page;
    expect(ids(page)).toStrictEqual([E.E005, E.E004]);
    for (const item of page.items) {
      expect(item.clock_in_distance_meters).toBe(44);
      expect(Object.keys(item).filter((key) => /lati|long/.test(key))).toStrictEqual([]);
      expect(item).toMatchObject({ corrected: false, voided: false, method: 1 });
    }
    expect(page.next_cursor).toBeNull();
  });

  it('U Kyaw Zin, whose grants cover every branch, sees the B1 record too, newest first', async () => {
    const page = (await get(kyawZin, '/attendance/records')).body as Page;
    expect(ids(page)).toStrictEqual([E.E005, E.E004, E.E001]);
  });

  it('Scenario: Another branch — Ko Zaw asks for B3 and gets 200 with no item', async () => {
    const res = await get(zaw, `/attendance/records?branch_id=${B.B3}`);
    expect([res.status, (res.body as Page).items]).toStrictEqual([200, []]);
  });

  it('Scenario: Without a code — Ko Aung is refused with context.required', async () => {
    const res = await get(aung, '/attendance/records');
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ code: 'forbidden', context: { required: 'attendance.view' } });
  });

  it('filters: method, open, employee_id, include_voided; dates default to today and `to` to `from`', async () => {
    const voided = await attendanceRecord(t.prisma, {
      who: 'E005',
      branch: B.B3,
      in: '2026-10-05T08:00:00+06:30',
      out: '2026-10-05T08:30:00+06:30',
      voided: true,
    });
    const manualYesterday = await attendanceRecord(t.prisma, {
      who: 'E004',
      branch: B.B3,
      in: '2026-10-04T09:00:00+06:30',
      out: '2026-10-04T17:00:00+06:30',
    });
    const q = async (query: string) =>
      (await get(hnin, `/attendance/records${query}`)).body as Page;
    expect(ids(await q('?method=2'))).toStrictEqual([]);
    expect(ids(await q('?method=1'))).toStrictEqual([E.E005, E.E004]);
    expect(ids(await q('?open=true'))).toStrictEqual([E.E005, E.E004]);
    expect(ids(await q('?open=false'))).toStrictEqual([]);
    expect(ids(await q(`?employee_id=${E.E004}`))).toStrictEqual([E.E004]);
    expect((await q('')).items.map((item) => item.id)).not.toContain(voided);
    const withVoided = await q('?include_voided=true');
    expect(withVoided.items.map((item) => item.id)).toContain(voided);
    expect(withVoided.items.find((item) => item.id === voided)).toMatchObject({ voided: true });
    const range = await q('?from=2026-10-04&to=2026-10-05');
    expect(range.items.map((item) => item.id)).toContain(manualYesterday);
    expect(range.items.at(-1)?.id).toBe(manualYesterday);
    expect(ids(await q('?from=2026-10-04'))).toStrictEqual([E.E004]);
  });

  it('Scenario: to before from → 400 end_before_start on to (AR8 ★); a from after today with no to as well', async () => {
    const res = await get(hnin, '/attendance/records?from=2026-10-05&to=2026-10-04');
    expect(res.status).toBe(400);
    expect(res.body.errors).toStrictEqual([{ field: 'to', code: 'end_before_start' }]);
    const future = await get(hnin, '/attendance/records?to=2026-10-04');
    expect(future.status).toBe(400);
    expect(future.body.errors).toStrictEqual([{ field: 'to', code: 'end_before_start' }]);
  });

  it('Scenario: cursor paging — 27 records, 25 then 2, none twice, in order', async () => {
    for (let day = 1; day <= 27; day += 1) {
      const date = `2026-09-${String(day).padStart(2, '0')}`;
      await attendanceRecord(t.prisma, {
        who: 'E004',
        branch: B.B3,
        in: `${date}T09:00:00+06:30`,
        out: `${date}T17:00:00+06:30`,
      });
    }
    const query = `?employee_id=${E.E004}&from=2026-09-01&to=2026-09-27`;
    const first = (await get(hnin, `/attendance/records${query}`)).body as Page;
    expect(first.items).toHaveLength(25);
    expect(first.next_cursor).not.toBeNull();
    const second = (
      await get(hnin, `/attendance/records${query}&cursor=${first.next_cursor ?? ''}`)
    ).body as Page;
    expect(second.items).toHaveLength(2);
    expect(second.next_cursor).toBeNull();
    const all = [...first.items, ...second.items].map((item) => item.business_date as string);
    expect(all).toStrictEqual([...all].sort().reverse());
    expect(new Set(all).size).toBe(27);
  });

  it('a cursor that names no record is 400 on cursor; limit 101 and 0 are refused', async () => {
    const bad = await get(
      hnin,
      `/attendance/records?cursor=${Buffer.from('nope').toString('base64url')}`,
    );
    expect(bad.status).toBe(400);
    expect((await get(hnin, '/attendance/records?limit=101')).status).toBe(400);
    expect((await get(hnin, '/attendance/records?limit=0')).status).toBe(400);
  });
});

describe('add-attendance-records · attendance · Raw coordinates are shown only to the employee and to attendance.update holders', () => {
  const recordOf = async (employee: string): Promise<string> =>
    (
      await t.prisma.attendance_records.findFirstOrThrow({
        where: { employee_id: employee, method: 1 },
        orderBy: { clock_in_at: 'desc' },
      })
    ).id;

  it('Scenario: Ma Hnin sees the points — 16.8004 and 96.15', async () => {
    const res = await get(hnin, `/attendance/records/${await recordOf(E.E004)}`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      clock_in_latitude: 16.8004,
      clock_in_longitude: 96.15,
      clock_in_distance_meters: 44,
      employee: { id: E.E004 },
    });
  });

  it('Scenario: A viewer does not — the four members are null, the distance stays 44', async () => {
    const res = await get(viewer, `/attendance/records/${await recordOf(E.E004)}`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      clock_in_latitude: null,
      clock_in_longitude: null,
      clock_out_latitude: null,
      clock_out_longitude: null,
      clock_in_distance_meters: 44,
    });
  });

  it('the employee’s own record read by the employee: Ma Hnin clocks in herself and sees her point', async () => {
    at(t, '2026-10-05T10:31:00');
    const own = await clockIn(t, hnin, { qr_token: b3, ...AT_THE_DOOR });
    expect(own.status).toBe(201);
    const res = await get(hnin, `/attendance/records/${own.body.id as string}`);
    expect(res.body).toMatchObject({ clock_in_latitude: 16.8004, clock_in_longitude: 96.15 });
    const other = await get(viewer, `/attendance/records/${own.body.id as string}`);
    expect(other.body.clock_in_latitude).toBeNull();
  });

  it('Scenario: Out of scope — Ko Zaw gets 404 not_found, Ko Aung without a code 403', async () => {
    const id = await recordOf(E.E004);
    const out = await get(zaw, `/attendance/records/${id}`);
    expect([out.status, out.body.code]).toStrictEqual([404, 'not_found']);
    expect((await get(aung, `/attendance/records/${id}`)).status).toBe(403);
  });
});

describe('add-attendance-records · attendance · The evidence panel shows that day’s visits', () => {
  it('Scenario: Ko Aung was working — his visit as performer, his shift and his record; a B1 visit stays hidden', async () => {
    const shift = await shiftAt(t, 'E004', B.B3, '2026-10-05', '09:00', '21:00');
    const walkIn = await evidenceVisit(t.prisma, {
      performer: 'E004',
      branch: B.B3,
      startedAt: '2026-10-05T10:05:00+06:30',
      completedAt: '2026-10-05T10:40:00+06:30',
      finishedAt: '2026-10-05T10:42:00+06:30',
    });
    await evidenceVisit(t.prisma, {
      performer: 'E004',
      branch: B.B1,
      startedAt: '2026-10-05T12:00:00+06:30',
    });
    const res = await get(hnin, `/attendance/evidence?employee_id=${E.E004}&date=2026-10-05`);
    expect(res.status).toBe(200);
    const evidence = res.body as Evidence;
    expect(evidence.visits).toMatchObject([
      {
        visit_id: walkIn,
        branch_id: B.B3,
        role: 'performer',
        started_at: '2026-10-05T10:05:00+06:30',
        completed_at: '2026-10-05T10:40:00+06:30',
        finished_at: '2026-10-05T10:42:00+06:30',
      },
    ]);
    expect(evidence.shifts).toMatchObject([{ id: shift, starts_at: '2026-10-05T09:00:00+06:30' }]);
    expect(evidence.records).toHaveLength(1);
    const admin = (await get(kyawZin, `/attendance/evidence?employee_id=${E.E004}&date=2026-10-05`))
      .body as Evidence;
    expect(admin.visits).toHaveLength(2);
  });

  it('Scenario: Recorded for a colleague — Ko Min’s evidence lists the visit he recorded as recorder', async () => {
    const proxy = await evidenceVisit(t.prisma, {
      performer: 'E004',
      recorder: 'E005',
      branch: B.B3,
      startedAt: '2026-10-04T11:00:00+06:30',
    });
    const res = await get(hnin, `/attendance/evidence?employee_id=${E.E005}&date=2026-10-04`);
    expect(res.status).toBe(200);
    expect((res.body as Evidence).visits).toMatchObject([{ visit_id: proxy, role: 'recorder' }]);
  });

  it('an employee outside the scope is 404 (Ko Htet · B1 asked by Ma Hnin), and a missing date is 400', async () => {
    const out = await get(hnin, `/attendance/evidence?employee_id=${E.E006}&date=2026-10-05`);
    expect(out.status).toBe(404);
    expect((await get(hnin, `/attendance/evidence?employee_id=${E.E004}`)).status).toBe(400);
  });
});
