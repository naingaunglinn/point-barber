import { randomUUID } from 'node:crypto';

import { BookingStatus, LeaveStatus } from '@point/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { TransactionRunner } from '../src/common/database/transaction-runner.js';
import { BookedBlocks } from '../src/modules/booking/bookings/booked-blocks.js';
import { PrismaService } from '../src/common/database/prisma.service.js';
import { BranchClosures } from '../src/modules/platform/index.js';
import { ShiftsRepository } from '../src/modules/scheduling/index.js';
import { LeavesRepository } from '../src/modules/scheduling/repositories/leaves.repository.js';
import {
  B1,
  B3,
  HAIRCUT,
  KO_AUNG,
  KO_HTET,
  KO_MIN,
  NOW,
  U_KYAW_ZIN,
  WINDOW,
  baseShifts,
  bookingRow,
  closureRow,
  datesOf,
  leaveRow,
  mmt,
  shiftRow,
} from './builders/availability.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-availability-lookup tasks 3.1 · 3.4 · 3.5 · 3.6 — the data sources of the availability function on
// real PostgreSQL 16 (design D4 queries 8 – 11 and D10): the builders' base rows, the shift and leave readers,
// the closure read and `BookedBlocks.busyBlocks`. Today is Monday 05/Oct/2026 10:00 AM MMT.
let s: SeededApp;
let prisma: PrismaService;

beforeAll(async () => {
  s = await seededApp(NOW);
  prisma = s.app.get(PrismaService);
  await baseShifts(prisma);
});
afterAll(() => s.close());

const run = <T>(work: (tx: Parameters<Parameters<TransactionRunner['run']>[0]>[0]) => Promise<T>) =>
  s.app.get(TransactionRunner).run(work);

describe('task 3.1 · the availability builders', () => {
  it('Scenario: the base shifts load — Ko Aung and Ko Min, B3, 9:00 AM – 9:00 PM, 16 dates each', async () => {
    const shifts = await run((tx) =>
      s.app.get(ShiftsRepository).activeShifts(tx, {
        employee_ids: [KO_AUNG, KO_MIN, KO_HTET, U_KYAW_ZIN],
        from: WINDOW.from,
        to: WINDOW.to,
      }),
    );
    expect(shifts).toHaveLength(32);
    expect(new Set(shifts.map((shift) => shift.employee_id))).toStrictEqual(
      new Set([KO_AUNG, KO_MIN]),
    );
    expect(shifts.every((shift) => shift.branch_id === B3)).toBe(true);
    const first = shifts[0];
    expect(first?.starts_at).toStrictEqual(mmt('2026-10-05', '09:00'));
    expect(first?.ends_at).toStrictEqual(mmt('2026-10-05', '21:00'));
    expect(datesOf(WINDOW.from, WINDOW.to)).toHaveLength(16);
  });
});

describe('task 3.4 · the shift reader (query 8)', () => {
  it('Scenario: an archived shift and a B1 shift are not returned for B3', async () => {
    // Ko Aung 11/Oct archived (design D10 "Shift variants").
    await prisma.schedule_shifts.updateMany({
      where: { employee_id: KO_AUNG, shift_date: new Date('2026-10-11T00:00:00Z') },
      data: { archived_at: NOW },
    });
    // U Kyaw Zin on 06/Oct: B1 9:00 AM – 12:00 PM, then B3 1:00 PM – 9:00 PM (spec-fixtures §10.4).
    await shiftRow(prisma, {
      employee: U_KYAW_ZIN,
      branch: B1,
      date: '2026-10-06',
      start: '09:00',
      end: '12:00',
    });
    await shiftRow(prisma, {
      employee: U_KYAW_ZIN,
      branch: B3,
      date: '2026-10-06',
      start: '13:00',
      end: '21:00',
    });
    const readers = s.app.get(ShiftsRepository);
    const atB3 = await run((tx) =>
      readers.activeShifts(tx, {
        employee_ids: [KO_AUNG, KO_MIN, U_KYAW_ZIN],
        branch_id: B3,
        from: '2026-10-06',
        to: '2026-10-11',
      }),
    );
    expect(
      atB3.filter((shift) => shift.employee_id === U_KYAW_ZIN).map((shift) => shift.starts_at),
    ).toStrictEqual([mmt('2026-10-06', '13:00')]);
    expect(
      atB3.filter((shift) => shift.employee_id === KO_AUNG).map((shift) => shift.shift_date),
    ).toStrictEqual(['2026-10-06', '2026-10-07', '2026-10-08', '2026-10-09', '2026-10-10']);
    const any = await run((tx) =>
      readers.activeShifts(tx, {
        employee_ids: [U_KYAW_ZIN],
        from: '2026-10-06',
        to: '2026-10-06',
      }),
    );
    expect(any.map((shift) => shift.branch_id)).toStrictEqual([B1, B3]);
  });
});

