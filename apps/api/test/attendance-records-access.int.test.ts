import { randomUUID } from 'node:crypto';

import { AttendanceExceptionType, ScopeType } from '@point/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { attendanceRecord } from './builders/attendance.js';
import { exceptionRow } from './builders/attendance-manager.js';
import { B, type Caller, E, at, shiftAt } from './helpers/attendance-clock.js';
import { assignRole } from './helpers/roles.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-attendance-records task 2.1 — who may call the eleven routes of P5.ATR.01 – 09 and P5.EXC.01 – 02
// (P5-RULE-18 · API-PERM-02 · API-PERM-03 · CG-SEC-02): Ma Hnin (Manager · B3) and U Kyaw Zin (Admin) pass, Ko Zaw
// (Manager · B1) sees nothing of B3 (an empty list, a 404 for a read, a 403 for a change), Ko Aung (Barber) is
// refused with `context.required`, and the test role "Attendance viewer" (`attendance.view` only) reads but
// changes nothing. A route whose part has not landed answers 404 with `context.not_built` once the guard has let the caller in. Monday
// 05/Oct/2026, 10:30 AM.
let t: SeededApp;
let hnin: Caller;
let zaw: Caller;
let aung: Caller;
let kyawZin: Caller;
let viewer: Caller;
let record = '';
let exception = '';

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T10:30:00+06:30') });
  [kyawZin, hnin, zaw, aung, viewer] = await Promise.all([
    t.signIn('E001'),
    t.signIn('E002'),
    t.signIn('E003'),
    t.signIn('E004'),
    t.signIn('E005'),
  ]);
  await assignRole(t.prisma, {
    name: 'Attendance viewer',
    employeeId: E.E005,
    codes: ['attendance.view'],
    scope: ScopeType.BRANCHES,
    branchIds: [B.B3],
  });
  at(t, '2026-10-05T10:30:00');
  const shift = await shiftAt(t, 'E004', B.B3, '2026-10-05', '09:00', '21:00');
  record = await attendanceRecord(t.prisma, {
    who: 'E004',
    branch: B.B3,
    in: '2026-10-05T09:12:00+06:30',
  });
  exception = await exceptionRow(t.prisma, {
    who: 'E004',
    branch: B.B3,
    date: '2026-10-05',
    type: AttendanceExceptionType.LATE,
    minutes: 12,
    shiftId: shift,
    recordId: record,
  });
});
afterAll(async () => {
  await t.close();
});

/** Stands in `expected` for "the guard lets the caller in and the route is not built yet": 404 + `context.not_built`. */
const NOT_BUILT = 501;

type Route = {
  readonly name: string;
  readonly send: (caller: Caller) => Promise<{ status: number; body: Record<string, unknown> }>;
  /** `[caller, status, context.required | 'not_built']` — the required code only for a 403. */
  readonly expected: readonly (readonly [string, number, string?])[];
};

const callers = (): Record<string, Caller> => ({ hnin, zaw, aung, kyawZin, viewer });
const get = (path: string) => (caller: Caller) =>
  t.http.get(`/api/v1${path}`).set('Cookie', caller.cookie);
const send = (method: 'post' | 'patch', path: string, body: object) => (caller: Caller) =>
  t.http[method](`/api/v1${path}`).set('Cookie', caller.cookie).send(body);

