import { randomUUID } from 'node:crypto';

import { BookingStatus, LeaveStatus } from '@point/shared';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/common/database/prisma.service.js';
import {
  B1,
  B3,
  HAIRCUT,
  KO_AUNG,
  KO_MIN,
  NOW,
  SHAVE,
  U_KYAW_ZIN,
  archiveShifts,
  baseShifts,
  bookingRow,
  leaveRow,
  mmt,
  shiftRow,
  visitRow,
} from './builders/availability.js';
import { Changes } from './builders/availability-changes.js';
import { asker, hhmm, iso, startTimes } from './helpers/availability.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-availability-lookup tasks 4.5 · 4.6 — the busy time of P2-RULE-10 step 3 and the grid: shifts, bookings
// at any branch, leave, in-progress visits, "now", the slot grid and the union of the candidates. The base
// rows of design D10 (Ko Aung and Ko Min, B3, 9:00 AM – 9:00 PM) are rebuilt after every scenario.
let s: SeededApp;
let changes: Changes;
let ask: ReturnType<typeof asker>;

beforeAll(async () => {
  s = await seededApp(NOW);
  changes = new Changes(s, s.app.get(PrismaService));
  ask = asker(s);
  await baseShifts(s.app.get(PrismaService));
});
afterEach(async () => {
  s.clock?.set(NOW);
  await changes.revert();
});
afterAll(() => s.close());

const min = { employee_ids: [KO_MIN] };
const aung = { employee_ids: [KO_AUNG] };
const haircut = { service: HAIRCUT, price: 10000n, minutes: 30, buffer: 5 };

describe('shifts (D-SCH-01 · D-SCH-02 · D-WEB-04)', () => {
  it('Scenario: two touching shifts are one interval — 12:45 PM is offered, 47 starts', async () => {
    await archiveShifts(s.prisma, [KO_MIN], { from: '2026-10-07', to: '2026-10-07' });
    await shiftRow(s.prisma, {
      employee: KO_MIN,
      branch: B3,
      date: '2026-10-07',
      start: '09:00',
      end: '13:00',
    });
    await shiftRow(s.prisma, {
      employee: KO_MIN,
      branch: B3,
      date: '2026-10-07',
      start: '13:00',
      end: '21:00',
      source: 2,
    });
    const day = await ask.slots('2026-10-07', min);
    expect(startTimes(day)).toContain('12:45');
    expect(day.starts).toHaveLength(47);
  });

  it('Scenario: a lunch break — 9:00 AM … 12:30 PM (15) and 2:00 PM … 8:30 PM (27)', async () => {
    await archiveShifts(s.prisma, [KO_MIN], { from: '2026-10-07', to: '2026-10-07' });
    await shiftRow(s.prisma, {
      employee: KO_MIN,
      branch: B3,
      date: '2026-10-07',
      start: '09:00',
      end: '13:00',
    });
    await shiftRow(s.prisma, {
      employee: KO_MIN,
      branch: B3,
      date: '2026-10-07',
      start: '14:00',
      end: '21:00',
    });
    const times = startTimes(await ask.slots('2026-10-07', min));
    expect(times).toHaveLength(42);
    expect(times.slice(0, 15).at(-1)).toBe('12:30');
    expect(times[15]).toBe('14:00');
    expect(times).not.toContain('12:45');
    expect(times).not.toContain('13:30');
  });

  it('Scenario: a day off — Ko Aung 11/Oct archived', async () => {
    await archiveShifts(s.prisma, [KO_AUNG], { from: '2026-10-11', to: '2026-10-11' });
    const strip = await ask.dates(aung);
    const states = new Map(strip.days.map((day) => [day.date, day.state]));
    expect(states.get('2026-10-11')).toBe('full');
    expect([...states].filter(([, state]) => state === 'available')).toHaveLength(14);
  });

  it('Scenario: a shift at another branch — U Kyaw Zin B1 9:00 AM – 12:00 PM, B3 from 1:00 PM', async () => {
    await s.prisma.employee_service_eligibilities.create({
      data: {
        id: randomUUID(),
        employee_id: U_KYAW_ZIN,
        branch_id: B3,
        service_id: HAIRCUT,
        home_allowed: false,
        effective_from: new Date('2026-09-01T00:00:00Z'),
      },
    });
    try {
      await shiftRow(s.prisma, {
        employee: U_KYAW_ZIN,
        branch: B1,
        date: '2026-10-06',
        start: '09:00',
        end: '12:00',
      });
      await shiftRow(s.prisma, {
        employee: U_KYAW_ZIN,
        branch: B3,
        date: '2026-10-06',
        start: '13:00',
        end: '21:00',
      });
      const times = startTimes(await ask.slots('2026-10-06', { employee_ids: [U_KYAW_ZIN] }));
      expect(times[0]).toBe('13:00');
      expect(times).toHaveLength(31);
    } finally {
      // hard-delete: CG-TEST-09 — remove the eligibility row this scenario added
      await s.prisma.employee_service_eligibilities.deleteMany({
        where: { employee_id: U_KYAW_ZIN, service_id: HAIRCUT },
      });
    }
  });
});

