import { FIXTURE_IDS } from '@point/shared/testing';

import { insertShift } from './schedule-shifts.js';
import type { FixturePerson, SeededApp } from './seeded.js';

// add-attendance-clock — what the clock tests share: the door of Branch 3.0 (fixture 320: 16.8000000,
// 96.1500000, radius 100), the calls of the own clock, a branch token, a shift builder and the clean-up of
// the rows a test wrote. Times are Myanmar Time on Monday 05/Oct/2026 unless a test moves the clock.

export const B = FIXTURE_IDS.branches;
export const E = FIXTURE_IDS.employees;

/** 44 m from B3's door, 15 m accuracy. */
export const AT_THE_DOOR = { latitude: 16.8004, longitude: 96.15, accuracy_meters: 15 } as const;

export type Caller = { readonly cookie: string; readonly sessionId: string };

export const at = (s: SeededApp, iso: string): void => {
  s.clock?.set(new Date(`${iso}+06:30`));
};

export const clockIn = (s: SeededApp, caller: Caller, body: object) =>
  s.http.post('/api/v1/me/attendance/clock-in').set('Cookie', caller.cookie).send(body);

export const clockOut = (s: SeededApp, caller: Caller, body: object) =>
  s.http.post('/api/v1/me/attendance/clock-out').set('Cookie', caller.cookie).send(body);

/** The active token of a branch, issued by U Kyaw Zin (the first call issues one). */
export async function tokenOf(s: SeededApp, branchId: string, admin: Caller): Promise<string> {
  const read = await s.http
    .get(`/api/v1/branches/${branchId}/attendance-qr`)
    .set('Cookie', admin.cookie);
  const active = (read.body as { active: { token: string } | null }).active;
  if (active !== null) return active.token;
  const issued = await s.http
    .post(`/api/v1/branches/${branchId}/attendance-qr`)
    .set('Cookie', admin.cookie)
    .send({});
  return (issued.body as { active: { token: string } }).active.token;
}

/** A shift of the employee: `insertShift` as a MANUAL row. */
export const shiftAt = (
  s: SeededApp,
  who: FixturePerson,
  branch: string,
  date: string,
  start: string,
  end: string,
) =>
  insertShift(s, {
    employee_id: E[who],
    branch_id: branch,
    date,
    start,
    end,
    source: 2,
  });

/** The rows a test wrote, newest first: the exceptions, then the records, then the shifts of the people. */
export async function resetAttendance(s: SeededApp): Promise<void> {
  // hard-delete: CG-TEST-09 — a clock test starts each scenario from no attendance rows
  await s.prisma.attendance_exceptions.deleteMany({});
  // hard-delete: CG-TEST-09 — a clock test starts each scenario from no attendance rows
  await s.prisma.attendance_records.deleteMany({});
  // hard-delete: CG-TEST-09 — a clock test builds the shifts of each scenario itself
  await s.prisma.schedule_shifts.deleteMany({});
}

/** The audit rows of one request. */
export const auditOf = (s: SeededApp, res: { headers: Record<string, unknown> }) =>
  s.prisma.audit_events.findMany({
    where: { request_id: String(res.headers['x-request-id']) },
    orderBy: { occurred_at: 'asc' },
  });