describe('task 3.4 · the leave reader (query 9)', () => {
  it('Scenario: PENDING and APPROVED leaves are returned, REJECTED and CANCELLED are not', async () => {
    const pending = await leaveRow(prisma, {
      employee: KO_MIN,
      start: '2026-10-07',
      portion: 2,
      status: LeaveStatus.PENDING,
    });
    const approved = await leaveRow(prisma, {
      employee: KO_MIN,
      start: '2026-10-07',
      portion: 3,
      status: LeaveStatus.APPROVED,
    });
    await leaveRow(prisma, {
      employee: KO_MIN,
      start: '2026-10-08',
      status: LeaveStatus.REJECTED,
    });
    await leaveRow(prisma, {
      employee: KO_MIN,
      start: '2026-10-09',
      status: LeaveStatus.CANCELLED,
    });
    await leaveRow(prisma, {
      employee: KO_AUNG,
      start: '2026-10-07',
      status: LeaveStatus.APPROVED,
    });
    const leaves = await run((tx) =>
      s.app.get(LeavesRepository).blocksFor(tx, {
        employee_ids: [KO_MIN],
        from: '2026-10-05',
        to: '2026-10-19',
      }),
    );
    expect(leaves.map((leave) => leave.id).sort()).toStrictEqual([pending, approved].sort());
    expect(leaves.map((leave) => leave.day_portion).sort()).toStrictEqual([2, 3]);
  });

  it('Scenario: a leave that spans the range edge is returned', async () => {
    const id = await leaveRow(prisma, {
      employee: KO_HTET,
      start: '2026-10-14',
      end: '2026-10-17',
      status: LeaveStatus.APPROVED,
    });
    const leaves = await run((tx) =>
      s.app.get(LeavesRepository).blocksFor(tx, {
        employee_ids: [KO_HTET],
        from: '2026-10-16',
        to: '2026-10-19',
      }),
    );
    expect(leaves.map((leave) => leave.id)).toStrictEqual([id]);
  });
});

describe('task 3.5 · BranchClosures.onDates as availability reads it', () => {
  it('Scenario: the 12/Oct – 13/Oct B3 closure gives two dates; archived and B1 closures are ignored', async () => {
    await closureRow(prisma, { branch: B3, start: '2026-10-12', end: '2026-10-13' });
    await closureRow(prisma, {
      branch: B3,
      start: '2026-10-05',
      end: '2026-10-06',
      archived: true,
    });
    await closureRow(prisma, { branch: B1, start: '2026-10-15', end: '2026-10-15' });
    const dates = await s.app
      .get(BranchClosures)
      .onDates({ branch_ids: [B3], from: '2026-10-05', to: '2026-10-19' });
    expect(dates.map((day) => [day.branch_id, day.date, day.notice_en])).toStrictEqual([
      [B3, '2026-10-12', 'Closed (test)'],
      [B3, '2026-10-13', 'Closed (test)'],
    ]);
  });
});

