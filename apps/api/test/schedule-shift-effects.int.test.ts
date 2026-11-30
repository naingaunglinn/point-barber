import { BookingStatus } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { type DomainEvent, DomainEvents } from '../src/common/events/domain-events.js';
import { BackgroundTasks } from '../src/common/http/background-tasks.js';
import { AttendanceDetector } from '../src/modules/scheduling/index.js';
import { bookingAt } from './builders/bookings.js';
import {
  ROSTER_NOW,
  type RosterHttp,
  dayOf,
  rosterHttp,
  stampOf,
} from './helpers/schedule-roster.js';
import { generateUnit } from './helpers/schedule-shifts.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-schedule-roster task 3.8 (tests first) — steps 10 – 12 of design D3: the attendance seam, the booking
// warning (D-BKG-19 · P2-RULE-08), one audit row (API-AUD-01), `schedule.changed` (P2-RULE-12 · API-RT-03)
// and the website tag `barbers` (API-PUB-03). Ma Su's bookings with Ko Aung at B3; clock Monday 05/Oct/2026.
const { B1, B3 } = FIXTURE_IDS.branches;
const E = FIXTURE_IDS.employees;
const U = FIXTURE_IDS.users;
const mmt = (local: string) => new Date(`${local}+06:30`);

let s: SeededApp;
let api: RosterHttp;
const received: DomainEvent[] = [];
const only = <T>(rows: readonly T[]): T => {
  const [row] = rows;
  if (row === undefined) throw new Error('expected one row');
  return row;
};
const on = async (employee: string, date: string) => only(await dayOf(s, employee, date));
const settle = async () => {
  await s.app.get(BackgroundTasks).drain();
  return received.filter((event) => event.name === 'schedule.changed');
};
const touches = async () =>
  Number(
    only(
      await s.prisma.$queryRaw<{ n: bigint }[]>`
        SELECT count(*) AS n FROM pgboss.job WHERE name = 'site.revalidate'`,
    ).n,
  );
const booked = (startsAt: string) =>
  bookingAt(s.prisma, {
    branch: B3,
    status: BookingStatus.BOOKED,
    startsAt: mmt(startsAt),
    employee: 'E004',
  });

beforeAll(async () => {
  s = await seededApp(ROSTER_NOW);
  api = rosterHttp(s);
  s.app.get(DomainEvents).on('schedule.changed', (event) => {
    received.push(event);
  });
  for (const employee of [E.E004, E.E001, E.E002]) await generateUnit(s, employee);
});
afterAll(() => s.close());
beforeEach(async () => {
  await s.app.get(BackgroundTasks).drain();
  received.length = 0;
});

describe('add-schedule-roster · scheduling · Single-day writes list the bookings left outside the shifts', () => {
  it('Scenario: Friday removed — warnings hold that booking, which stays BOOKED', async () => {
    const id = await booked('2026-10-09T16:00:00');
    const res = await api.archive('E002', (await on(E.E004, '2026-10-09')).id);
    expect(res.status).toBe(200);
    expect(res.body.warnings).toStrictEqual([
      {
        code: 'bookings_outside_shift',
        items: [
          {
            booking_id: id,
            branch_id: B3,
            starts_at: '2026-10-09T16:00:00+06:30',
            ends_at: '2026-10-09T16:30:00+06:30',
          },
        ],
      },
    ]);
    const row = await s.prisma.bookings.findUniqueOrThrow({ where: { id } });
    expect(row.status).toBe(BookingStatus.BOOKED);
  });

  it('Scenario: Thursday shortened — the 16:45 – 17:15 block is listed (17:15 is after 17:00)', async () => {
    const id = await booked('2026-10-08T16:45:00');
    const thursday = await on(E.E004, '2026-10-08');
    const res = await api.update('E002', thursday.id, {
      end_time: '17:00',
      expected_updated_at: stampOf(thursday),
    });
    expect(res.body.warnings).toMatchObject([
      { code: 'bookings_outside_shift', items: [{ booking_id: id }] },
    ]);
  });
});