describe('bookings at any branch (D-BKG-08 · P3-RULE-05 · P2-RULE-08)', () => {
  const kept = async (): Promise<string> =>
    bookingRow(s.prisma, {
      employee: KO_AUNG,
      branch: B3,
      date: '2026-10-06',
      start: '14:00',
      end: '14:30',
      block: { start: '14:00', end: '14:35' },
      items: [haircut],
    });

  it('Scenario: around a booking with a buffer — 1:30 PM and 2:45 PM offered, 43 starts', async () => {
    await kept();
    const day = await ask.slots('2026-10-06', aung);
    const times = startTimes(day);
    expect(day.starts).toHaveLength(43);
    expect(times).toContain('13:30');
    expect(times).toContain('14:45');
    for (const gone of ['13:45', '14:00', '14:15', '14:30']) expect(times).not.toContain(gone);
  });

  it('Scenario: a booking at another branch — U Kyaw Zin, 28 starts', async () => {
    await s.prisma.employee_service_eligibilities.create({
      data: {
        id: randomUUID(),
        employee_id: U_KYAW_ZIN,
        branch_id: B3,
        service_id: HAIRCUT,
        home_allowed: false,
        effective_from: new Date('2026-09-01T00:00:00Z'),
      },
    });
    try {
      await shiftRow(s.prisma, {
        employee: U_KYAW_ZIN,
        branch: B3,
        date: '2026-10-06',
        start: '13:00',
        end: '21:00',
      });
      await bookingRow(s.prisma, {
        employee: U_KYAW_ZIN,
        branch: B1,
        date: '2026-10-06',
        start: '14:00',
        end: '14:30',
        items: [{ ...haircut, buffer: 0 }],
      });
      const times = startTimes(await ask.slots('2026-10-06', { employee_ids: [U_KYAW_ZIN] }));
      expect(times).toHaveLength(28);
      expect(times).toContain('13:30');
      expect(times).toContain('14:30');
      for (const gone of ['13:45', '14:00', '14:15']) expect(times).not.toContain(gone);
    } finally {
      // hard-delete: CG-TEST-09 — remove the eligibility row this scenario added
      await s.prisma.employee_service_eligibilities.deleteMany({
        where: { employee_id: U_KYAW_ZIN, service_id: HAIRCUT },
      });
    }
  });

  it('Scenario: a STARTED booking keeps its block', async () => {
    await bookingRow(s.prisma, {
      employee: KO_AUNG,
      branch: B3,
      date: '2026-10-06',
      start: '14:00',
      end: '14:30',
      status: BookingStatus.STARTED,
      items: [{ ...haircut, buffer: 0 }],
    });
    expect(startTimes(await ask.slots('2026-10-06', aung))).not.toContain('14:00');
  });

  it('Scenario: cancelled and completed bookings take no time', async () => {
    for (const status of [BookingStatus.CANCELLED, BookingStatus.COMPLETED]) {
      await bookingRow(s.prisma, {
        employee: KO_AUNG,
        branch: B3,
        date: '2026-10-06',
        start: '14:00',
        end: '14:30',
        status,
        items: [{ ...haircut, buffer: 0 }],
      });
    }
    const day = await ask.slots('2026-10-06', aung);
    expect(day.starts).toHaveLength(47);
    expect(startTimes(day)).toContain('14:00');
  });

  it('Scenario: rescheduling excludes the booking itself; an unknown id excludes nothing', async () => {
    const id = await kept();
    const day = await ask.slots('2026-10-06', { ...aung, exclude_booking_id: id });
    expect(day.starts).toHaveLength(47);
    expect(startTimes(day)).toContain('14:00');
    const unknown = await ask.slots('2026-10-06', {
      ...aung,
      exclude_booking_id: '00000000-0000-4000-8000-000000000000',
    });
    expect(unknown.starts).toHaveLength(43);
  });

  it('Scenario: one barber is booked — any barber lists Ko Min only at 2:00 PM', async () => {
    await kept();
    const any = await ask.slots('2026-10-06');
    const byTime = new Map(any.starts.map((start) => [hhmm(start.starts_at), start.employee_ids]));
    expect(byTime.get('14:00')).toStrictEqual([KO_MIN]);
    expect(byTime.get('13:30')).toHaveLength(2);
    expect(byTime.get('14:45')).toHaveLength(2);
    const asked = await ask.slots('2026-10-06', aung);
    expect(asked.starts.every((start) => start.employee_ids.join() === KO_AUNG)).toBe(true);
  });
});

