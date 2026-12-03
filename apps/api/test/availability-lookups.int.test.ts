import { randomUUID } from 'node:crypto';

import { LeaveStatus } from '@point/shared';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/common/database/prisma.service.js';
import { TransactionRunner } from '../src/common/database/transaction-runner.js';
import { Availability } from '../src/modules/scheduling/index.js';
import {
  B3,
  HAIRCUT,
  KO_AUNG,
  KO_MIN,
  MA_THIDA,
  NOW,
  baseShifts,
  closureRow,
  leaveRow,
  mmt,
  visitRow,
} from './builders/availability.js';
import { Changes } from './builders/availability-changes.js';
import { asker, hhmm, iso, request, startTimes } from './helpers/availability.js';
import { expectQueryCount } from './helpers/query-count.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-availability-lookup tasks 4.4 · 4.4a — the date strip, the slot list and the next free time of the
// function (P2.AVL.01 – 03 · design D4 · D9): the shapes, the loaded range after the requested dates, and
// the number of statements (CG-DB-09), which stays fixed whatever the window or the number of barbers.
let s: SeededApp;
let prisma: PrismaService;
let changes: Changes;
let ask: ReturnType<typeof asker>;

beforeAll(async () => {
  s = await seededApp(NOW);
  prisma = s.app.get(PrismaService);
  changes = new Changes(s, prisma);
  ask = asker(s);
  await baseShifts(prisma);
});
afterEach(async () => {
  s.clock?.set(NOW);
  await changes.revert();
});
afterAll(() => s.close());

const min = { employee_ids: [KO_MIN] };

describe('the date strip (P2.AVL.01)', () => {
  it('Scenario: the strip of one barber at 10:00 AM on 05/Oct', async () => {
    const strip = await ask.dates(min);
    expect(strip.branch_id).toBe(B3);
    expect(strip.no_eligible_employee).toBe(false);
    expect(strip.days[0]?.state).toBe('available');
    expect(iso(strip.days[0]?.first_slot_at ?? null)).toBe('2026-10-05T10:15:00+06:30');
    expect(iso(strip.days[1]?.first_slot_at ?? null)).toBe('2026-10-06T09:00:00+06:30');
    expect(iso(strip.next_available_at)).toBe('2026-10-05T10:15:00+06:30');
  });

  it('Scenario: part of the window — 3 entries, the window stays 05/Oct … 19/Oct', async () => {
    const strip = await ask.dates({ ...min, from: '2026-10-10', to: '2026-10-12' });
    expect(strip.days.map((day) => day.date)).toStrictEqual([
      '2026-10-10',
      '2026-10-11',
      '2026-10-12',
    ]);
    expect(strip.window).toStrictEqual({ from: '2026-10-05', to: '2026-10-19' });
  });

  it('Scenario: the next free time lies after the requested dates (task 4.4a — the loaded range)', async () => {
    await leaveRow(s.prisma, {
      employee: KO_MIN,
      start: '2026-10-05',
      end: '2026-10-09',
      status: LeaveStatus.APPROVED,
    });
    const strip = await ask.dates({ ...min, from: '2026-10-05', to: '2026-10-07' });
    expect(strip.days.map((day) => day.state)).toStrictEqual(['full', 'full', 'full']);
    expect(iso(strip.next_available_at)).toBe('2026-10-10T09:00:00+06:30');
  });

  it('Scenario: a day with no slot and a later free one gives that later start', async () => {
    await leaveRow(s.prisma, {
      employee: KO_MIN,
      start: '2026-10-07',
      status: LeaveStatus.APPROVED,
    });
    const strip = await ask.dates({ ...min, from: '2026-10-07', to: '2026-10-07' });
    expect(strip.days[0]?.state).toBe('full');
    expect(iso(strip.next_available_at)).toBe('2026-10-08T09:00:00+06:30');
  });

  it('Scenario: fully booked for the whole window — 15 full dates, next_available_at null', async () => {
    await leaveRow(s.prisma, {
      employee: KO_MIN,
      start: '2026-10-05',
      end: '2026-10-19',
      status: LeaveStatus.APPROVED,
    });
    const strip = await ask.dates(min);
    expect(strip.days).toHaveLength(15);
    expect(strip.days.every((day) => day.state === 'full')).toBe(true);
    expect(strip.next_available_at).toBeNull();
    expect(strip.no_eligible_employee).toBe(false);
  });

  it('Scenario: the strip with any barber lists both barbers on each start', async () => {
    const strip = await ask.dates();
    expect(strip.days.every((day) => day.state === 'available')).toBe(true);
    expect(strip.days[1]?.starts[0]?.employee_ids).toHaveLength(2);
  });
});

