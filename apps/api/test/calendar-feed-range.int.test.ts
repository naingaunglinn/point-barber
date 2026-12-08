import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { bookingAt } from './builders/bookings.js';
import { mmt } from './builders/customers.js';
import { type CalendarHttp, calendarHttp } from './helpers/calendar-feed.js';
import { statementsOf } from './helpers/statements.js';
import { BookingStatus } from '@point/shared';

// add-booking-calendar task 2.3 (tests first) — "Calendar feed checks its date range and its target" and
// "Calendar feed returns the bookings of the range by Myanmar business date" (P3.BKG.02 · API-ERR-03 ·
// D-PLT-15), on the calendar scenario rows, clock 11:05 AM on Monday 05/Oct/2026.
const { B3 } = FIXTURE_IDS.branches;
const E = FIXTURE_IDS.employees;

let c: CalendarHttp;
beforeAll(async () => {
  c = await calendarHttp();
});
afterAll(() => c.s.close());

const day = (from: string, to = from) => `branch_id=${B3}&from=${from}&to=${to}`;
const people = (items: readonly { customer_name: string | null; booked_employee_id: string }[]) =>
  items.map((item) => [item.customer_name, item.booked_employee_id]);

describe('add-booking-calendar · booking · Calendar feed checks its date range and its target', () => {
  it('Scenario: At the 42-day limit and one day past it', async () => {
    const ok = await c.feed('E002', day('2026-10-05', '2026-11-16'));
    expect(ok.status).toBe(200);
    const past = await c.feed('E002', day('2026-10-05', '2026-11-17'));
    expect([past.status, past.body.code, past.body.errors?.[0]?.field]).toStrictEqual([
      400,
      'validation',
      'to',
    ]);
  });

  it('Scenario: The end before the start', async () => {
    const res = await c.feed('E002', day('2026-10-05', '2026-10-04'));
    expect([res.status, res.body.code, res.body.errors?.[0]?.field]).toStrictEqual([
      400,
      'validation',
      'to',
    ]);
  });

  it('Scenario: Neither a branch nor an employee — and no booking query is sent', async () => {
    let res: Awaited<ReturnType<CalendarHttp['feed']>> | undefined;
    const sql = await statementsOf(async () => {
      res = await c.feed('E002', 'from=2026-10-05&to=2026-10-05');
    });
    expect([res?.status, res?.body.code, res?.body.errors?.[0]?.field]).toStrictEqual([
      400,
      'validation',
      'branch_id',
    ]);
    expect(sql.filter((statement) => /\bbookings\b/.test(statement))).toStrictEqual([]);
  });

  it('a missing from or to, or a bad id, names the field', async () => {
    const res = await c.feed('E002', `branch_id=${B3}&from=2026-10-05`);
    expect([res.status, res.body.errors?.[0]?.field]).toStrictEqual([400, 'to']);
    const bad = await c.feed('E002', 'branch_id=nope&from=2026-10-05&to=2026-10-05');
    expect([bad.status, bad.body.errors?.[0]?.field]).toStrictEqual([400, 'branch_id']);
  });
});

describe('add-booking-calendar · booking · Calendar feed returns the bookings of the range by Myanmar business date', () => {
  it('Scenario: Monday at Point 3.0 without cancelled bookings — 3 at B3, none of 06/Oct', async () => {
    const items = await c.items('E002', day('2026-10-05'));
    const atB3 = items.filter((item) => item.branch_id === B3);
    expect(atB3.map((item) => item.id)).toStrictEqual([
      c.world.bookings.suKoAung,
      c.world.bookings.phyoZin,
      c.world.bookings.phyoKoAungHome,
    ]);
    expect(atB3.map((item) => item.status)).toStrictEqual([1, 1, 1]);
    // The cancelled 4:00 PM booking and Tuesday's 9:00 AM booking are not there.
    expect(items.map((item) => item.id)).not.toContain(c.world.bookings.phyoMinCancelled);
    expect(items.map((item) => item.id)).not.toContain(c.world.bookings.suKoAungTuesday);
  });

  it('Scenario: Cancelled bookings on request — 4 at B3, the cancelled one with status 0', async () => {
    const items = await c.items('E002', `${day('2026-10-05')}&include_cancelled=true`);
    const atB3 = items.filter((item) => item.branch_id === B3);
    expect(atB3).toHaveLength(4);
    const cancelled = atB3.find((item) => item.id === c.world.bookings.phyoMinCancelled);
    expect(cancelled).toMatchObject({ status: 0, booked_employee_id: E.E005, redacted: false });
  });

  it('Scenario: The day boundary is midnight in Myanmar, not in UTC', async () => {
    // Ko Min at B3: 11:30 PM on 05/Oct (17:00 UTC) and 12:00 AM on 06/Oct (17:30 UTC on 05/Oct).
    const late = await bookingAt(c.s.prisma, {
      branch: B3,
      status: BookingStatus.BOOKED,
      startsAt: mmt('2026-10-05', '23:30'),
      employee: 'E005',
    });
    const midnight = await bookingAt(c.s.prisma, {
      branch: B3,
      status: BookingStatus.BOOKED,
      startsAt: mmt('2026-10-06', '00:00'),
      employee: 'E005',
    });
    const monday = await c.items('E002', day('2026-10-05'));
    expect(monday.map((item) => item.id)).toContain(late);
    expect(monday.map((item) => item.id)).not.toContain(midnight);
    const tuesday = await c.items('E002', day('2026-10-06'));
    expect(people(tuesday.filter((item) => item.branch_id === B3))).toStrictEqual([
      ['Ma Su', E.E005],
      ['Ma Su', E.E004],
    ]);
    expect(tuesday.map((item) => item.id)).toContain(midnight);
    expect(tuesday.map((item) => item.id)).toContain(c.world.bookings.suKoAungTuesday);
    expect(tuesday.map((item) => item.id)).not.toContain(late);
  });
});