describe('leave (D-LV-03 · D-LV-04 · D-LV-05)', () => {
  it('Scenario: a pending morning leave — first start 1:00 PM, 31 starts', async () => {
    await leaveRow(s.prisma, {
      employee: KO_MIN,
      start: '2026-10-07',
      portion: 2,
      status: LeaveStatus.PENDING,
    });
    const day = await ask.slots('2026-10-07', min);
    expect(startTimes(day)[0]).toBe('13:00');
    expect(day.starts).toHaveLength(31);
  });

  it('Scenario: an approved afternoon leave — 9:00 AM … 12:30 PM, 15 starts', async () => {
    await leaveRow(s.prisma, {
      employee: KO_MIN,
      start: '2026-10-07',
      portion: 3,
      status: LeaveStatus.APPROVED,
    });
    const times = startTimes(await ask.slots('2026-10-07', min));
    expect(times).toHaveLength(15);
    expect(times.at(-1)).toBe('12:30');
    expect(times).not.toContain('12:45');
  });

  it('Scenario: approved full days — 08/Oct and 09/Oct are full; any barber lists Ko Aung only', async () => {
    await leaveRow(s.prisma, {
      employee: KO_MIN,
      start: '2026-10-08',
      end: '2026-10-09',
      status: LeaveStatus.APPROVED,
    });
    const strip = await ask.dates(min);
    const states = new Map(strip.days.map((day) => [day.date, day.state]));
    expect(states.get('2026-10-08')).toBe('full');
    expect(states.get('2026-10-09')).toBe('full');
    const any = await ask.slots('2026-10-08');
    expect(any.starts.every((start) => start.employee_ids.join() === KO_AUNG)).toBe(true);
  });

  it('Scenario: a rejected or cancelled leave frees the day', async () => {
    await leaveRow(s.prisma, {
      employee: KO_MIN,
      start: '2026-10-08',
      status: LeaveStatus.REJECTED,
    });
    await leaveRow(s.prisma, {
      employee: KO_MIN,
      start: '2026-10-08',
      status: LeaveStatus.CANCELLED,
    });
    expect((await ask.slots('2026-10-08', min)).starts).toHaveLength(47);
  });

  it('Scenario: another cutoff — 12:00 moves the first start to 12:00 PM', async () => {
    await changes.setting('leave.half_day_cutoff_time', '12:00');
    await leaveRow(s.prisma, {
      employee: KO_MIN,
      start: '2026-10-07',
      portion: 2,
      status: LeaveStatus.PENDING,
    });
    expect(startTimes(await ask.slots('2026-10-07', min))[0]).toBe('12:00');
  });
});

describe('in-progress visits (P2-RULE-10 step 3 · P4-RULE-02 · D-VIS-13)', () => {
  const at = (time: string): Date => mmt('2026-10-05', time);

  it('Scenario: a walk-in haircut in progress — Ko Aung 10:45 AM, Ko Min 10:15 AM', async () => {
    await visitRow(s.prisma, {
      employee: KO_AUNG,
      date: '2026-10-05',
      start: '10:05',
      lines: [HAIRCUT],
    });
    s.clock?.set(at('10:10'));
    const day = await ask.slots('2026-10-05');
    expect(day.starts[0]?.employee_ids).toStrictEqual([KO_MIN]);
    expect(hhmm(day.starts[0]?.starts_at ?? NOW)).toBe('10:15');
    const aungFirst = day.starts.find((start) => start.employee_ids.includes(KO_AUNG));
    expect(hhmm(aungFirst?.starts_at ?? NOW)).toBe('10:45');
  });

  it('Scenario: a walk-in without a service line yet — busy until 10:21, first start 10:30', async () => {
    await visitRow(s.prisma, { employee: KO_AUNG, date: '2026-10-05', start: '10:05' });
    s.clock?.set(at('10:06'));
    const times = startTimes(await ask.slots('2026-10-05', aung));
    expect(times).not.toContain('10:15');
    expect(times[0]).toBe('10:30');
  });

  it('Scenario: two visits at once — busy until 11:05, first start 11:15', async () => {
    await visitRow(s.prisma, {
      employee: KO_AUNG,
      date: '2026-10-05',
      start: '10:05',
      lines: [HAIRCUT],
    });
    await visitRow(s.prisma, {
      employee: KO_AUNG,
      date: '2026-10-05',
      start: '10:20',
      lines: [HAIRCUT, SHAVE],
    });
    s.clock?.set(at('10:25'));
    expect(startTimes(await ask.slots('2026-10-05', aung))[0]).toBe('11:15');
  });

  it('Scenario: a visit that runs late — busy until now, first start 10:45', async () => {
    await visitRow(s.prisma, {
      employee: KO_AUNG,
      date: '2026-10-05',
      start: '10:05',
      lines: [HAIRCUT],
    });
    s.clock?.set(at('10:40'));
    expect(startTimes(await ask.slots('2026-10-05', aung))[0]).toBe('10:45');
  });

  it('Scenario: a completed visit — first start 10:30', async () => {
    await visitRow(s.prisma, {
      employee: KO_AUNG,
      date: '2026-10-05',
      start: '10:05',
      lines: [HAIRCUT],
      completedAt: '10:20',
    });
    s.clock?.set(at('10:21'));
    expect(startTimes(await ask.slots('2026-10-05', aung))[0]).toBe('10:30');
  });

  it('Scenario: a late-entry visit takes no time', async () => {
    await visitRow(s.prisma, {
      employee: KO_AUNG,
      date: '2026-10-05',
      start: '10:05',
      lines: [HAIRCUT],
      lateEntry: true,
    });
    s.clock?.set(at('10:10'));
    expect(startTimes(await ask.slots('2026-10-05', aung))[0]).toBe('10:15');
  });
});

