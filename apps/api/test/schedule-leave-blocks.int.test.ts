import { randomUUID } from 'node:crypto';

import { type LeaveBlock, rosterSchema } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { type FixturePerson, type SeededApp, seededApp } from './helpers/seeded.js';
import { storeSetting } from './helpers/settings.js';

// add-schedule-roster task 1.5 (tests first) — the leave blocks of P2.SHF.01 / 02 (MODIFIED requirements ·
// design D9 · D-LV-04 · D-LV-05): Ko Min's APPROVED FULL 07/Oct, Ko Aung's PENDING MORNING 09/Oct (to 13:00),
// the AFTERNOON block from 13:00, a CANCELLED and a REJECTED leave absent, the order by start then employee,
// a leave over several dates read for a later range, an employee not assigned at B3 absent from the branch
// read, and the caller's own read. Clock 05/Oct/2026 11:00 AM.
const { B3 } = FIXTURE_IDS.branches;
const E = FIXTURE_IDS.employees;
const SICK = FIXTURE_IDS.leaveTypes.SICK_LEAVE;
const mmt = (local: string) => new Date(`${local}+06:30`);
const WEEK = 'from=2026-10-05&to=2026-10-11';

let s: SeededApp;
const cookies = new Map<FixturePerson, string>();

beforeAll(async () => {
  s = await seededApp(mmt('2026-10-05T11:00:00'));
});
afterAll(() => s.close());
beforeEach(async () => {
  await storeSetting(s, 'leave.half_day_cutoff_time', '13:00');
  // hard-delete: CG-TEST-09 — each scenario writes its own leaves; the table is emptied between them
  await s.prisma.leaves.deleteMany();
});

const cookieOf = async (who: FixturePerson) => {
  const cookie = cookies.get(who) ?? (await s.signIn(who)).cookie;
  cookies.set(who, cookie);
  return cookie;
};
const leave = (employee: keyof typeof E, status: number, start: string, end = start, portion = 1) =>
  s.prisma.leaves.create({
    data: {
      id: randomUUID(),
      employee_id: E[employee],
      leave_type_id: SICK,
      start_date: new Date(`${start}T00:00:00Z`),
      end_date: new Date(`${end}T00:00:00Z`),
      day_portion: portion,
      status,
      requested_by_user_id: FIXTURE_IDS.users[employee],
    },
  });
const leavesOf = async (who: FixturePerson, path: string): Promise<LeaveBlock[]> => {
  const res = await s.http.get(path).set('Cookie', await cookieOf(who));
  expect(res.status).toBe(200);
  return rosterSchema.parse(res.body).leaves;
};
const shape = (blocks: LeaveBlock[]) =>
  blocks.map((block) => [block.employee_id, block.start_at, block.end_at, block.status]);

describe('add-schedule-roster · scheduling · Leave blocks of the roster reads', () => {
  it('Scenario: Leave blocks — two blocks in order; CANCELLED and REJECTED give none', async () => {
    await leave('E005', 2, '2026-10-07');
    await leave('E004', 1, '2026-10-09', '2026-10-09', 2);
    await leave('E002', 0, '2026-10-08');
    await leave('E002', 3, '2026-10-10');
    expect(
      shape(await leavesOf('E002', `/api/v1/schedule/shifts?branch_id=${B3}&${WEEK}`)),
    ).toStrictEqual([
      [E.E005, '2026-10-07T00:00:00+06:30', '2026-10-08T00:00:00+06:30', 2],
      [E.E004, '2026-10-09T00:00:00+06:30', '2026-10-09T13:00:00+06:30', 1],
    ]);
  });

  it('Scenario: An afternoon leave — the block starts at 13:00', async () => {
    await leave('E004', 2, '2026-10-14', '2026-10-14', 3);
    const blocks = await leavesOf(
      'E002',
      `/api/v1/schedule/shifts?branch_id=${B3}&from=2026-10-12&to=2026-10-18`,
    );
    expect(shape(blocks)).toStrictEqual([
      [E.E004, '2026-10-14T13:00:00+06:30', '2026-10-15T00:00:00+06:30', 2],
    ]);
  });

  it('Scenario: A leave over several dates gives one block per date in the range (04/Oct lies before from)', async () => {
    await leave('E005', 1, '2026-10-04', '2026-10-06');
    const blocks = await leavesOf('E002', `/api/v1/schedule/shifts?employee_id=${E.E005}&${WEEK}`);
    expect(shape(blocks)).toStrictEqual([
      [E.E005, '2026-10-05T00:00:00+06:30', '2026-10-06T00:00:00+06:30', 1],
      [E.E005, '2026-10-06T00:00:00+06:30', '2026-10-07T00:00:00+06:30', 1],
    ]);
  });

  it('an employee with no assignment of the branch on the date has no block in the branch read', async () => {
    await leave('E003', 2, '2026-10-07');
    expect(await leavesOf('E002', `/api/v1/schedule/shifts?branch_id=${B3}&${WEEK}`)).toStrictEqual(
      [],
    );
  });

  it('at one start the lower employee id comes first', async () => {
    await leave('E005', 2, '2026-10-07');
    await leave('E004', 2, '2026-10-07');
    const blocks = await leavesOf('E002', `/api/v1/schedule/shifts?branch_id=${B3}&${WEEK}`);
    expect(blocks.map((block) => block.employee_id)).toStrictEqual([E.E004, E.E005].sort());
  });

  it('Scenario: Own leave — Ko Min reads his APPROVED FULL leave of 07/Oct', async () => {
    await leave('E005', 2, '2026-10-07');
    await leave('E004', 2, '2026-10-08');
    expect(shape(await leavesOf('E005', `/api/v1/me/shifts?${WEEK}`))).toStrictEqual([
      [E.E005, '2026-10-07T00:00:00+06:30', '2026-10-08T00:00:00+06:30', 2],
    ]);
  });

  it('Scenario: The cut-off is the setting — at 12:30 a morning leave ends and an afternoon leave starts at 12:30 (D-LV-05)', async () => {
    await storeSetting(s, 'leave.half_day_cutoff_time', '12:30');
    await leave('E004', 2, '2026-10-09', '2026-10-09', 2);
    await leave('E005', 2, '2026-10-14', '2026-10-14', 3);
    expect(
      shape(
        await leavesOf(
          'E002',
          `/api/v1/schedule/shifts?branch_id=${B3}&from=2026-10-05&to=2026-10-18`,
        ),
      ),
    ).toStrictEqual([
      [E.E004, '2026-10-09T00:00:00+06:30', '2026-10-09T12:30:00+06:30', 2],
      [E.E005, '2026-10-14T12:30:00+06:30', '2026-10-15T00:00:00+06:30', 2],
    ]);
    expect(shape(await leavesOf('E004', `/api/v1/me/shifts?${WEEK}`))).toStrictEqual([
      [E.E004, '2026-10-09T00:00:00+06:30', '2026-10-09T12:30:00+06:30', 2],
    ]);
  });
});