describe('the slot list (P2.AVL.02)', () => {
  it('Scenario: a full day of one barber — 47 starts with their blocks, no next_available_at', async () => {
    const day = await ask.slots('2026-10-06', min);
    expect(day.date).toBe('2026-10-06');
    expect(day.interval).toBe(15);
    expect(day.block_minutes).toBe(30);
    expect(day.duration_minutes).toBe(30);
    expect(day.no_eligible_employee).toBe(false);
    expect(day.next_available_at).toBeNull();
    expect(day.starts).toHaveLength(47);
    const first = day.starts[0];
    expect(iso(first?.starts_at ?? null)).toBe('2026-10-06T09:00:00+06:30');
    expect(iso(first?.ends_at ?? null)).toBe('2026-10-06T09:30:00+06:30');
    expect(iso(first?.block_starts_at ?? null)).toBe('2026-10-06T09:00:00+06:30');
    expect(iso(first?.block_ends_at ?? null)).toBe('2026-10-06T09:30:00+06:30');
    expect(first?.employee_ids).toStrictEqual([KO_MIN]);
    expect(startTimes(day).at(-1)).toBe('20:30');
  });

  it('Scenario: no time left today — slots empty, next_available_at 06/Oct 9:00 AM', async () => {
    s.clock?.set(mmt('2026-10-05', '20:30'));
    const day = await ask.slots('2026-10-05', min);
    expect(day.starts).toStrictEqual([]);
    expect(iso(day.next_available_at)).toBe('2026-10-06T09:00:00+06:30');
  });

  it('Scenario: a day with nobody free gives the earliest start on a later date, closed dates skipped', async () => {
    await leaveRow(s.prisma, {
      employee: KO_MIN,
      start: '2026-10-07',
      end: '2026-10-08',
      status: LeaveStatus.APPROVED,
    });
    await closureRow(s.prisma, { branch: B3, start: '2026-10-09', end: '2026-10-09' });
    const day = await ask.slots('2026-10-07', min);
    expect(day.starts).toStrictEqual([]);
    expect(iso(day.next_available_at)).toBe('2026-10-10T09:00:00+06:30');
  });
});

describe('next available (P2.AVL.03)', () => {
  it('Scenario: next available on the barber cards — Ko Aung 10:45, Ko Min 10:15, nobody else', async () => {
    await visitRow(s.prisma, {
      employee: KO_AUNG,
      date: '2026-10-05',
      start: '10:05',
      lines: [HAIRCUT],
    });
    s.clock?.set(mmt('2026-10-05', '10:10'));
    const items = await ask.next();
    expect(items.map((item) => item.employee_id).sort()).toStrictEqual([KO_AUNG, KO_MIN].sort());
    const byId = new Map(items.map((item) => [item.employee_id, iso(item.next_available_at)]));
    expect(byId.get(KO_AUNG)).toBe('2026-10-05T10:45:00+06:30');
    expect(byId.get(KO_MIN)).toBe('2026-10-05T10:15:00+06:30');
  });

  it('Scenario: a barber away for the whole window — Ko Min and Ma Thida are null, in request order', async () => {
    await leaveRow(s.prisma, {
      employee: KO_MIN,
      start: '2026-10-05',
      end: '2026-10-19',
      status: LeaveStatus.APPROVED,
    });
    const items = await ask.next({ employee_ids: [KO_MIN, MA_THIDA] });
    expect(items).toStrictEqual([
      { employee_id: KO_MIN, next_available_at: null },
      { employee_id: MA_THIDA, next_available_at: null },
    ]);
  });

  it('Scenario: closed days are skipped', async () => {
    await closureRow(s.prisma, { branch: B3, start: '2026-10-05', end: '2026-10-06' });
    const [item] = await ask.next(min);
    expect(iso(item?.next_available_at ?? null)).toBe('2026-10-07T09:00:00+06:30');
  });
});