describe('add-schedule-roster · scheduling · Each single-day write is audited and announced', () => {
  it('Scenario: A removed shift — one shift.archive row (B3, the note), one event per room', async () => {
    const wednesday = await on(E.E004, '2026-10-14');
    const audits = await s.prisma.audit_events.count({ where: { action: 'shift.archive' } });
    const res = await api.archive('E002', wednesday.id, { note: 'Family event' });
    expect(res.status).toBe(200);
    const rows = await s.prisma.audit_events.findMany({
      where: { action: 'shift.archive', entity_id: wednesday.id },
    });
    expect(await s.prisma.audit_events.count({ where: { action: 'shift.archive' } })).toBe(
      audits + 1,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      branch_id: B3,
      reason: 'Family event',
      entity_id: wednesday.id,
    });
    const payload = { branch_id: B3, employee_id: E.E004, dates: ['2026-10-14', '2026-10-14'] };
    expect(await settle()).toStrictEqual([
      { name: 'schedule.changed', payload, rooms: [`branch:${B3}`] },
      { name: 'schedule.changed', payload, rooms: [`user:${U.E004}`] },
    ]);
  });

  it('Scenario: A move over two branches — U Kyaw Zin moves his own B3 shift of 12/Oct to B1: both rooms, his user room without branch_id', async () => {
    const b3 = only(
      (await dayOf(s, E.E001, '2026-10-12')).filter((row) => row.hours === '14:00-18:00'),
    );
    const res = await api.update('E001', b3.id, {
      branch_id: B1,
      expected_updated_at: stampOf(b3),
    });
    expect([res.status, res.body.branch_id]).toStrictEqual([200, B1]);
    const dates = ['2026-10-12', '2026-10-12'];
    expect(await settle()).toStrictEqual([
      {
        name: 'schedule.changed',
        payload: { branch_id: B1, employee_id: E.E001, dates },
        rooms: [`branch:${B1}`],
      },
      {
        name: 'schedule.changed',
        payload: { branch_id: B3, employee_id: E.E001, dates },
        rooms: [`branch:${B3}`],
      },
      {
        name: 'schedule.changed',
        payload: { employee_id: E.E001, dates },
        rooms: [`user:${U.E001}`],
      },
    ]);
  });

  it('Scenario: A request that changes nothing — a repeated removal collects no event', async () => {
    const marker = await on(E.E004, '2026-10-14');
    expect((await api.archive('E002', marker.id)).status).toBe(200);
    expect(await settle()).toStrictEqual([]);
  });

  it('Scenario: Today’s change reaches the website — one site.revalidate job; a later day queues none', async () => {
    const before = await touches();
    const mine = await on(E.E002, '2026-10-05');
    const today = await api.update('E001', mine.id, {
      end_time: '17:00',
      expected_updated_at: stampOf(mine),
    });
    expect([today.status, await touches()]).toStrictEqual([200, before + 1]);
    const later = await on(E.E004, '2026-10-15');
    const res = await api.update('E002', later.id, {
      end_time: '17:00',
      expected_updated_at: stampOf(later),
    });
    expect([res.status, await touches()]).toStrictEqual([200, before + 1]);
  });
});

describe('add-schedule-roster · scheduling · Attendance is asked again for today and past dates', () => {
  it('calls the seam once with that date for a date ≤ today, and not for a later date', async () => {
    const redetect = vi.spyOn(s.app.get(AttendanceDetector), 'redetect');
    const today = await on(E.E004, '2026-10-05');
    await api.update('E002', today.id, { end_time: '20:00', expected_updated_at: stampOf(today) });
    expect(redetect).toHaveBeenCalledTimes(1);
    expect(redetect).toHaveBeenCalledWith(expect.anything(), {
      employee_id: E.E004,
      dates: ['2026-10-05'],
      actor_user_id: U.E002,
    });
    const later = await on(E.E004, '2026-10-16');
    await api.update('E002', later.id, { end_time: '20:00', expected_updated_at: stampOf(later) });
    expect(redetect).toHaveBeenCalledTimes(1);
    redetect.mockRestore();
  });
});