describe('task 3.6 · BookedBlocks.busyBlocks (query 10)', () => {
  const ask = (query: {
    employee_ids: string[];
    from_at: Date;
    to_at: Date;
    exclude_booking_id?: string | null;
  }) => run((tx) => s.app.get(BookedBlocks).busyBlocks(tx, query));
  const item = { service: HAIRCUT, price: 10_000n, minutes: 30 };
  let booked = '';
  let started = '';

  beforeAll(async () => {
    // Ko Aung on 06/Oct 2:00 – 2:30 PM, block to 2:35 PM (Haircut buffer 5 — spec-fixtures §10.4).
    booked = await bookingRow(prisma, {
      employee: KO_AUNG,
      branch: B3,
      date: '2026-10-06',
      start: '14:00',
      end: '14:30',
      block: { start: '14:00', end: '14:35' },
      items: [{ ...item, buffer: 5 }],
    });
    // A STARTED one at another branch counts too (D-BKG-08: any branch).
    started = await bookingRow(prisma, {
      employee: KO_AUNG,
      branch: B1,
      date: '2026-10-07',
      start: '10:00',
      end: '10:30',
      status: BookingStatus.STARTED,
      items: [item],
    });
    await bookingRow(prisma, {
      employee: KO_AUNG,
      branch: B3,
      date: '2026-10-06',
      start: '16:00',
      end: '16:30',
      status: BookingStatus.CANCELLED,
      items: [item],
    });
    await bookingRow(prisma, {
      employee: KO_AUNG,
      branch: B3,
      date: '2026-10-06',
      start: '17:00',
      end: '17:30',
      status: BookingStatus.COMPLETED,
      items: [item],
    });
    await bookingRow(prisma, {
      employee: KO_MIN,
      branch: B3,
      date: '2026-10-06',
      start: '11:00',
      end: '11:30',
      items: [item],
    });
    await bookingRow(prisma, {
      employee: KO_AUNG,
      branch: B3,
      date: '2026-10-09',
      start: '11:00',
      end: '11:30',
      items: [item],
    });
  });

  const range = { from_at: mmt('2026-10-06', '00:00'), to_at: mmt('2026-10-08', '00:00') };

  it('Scenario: BOOKED and STARTED blocks at any branch are returned, CANCELLED and COMPLETED are not', async () => {
    const blocks = await ask({ employee_ids: [KO_AUNG], ...range });
    expect(blocks.map((block) => [block.booking_id, block.status, block.branch_id])).toStrictEqual([
      [booked, BookingStatus.BOOKED, B3],
      [started, BookingStatus.STARTED, B1],
    ]);
    expect(blocks[0]?.block_ends_at).toStrictEqual(mmt('2026-10-06', '14:35'));
    expect(blocks[0]?.business_date).toBe('2026-10-06');
    expect(blocks[0]?.customer_name).toBe('Ma Su');
  });

  it('Scenario: only the asked employees and the asked range', async () => {
    const both = await ask({ employee_ids: [KO_AUNG, KO_MIN], ...range });
    expect(both).toHaveLength(3);
    const touching = await ask({
      employee_ids: [KO_AUNG],
      from_at: mmt('2026-10-06', '14:35'),
      to_at: mmt('2026-10-06', '15:00'),
    });
    expect(touching).toStrictEqual([]);
    expect(await ask({ employee_ids: [], ...range })).toStrictEqual([]);
  });

  it('Scenario: exclude_booking_id removes that booking; an unknown id is ignored', async () => {
    const without = await ask({ employee_ids: [KO_AUNG], exclude_booking_id: booked, ...range });
    expect(without.map((block) => block.booking_id)).toStrictEqual([started]);
    const unknown = await ask({
      employee_ids: [KO_AUNG],
      exclude_booking_id: randomUUID(),
      ...range,
    });
    expect(unknown).toHaveLength(2);
    const none = await ask({ employee_ids: [KO_AUNG], exclude_booking_id: null, ...range });
    expect(none).toHaveLength(2);
  });
});