describe('a fixed number of statements (CG-DB-09 · design D4)', () => {
  const strip = (employeeIds?: readonly string[]) => () =>
    s.app.get(Availability).dates(prisma, {
      ...request(),
      ...(employeeIds === undefined ? {} : { employee_ids: employeeIds }),
    });

  it('Scenario: the whole window with any barber takes at most 16 statements (task 4.4)', async () => {
    const { count } = await expectQueryCount(strip(), 16);
    expect(count).toBeGreaterThan(0);
  });

  it('Scenario: the loaded range after the requested dates adds no statement (task 4.4a)', async () => {
    await leaveRow(s.prisma, {
      employee: KO_MIN,
      start: '2026-10-05',
      end: '2026-10-09',
      status: LeaveStatus.APPROVED,
    });
    await expectQueryCount(
      () =>
        s.app
          .get(Availability)
          .dates(prisma, { ...request(min), from: '2026-10-05', to: '2026-10-07' }),
      16,
    );
  });

  it('Scenario: one date and the whole window send the same number of statements', async () => {
    const whole = await expectQueryCount(strip(), 16);
    const one = await expectQueryCount(
      () =>
        s.app
          .get(Availability)
          .dates(prisma, { ...request(), from: '2026-10-05', to: '2026-10-05' }),
      16,
    );
    expect(one.count).toBe(whole.count);
  });

  it('Scenario: an in-progress walk-in adds its own loads, not one per date (reported for A5)', async () => {
    await visitRow(s.prisma, {
      employee: KO_AUNG,
      date: '2026-10-05',
      start: '09:50',
      lines: [HAIRCUT],
    });
    const without = await expectQueryCount(strip(), 23);
    const one = await expectQueryCount(
      () =>
        s.app
          .get(Availability)
          .dates(prisma, { ...request(), from: '2026-10-05', to: '2026-10-05' }),
      23,
    );
    expect(one.count).toBe(without.count);
    expect(hhmm(NOW)).toBe('10:00');
  });
});

describe("the caller's transaction (the departure of #208: BranchClosures.onDates takes no tx)", () => {
  it("Scenario: a closure written in the caller's open transaction is seen by the lookup", async () => {
    const runner = s.app.get(TransactionRunner);
    const state = await runner.run(async (tx) => {
      await tx.branch_closures.create({
        data: {
          id: randomUUID(),
          branch_id: B3,
          start_date: new Date('2026-10-12T00:00:00Z'),
          end_date: new Date('2026-10-12T00:00:00Z'),
          notice_mm: 'ပိတ်ရက်',
          created_by_user_id: (await tx.users.findFirstOrThrow({ select: { id: true } })).id,
        },
      });
      const strip = await s.app
        .get(Availability)
        .dates(tx, { ...request(min), from: '2026-10-12', to: '2026-10-12' });
      return strip.days[0]?.state;
    });
    expect(state).toBe('closed');
  });

  it('Scenario: the same through a plain Prisma transaction, which has no TransactionScope', async () => {
    const state = await prisma.$transaction(async (tx) => {
      await tx.branch_closures.create({
        data: {
          id: randomUUID(),
          branch_id: B3,
          start_date: new Date('2026-10-12T00:00:00Z'),
          end_date: new Date('2026-10-12T00:00:00Z'),
          notice_mm: 'ပိတ်ရက်',
          created_by_user_id: (await tx.users.findFirstOrThrow({ select: { id: true } })).id,
        },
      });
      const strip = await s.app
        .get(Availability)
        .dates(tx, { ...request(min), from: '2026-10-12', to: '2026-10-12' });
      return strip.days[0]?.state;
    });
    expect(state).toBe('closed');
  });
});