describe('now, the grid and the union (D-BKG-23 · D-BKG-07 · D-BKG-05)', () => {
  it('Scenario: exactly on a boundary — 10:00:00 AM gives 10:15 AM, 42 starts', async () => {
    const day = await ask.slots('2026-10-05', min);
    expect(startTimes(day)[0]).toBe('10:15');
    expect(day.starts).toHaveLength(42);
  });

  it('Scenario: one second earlier and one second later', async () => {
    s.clock?.set(new Date('2026-10-05T09:59:59+06:30'));
    const early = await ask.slots('2026-10-05', min);
    expect(startTimes(early)[0]).toBe('10:00');
    expect(early.starts).toHaveLength(43);
    s.clock?.set(new Date('2026-10-05T10:00:01+06:30'));
    const late = await ask.slots('2026-10-05', min);
    expect(startTimes(late)[0]).toBe('10:15');
    expect(late.starts).toHaveLength(42);
  });

  it('Scenario: a five-minute grid — first start 10:05 AM', async () => {
    await changes.setting('booking.slot_interval_minutes', 5);
    expect(startTimes(await ask.slots('2026-10-05', min))[0]).toBe('10:05');
  });

  it('Scenario: the last start of the day has passed — 8:30 PM', async () => {
    s.clock?.set(new Date('2026-10-05T20:30:00+06:30'));
    const strip = await ask.dates(min);
    expect(strip.days[0]?.state).toBe('full');
    expect(strip.days[1]).toMatchObject({ state: 'available' });
    expect(iso(strip.days[1]?.first_slot_at ?? null)).toBe('2026-10-06T09:00:00+06:30');
    const day = await ask.slots('2026-10-05', min);
    expect(day.starts).toStrictEqual([]);
    expect(iso(day.next_available_at)).toBe('2026-10-06T09:00:00+06:30');
  });

  it("Scenario: the owner's last-slot example — 5-minute grid, buffer 10, last start 8:20 PM", async () => {
    await changes.setting('booking.slot_interval_minutes', 5);
    await changes.serviceBuffer(HAIRCUT, 10);
    const times = startTimes(await ask.slots('2026-10-06', min));
    expect(times.at(-1)).toBe('20:20');
    expect(times).not.toContain('20:25');
  });

  it('Scenario: a shift that starts off the grid — 9:10 AM gives 9:15 AM', async () => {
    await archiveShifts(s.prisma, [KO_MIN], { from: '2026-10-06', to: '2026-10-06' });
    await shiftRow(s.prisma, {
      employee: KO_MIN,
      branch: B3,
      date: '2026-10-06',
      start: '09:10',
      end: '21:00',
    });
    expect(startTimes(await ask.slots('2026-10-06', min))[0]).toBe('09:15');
  });

  it('Scenario: a thirty-minute grid — 24 starts, slot_interval_minutes 30', async () => {
    await changes.setting('booking.slot_interval_minutes', 30);
    const day = await ask.slots('2026-10-06', min);
    expect(day.interval).toBe(30);
    expect(day.starts).toHaveLength(24);
    expect(startTimes(day).slice(0, 2)).toStrictEqual(['09:00', '09:30']);
    expect(startTimes(day).at(-1)).toBe('20:30');
  });
});
