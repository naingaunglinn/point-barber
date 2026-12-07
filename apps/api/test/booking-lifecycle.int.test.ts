import { randomUUID } from 'node:crypto';

import { BookingStatus, ErrorCode } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/common/database/prisma.service.js';
import { TransactionRunner } from '../src/common/database/transaction-runner.js';
import { ProblemException } from '../src/common/http/problem.exception.js';
import {
  BookingItemsForVisit,
  BookingLifecycle,
  BookingVisitLookup,
  Bookings,
} from '../src/modules/booking/index.js';
import { Visits } from '../src/modules/delivery/index.js';
import { booked, bookedForMin } from './helpers/booking-start.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';
import { KO_AUNG, as } from './helpers/walkin.js';

// add-booking-visit-start tasks 1.5 and 1.7 — the booking interfaces of Part 4 (design D1 · P3-RULE-09 ·
// ADR-001 rule 1): the unlocked pre-read, the row lock, the lifecycle writer with its expected status, the
// items of a booking and the port that gives the visit id of a booking. The clock is 05/Oct/2026 2:05 PM MMT.
const { branches, services } = FIXTURE_IDS;
const NOW = new Date('2026-10-05T14:05:00+06:30');

let s: SeededApp;
let prisma: PrismaService;
let runner: TransactionRunner;
let bookings: Bookings;
let lifecycle: BookingLifecycle;

beforeAll(async () => {
  s = await seededApp(NOW);
  prisma = s.app.get(PrismaService);
  runner = s.app.get(TransactionRunner);
  bookings = s.app.get(Bookings);
  lifecycle = s.app.get(BookingLifecycle);
});
afterAll(() => s.close());

const statusOf = async (id: string) =>
  (await prisma.bookings.findUniqueOrThrow({ where: { id } })).status;

async function refusal(work: () => Promise<unknown>): Promise<ProblemException> {
  try {
    await work();
  } catch (error) {
    if (error instanceof ProblemException) return error;
    throw error;
  }
  throw new Error('expected a refusal');
}

describe('Bookings.peek and Bookings.lockRow', () => {
  it('peek reads the booking without a lock; an unknown id is null', async () => {
    const id = await booked(prisma);
    expect(await bookings.peek(prisma, id)).toMatchObject({
      id,
      branch_id: branches.B3,
      business_date: '2026-10-05',
      status: BookingStatus.BOOKED,
    });
    expect(await bookings.peek(prisma, randomUUID())).toBeNull();
  });

  it('lockRow gives the row whatever its status, with the customer, location and fee', async () => {
    const cancelled = await booked(prisma, { status: BookingStatus.CANCELLED });
    const row = await runner.run((tx) => bookings.lockRow(tx, cancelled));
    expect(row).toMatchObject({
      id: cancelled,
      status: BookingStatus.CANCELLED,
      location_type: 1,
      home_address: null,
      transport_fee_amount: null,
    });
    expect(await runner.run((tx) => bookings.lockRow(tx, randomUUID()))).toBeNull();
  });
});

describe('BookingLifecycle (task 1.5 · P3-RULE-09)', () => {
  it('markStarted turns BOOKED into STARTED and stamps updated_at', async () => {
    const id = await booked(prisma);
    await runner.run((tx) => lifecycle.markStarted(tx, id, NOW));
    const row = await prisma.bookings.findUniqueOrThrow({ where: { id } });
    expect([row.status, row.updated_at.toISOString()]).toStrictEqual([
      BookingStatus.STARTED,
      NOW.toISOString(),
    ]);
  });

  it.each([[BookingStatus.STARTED], [BookingStatus.COMPLETED], [BookingStatus.CANCELLED]] as const)(
    'markStarted of a booking in status %i is 409 with context.status, nothing changes',
    async (status) => {
      const id = await booked(prisma, { status });
      const error = await refusal(() => runner.run((tx) => lifecycle.markStarted(tx, id, NOW)));
      expect([error.code, error.status]).toStrictEqual([ErrorCode.INVALID_TRANSITION, 409]);
      expect(error.options.context).toStrictEqual({ status });
      expect(await statusOf(id)).toBe(status);
    },
  );

  it('markStarted of an unknown booking is 404', async () => {
    const error = await refusal(() =>
      runner.run((tx) => lifecycle.markStarted(tx, randomUUID(), NOW)),
    );
    expect([error.code, error.status]).toStrictEqual([ErrorCode.NOT_FOUND, 404]);
  });

  it('markCompleted turns STARTED into COMPLETED; a repeat and an unexpected status change nothing', async () => {
    const started = await booked(prisma, { status: BookingStatus.STARTED });
    await runner.run((tx) => lifecycle.markCompleted(tx, started, NOW));
    expect(await statusOf(started)).toBe(BookingStatus.COMPLETED);
    await runner.run((tx) => lifecycle.markCompleted(tx, started, NOW));
    expect(await statusOf(started)).toBe(BookingStatus.COMPLETED);
    const waiting = await booked(prisma);
    await runner.run((tx) => lifecycle.markCompleted(tx, waiting, NOW));
    expect(await statusOf(waiting)).toBe(BookingStatus.BOOKED);
  });

  it('a second connection waits for the row lock, then meets the new status', async () => {
    const id = await booked(prisma);
    // The second run starts from the test, not from inside the first run's work: a run() inside a run()
    // is refused at once (TransactionRunner), which is not the lock wait this case is about.
    let lockTaken!: () => void;
    const taken = new Promise<void>((resolve) => (lockTaken = resolve));
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const first = runner.run(async (tx) => {
      await lifecycle.markStarted(tx, id, NOW);
      lockTaken();
      await held;
    });
    await taken;
    let secondSettled = false;
    const second = refusal(() =>
      runner.run((other) => lifecycle.markStarted(other, id, NOW)),
    ).finally(() => {
      secondSettled = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(secondSettled).toBe(false);
    release();
    await first;
    const error = await second;
    expect([error.code, error.options.context]).toStrictEqual([
      ErrorCode.INVALID_TRANSITION,
      { status: BookingStatus.STARTED },
    ]);
  });
});

describe('BookingItemsForVisit and BookingVisitLookup (task 1.5 / 1.7 · design D1)', () => {
  it('gives the items of a booking in sort_order, prices in whole MMK', async () => {
    const id = await bookedForMin(prisma);
    const items = await s.app.get(BookingItemsForVisit).of(prisma, id);
    expect(
      items.map((item) => [item.service_id, item.unit_price_amount, item.sort_order]),
    ).toStrictEqual([
      [services.HAIRCUT, 8000, 1],
      [services.SHAVE, 3000, 2],
    ]);
  });

  it('the port that delivery registers answers the visit of a started booking and nothing for the others', async () => {
    const startedId = await booked(prisma);
    const waitingId = await booked(prisma);
    const visits = s.app.get(Visits);
    const { visit } = await as(KO_AUNG, () =>
      visits.start(
        KO_AUNG.viewer,
        KO_AUNG.scope,
        { branch_id: branches.B3, booking_id: startedId },
        randomUUID(),
      ),
    );
    const lookup = s.app.get(BookingVisitLookup);
    const ids = await lookup.visitIdsOf(prisma, [startedId, waitingId]);
    expect([...ids]).toStrictEqual([[startedId, visit.id]]);
    expect((await lookup.visitIdsOf(prisma, [])).size).toBe(0);
  });
});