const T = (id: string) => `2026-10-05T${id}:00+06:30`;
const ROUTES = (): Route[] => [
  {
    name: 'GET /attendance/records (P5.ATR.01)',
    send: get(`/attendance/records?branch_id=${B.B3}`),
    expected: [
      ['hnin', 200],
      ['zaw', 200],
      ['kyawZin', 200],
      ['viewer', 200],
      ['aung', 403, 'attendance.view'],
    ],
  },
  {
    name: 'POST /attendance/records (P5.ATR.03)',
    send: send('post', '/attendance/records', {
      employee_id: E.E005,
      branch_id: B.B3,
      clock_in_at: T('10:05'),
      manual_reason: 1,
    }),
    expected: [
      ['hnin', NOT_BUILT],
      ['kyawZin', NOT_BUILT],
      ['zaw', 403, 'attendance.create'],
      ['viewer', 403, 'attendance.create'],
      ['aung', 403, 'attendance.create'],
    ],
  },
  {
    name: 'GET /attendance/records/{id} (P5.ATR.02)',
    send: (caller) => get(`/attendance/records/${record}`)(caller),
    expected: [
      ['hnin', 200],
      ['kyawZin', 200],
      ['viewer', 200],
      ['zaw', 404],
      ['aung', 403, 'attendance.view'],
    ],
  },
  {
    name: 'PATCH /attendance/records/{id} (P5.ATR.05)',
    send: (caller) =>
      send('patch', `/attendance/records/${record}`, {
        clock_in_at: T('09:20'),
        correction_reason: 'Arrived 9:20',
        expected_updated_at: T('10:00'),
      })(caller),
    expected: [
      ['hnin', NOT_BUILT],
      ['kyawZin', NOT_BUILT],
      ['zaw', 403, 'attendance.update'],
      ['viewer', 403, 'attendance.update'],
      ['aung', 403, 'attendance.update'],
    ],
  },
  {
    name: 'POST /attendance/records/{id}/clock-out (P5.ATR.04)',
    send: (caller) =>
      send('post', `/attendance/records/${record}/clock-out`, {
        clock_out_at: T('10:00'),
        reason: 'Left at 10',
      })(caller),
    expected: [
      ['hnin', NOT_BUILT],
      ['kyawZin', NOT_BUILT],
      ['zaw', 403, 'attendance.create'],
      ['viewer', 403, 'attendance.create'],
      ['aung', 403, 'attendance.create'],
    ],
  },
  {
    name: 'POST /attendance/records/{id}/void (P5.ATR.06)',
    send: (caller) =>
      send('post', `/attendance/records/${record}/void`, { void_reason: 'Wrong person' })(caller),
    expected: [
      ['hnin', NOT_BUILT],
      ['kyawZin', NOT_BUILT],
      ['zaw', 403, 'attendance.update'],
      ['viewer', 403, 'attendance.update'],
      ['aung', 403, 'attendance.update'],
    ],
  },
  {
    name: 'GET /attendance/evidence (P5.ATR.07)',
    send: get(`/attendance/evidence?employee_id=${E.E004}&date=2026-10-05`),
    expected: [
      ['hnin', 200],
      ['kyawZin', 200],
      ['viewer', 200],
      ['zaw', 404],
      ['aung', 403, 'attendance.view'],
    ],
  },
  {
    name: 'GET /attendance/summary (P5.ATR.08)',
    send: get(`/attendance/summary?branch_id=${B.B3}`),
    expected: [
      ['hnin', NOT_BUILT],
      ['kyawZin', NOT_BUILT],
      ['viewer', NOT_BUILT],
      ['zaw', NOT_BUILT],
      ['aung', 403, 'attendance.view'],
    ],
  },
  {
    name: 'GET /attendance/today (P5.ATR.09)',
    send: get(`/attendance/today?branch_id=${B.B3}`),
    expected: [
      ['hnin', NOT_BUILT],
      ['kyawZin', NOT_BUILT],
      ['viewer', NOT_BUILT],
      ['zaw', 404],
      ['aung', 403, 'attendance.view'],
    ],
  },
  {
    name: 'GET /attendance/exceptions (P5.EXC.01)',
    send: get(`/attendance/exceptions?branch_id=${B.B3}`),
    expected: [
      ['hnin', 200],
      ['zaw', 200],
      ['kyawZin', 200],
      ['viewer', 200],
      ['aung', 403, 'attendance.view'],
    ],
  },
  {
    name: 'POST /attendance/exceptions/{id}/resolve (P5.EXC.02)',
    send: (caller) =>
      send('post', `/attendance/exceptions/${exception}/resolve`, {
        status: 2,
        reason: 'Bus broke down',
      })(caller),
    expected: [
      ['hnin', NOT_BUILT],
      ['kyawZin', NOT_BUILT],
      ['zaw', 403, 'attendance.resolve'],
      ['viewer', 403, 'attendance.resolve'],
      ['aung', 403, 'attendance.resolve'],
    ],
  },
];

describe('add-attendance-records · attendance · who may call the eleven routes (task 2.1)', () => {
  it('Scenario: each caller gets the answer of API-PERM-02 / 03 on each route', async () => {
    const who = callers();
    const wrong: string[] = [];
    for (const route of ROUTES()) {
      for (const [name, status, required] of route.expected) {
        const caller = who[name];
        if (caller === undefined) throw new Error(`no caller ${name}`);
        const res = await route.send(caller);
        const context = (res.body.context ?? {}) as { required?: string; not_built?: string };
        const unbuilt = status === NOT_BUILT;
        const refused =
          res.status !== (unbuilt ? 404 : status) ||
          (required !== undefined && context.required !== required) ||
          (unbuilt && context.not_built === undefined);
        if (refused) {
          wrong.push(
            `${route.name} as ${name}: ${res.status} ${context.required ?? ''} (expected ${unbuilt ? '404 not_built' : status} ${required ?? ''})`,
          );
        }
      }
    }
    expect(wrong).toStrictEqual([]);
  });

  it('Scenario: Ko Zaw (B1) asks for B3 — 200 with an empty list, never a row of B3', async () => {
    for (const path of [
      `/attendance/records?branch_id=${B.B3}`,
      `/attendance/exceptions?branch_id=${B.B3}`,
    ]) {
      const res = await get(path)(zaw);
      expect([res.status, res.body.items]).toStrictEqual([200, []]);
    }
  });

  it('a record or an exception id that is no row is 404, not 403', async () => {
    const missing = randomUUID();
    expect((await get(`/attendance/records/${missing}`)(hnin)).status).toBe(404);
    expect(
      (await send('post', `/attendance/exceptions/${missing}/resolve`, { status: 3 })(hnin)).status,
    ).toBe(404);
    expect((await get('/attendance/records/not-a-uuid')(hnin)).status).toBe(404);
  });
});
