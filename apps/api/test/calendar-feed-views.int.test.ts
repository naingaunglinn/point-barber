import { CalendarFeed } from '../src/modules/booking/calendar/calendar-feed.js';
import { EmployeeStatus, UserStatus } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { type CalendarHttp, calendarHttp } from './helpers/calendar-feed.js';
import { expectQueryCount } from './helpers/query-count.js';

// add-booking-calendar task 2.5 (tests first) — "Calendar feed branch view adds the shown employees' bookings at
// other branches", "… barber view …" and "Calendar feed is an operational read of the caller's read scope"
// (P3.BKG.02 · AD-CAL-03 · API-PERM-03 · proposal reading 4), on the calendar scenario rows, clock 11:05 AM on
// Monday 05/Oct/2026. Task 2.6's query-count check sits here too.
const { B1, B3 } = FIXTURE_IDS.branches;
const E = FIXTURE_IDS.employees;

let c: CalendarHttp;
beforeAll(async () => {
  c = await calendarHttp();
});
afterAll(() => c.s.close());

const day = `branch_id=${B3}&from=2026-10-05&to=2026-10-05`;
const ids = (items: readonly { id: string | null }[]) => items.map((item) => item.id);

describe('add-booking-calendar · booking · Calendar feed branch view', () => {
  it('Scenario: U Kyaw Zin works at Point 1.0 in the morning — 4 items, Ko Htet’s B1 booking absent', async () => {
    const items = await c.items('E002', day);
    expect(items).toHaveLength(4);
    // In order: block start, then employee, then id.
    expect(items.map((item) => item.block_starts_at)).toStrictEqual([
      '2026-10-05T10:00:00+06:30',
      '2026-10-05T10:00:00+06:30',
      '2026-10-05T13:00:00+06:30',
      '2026-10-05T13:30:00+06:30',
    ]);
    // Two blocks start at 10:00: U Kyaw Zin (E001) sorts before Ko Aung (E004).
    expect(items[0]).toMatchObject({ branch_id: B1, redacted: true, booked_employee_id: E.E001 });
    expect(ids(items)).not.toContain(c.world.bookings.phyoHtetB1);
  });

  it('Scenario: One employee’s week at a branch — Ko Aung’s 3 items, none of another employee', async () => {
    const items = await c.items(
      'E002',
      `branch_id=${B3}&employee_id=${E.E004}&from=2026-10-05&to=2026-10-11`,
    );
    expect(ids(items)).toStrictEqual([
      c.world.bookings.suKoAung,
      c.world.bookings.phyoKoAungHome,
      c.world.bookings.suKoAungTuesday,
    ]);
  });

  it('cancelled bookings of other branches are never returned, a cancelled one at the branch is on request', async () => {
    await c.s.prisma.bookings.update({
      where: { id: c.world.bookings.suZinB1 },
      data: {
        status: 0,
        cancelled_at: new Date('2026-10-05T09:00:00+06:30'),
        cancel_reason_id: (await c.s.prisma.booking_cancel_reasons.findFirstOrThrow()).id,
        cancelled_by_actor: 2,
        cancelled_by_user_id: FIXTURE_IDS.users.E001,
      },
    });
    const items = await c.items('E002', `${day}&include_cancelled=true`);
    expect(ids(items)).not.toContain(c.world.bookings.suZinB1);
    expect(items.filter((item) => item.branch_id === B1)).toStrictEqual([]);
    await c.s.prisma.bookings.update({
      where: { id: c.world.bookings.suZinB1 },
      data: {
        status: 3,
        cancelled_at: null,
        cancel_reason_id: null,
        cancelled_by_actor: null,
        cancelled_by_user_id: null,
      },
    });
  });
});

describe('add-booking-calendar · booking · Calendar feed barber view', () => {
  it('Scenario: U Kyaw Zin’s own day across branches — 2 whole items', async () => {
    const items = await c.items('E001', `employee_id=${E.E001}&from=2026-10-05&to=2026-10-05`);
    expect(items.map((item) => [item.id, item.status, item.redacted])).toStrictEqual([
      [c.world.bookings.suZinB1, 3, false],
      [c.world.bookings.phyoZin, 1, false],
    ]);
  });

  it('include_cancelled adds the employee’s cancelled bookings at the branches of the read scope only', async () => {
    const min = `employee_id=${E.E005}&from=2026-10-05&to=2026-10-05&include_cancelled=true`;
    expect(ids(await c.items('E002', min))).toStrictEqual([c.world.bookings.phyoMinCancelled]);
    // Ko Zaw reads B1 only: the B3 cancelled booking is not his to see, not even redacted.
    expect(await c.items('E003', min)).toStrictEqual([]);
  });
});

describe('add-booking-calendar · booking · Calendar feed is an operational read of the read scope', () => {
  it('Scenario: A staff member with no role reads the calendar data — Ma Thida gets Ma Hnin’s 4 items', async () => {
    // Ma Thida is invited in the fixtures and cannot sign in; her no-role account is made active here.
    await c.s.prisma.users.update({
      where: { id: FIXTURE_IDS.users.E008 },
      data: { status: UserStatus.ACTIVE },
    });
    await c.s.prisma.employees.update({
      where: { id: E.E008 },
      data: { status: EmployeeStatus.ACTIVE },
    });
    const items = await c.items('E008', day);
    expect(ids(items)).toStrictEqual(ids(await c.items('E002', day)));
    expect(items).toHaveLength(4);
    expect(items.filter((item) => item.redacted)).toHaveLength(1);
  });

  it('Scenario: A branch outside the read scope — Ko Aung asks for B1 and gets { items: [] }', async () => {
    const res = await c.feed('E004', `branch_id=${B1}&from=2026-10-05&to=2026-10-05`);
    expect([res.status, res.body]).toStrictEqual([200, { items: [] }]);
  });

  it('an unauthenticated call answers 401', async () => {
    const res = await c.s.http.get(`/api/v1/calendar/bookings?${day}`);
    expect(res.status).toBe(401);
  });

  it('Scenario: At most 4 statements — Q1, the roster, Q2 and the service names', async () => {
    const feed = c.s.app.get(CalendarFeed);
    const query = {
      branch_id: B3,
      from: '2026-10-05',
      to: '2026-10-05',
      include_cancelled: false,
    };
    await expectQueryCount(() => feed.read(c.s.prisma, query, { readScope: [B3] }), 4);
  });
});
