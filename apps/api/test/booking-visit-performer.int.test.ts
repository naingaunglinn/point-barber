import { randomUUID } from 'node:crypto';

import { BookingStatus, ErrorCode } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/common/database/prisma.service.js';
import { TransactionRunner } from '../src/common/database/transaction-runner.js';
import { ProblemException } from '../src/common/http/problem.exception.js';
import { Visits } from '../src/modules/delivery/index.js';
import { booked, bookedForMin } from './helpers/booking-start.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';
import { KO_AUNG, KO_MIN, MA_HNIN, type FixturePerson, as } from './helpers/walkin.js';

// add-booking-visit-start tasks 2.3 and 2.4 — visits spec "The default performer of a START from a booking
// is the booked barber, and a different performer needs a reason" (D-VIS-03 · D-VIS-04 · D-VIS-12 ·
// P4-RULE-02 #2 / #6 · API-DATA-11), through `Visits.start`. Ko Aung is E004, Ko Min E005, Ma Hnin E002
// (Manager · B3). The clock is 05/Oct/2026 2:05 PM MMT.
const { branches, employees, users } = FIXTURE_IDS;

let s: SeededApp;
let prisma: PrismaService;
let visits: Visits;

beforeAll(async () => {
  s = await seededApp(new Date('2026-10-05T14:05:00+06:30'));
  prisma = s.app.get(PrismaService);
  visits = s.app.get(Visits);
});
afterAll(() => s.close());

interface Body {
  performed_by_employee_id?: string;
  performer_change_reason?: string;
  proxy_reason?: 1 | 2;
}
const startBooking = (who: FixturePerson, bookingId: string, extra: Body = {}) =>
  as(who, () =>
    visits.start(
      who.viewer,
      who.scope,
      { branch_id: branches.B3, booking_id: bookingId, ...extra },
      randomUUID(),
    ),
  );

async function refusal(work: () => Promise<unknown>): Promise<ProblemException> {
  try {
    await work();
  } catch (error) {
    if (error instanceof ProblemException) return error;
    throw error;
  }
  throw new Error('expected a refusal');
}
const statusOf = async (id: string) =>
  (await prisma.bookings.findUniqueOrThrow({ where: { id } })).status;
const visitsOf = (id: string) => prisma.visits.count({ where: { booking_id: id } });
const storedReason = async (visitId: string) =>
  (await prisma.visits.findUniqueOrThrow({ where: { id: visitId } })).performer_change_reason;

/** Ends the employee's B3 assignment on 04/Oct/2026 for `work`, then restores it. */
async function withoutAssignment(employeeId: string, work: () => Promise<void>): Promise<void> {
  const assignment = await prisma.employee_branches.findFirstOrThrow({
    where: { employee_id: employeeId, branch_id: branches.B3 },
  });
  await prisma.employee_branches.update({
    where: { id: assignment.id },
    data: { effective_to: new Date('2026-10-04T00:00:00Z') },
  });
  try {
    await work();
  } finally {
    await prisma.employee_branches.update({
      where: { id: assignment.id },
      data: { effective_to: null },
    });
  }
}

describe('The performer of a START from a booking (task 2.3 / 2.4 · P4-RULE-02 #2 / #6)', () => {
  it('Scenario: The booked barber starts his own booking — performer, recorder, no reasons', async () => {
    const id = await booked(prisma);
    const { visit } = await startBooking(KO_AUNG, id);
    expect(visit).toMatchObject({
      performed_by: { id: employees.E004 },
      started_by: { user_id: users.E004 },
      proxy_reason: null,
      performer_change_reason: null,
    });
  });

  it('Scenario: Ko Min does Ko Aung customer himself, with a reason', async () => {
    const id = await booked(prisma);
    const { visit } = await startBooking(KO_MIN, id, {
      performed_by_employee_id: employees.E005,
      performer_change_reason: 'Ko Aung is with another customer',
    });
    expect(visit).toMatchObject({
      performed_by: { id: employees.E005 },
      started_by: { user_id: users.E005 },
      proxy_reason: null,
      performer_change_reason: 'Ko Aung is with another customer',
    });
    expect(await statusOf(id)).toBe(BookingStatus.STARTED);
  });

  it.each([[undefined], ['   ']])(
    'Scenario: A different barber without a reason (%j) — 400 reason_required, nothing created',
    async (reason) => {
      const id = await booked(prisma);
      const error = await refusal(() =>
        startBooking(KO_MIN, id, {
          performed_by_employee_id: employees.E005,
          ...(reason === undefined ? {} : { performer_change_reason: reason }),
        }),
      );
      expect([error.code, error.status]).toStrictEqual([ErrorCode.REASON_REQUIRED, 400]);
      expect(await visitsOf(id)).toBe(0);
      expect(await statusOf(id)).toBe(BookingStatus.BOOKED);
    },
  );

  it('Scenario: The reason at 1,000 characters is stored; at 1,001 it is 400 validation naming the member', async () => {
    const at = await booked(prisma);
    const limit = 'x'.repeat(1000);
    const { visit } = await startBooking(KO_MIN, at, {
      performed_by_employee_id: employees.E005,
      performer_change_reason: limit,
    });
    expect(await storedReason(visit.id)).toBe(limit);

    const over = await booked(prisma);
    const error = await refusal(() =>
      startBooking(KO_MIN, over, {
        performed_by_employee_id: employees.E005,
        performer_change_reason: 'x'.repeat(1001),
      }),
    );
    expect([error.code, error.status]).toStrictEqual([ErrorCode.VALIDATION, 400]);
    expect(error.options.errors?.[0]?.field).toBe('performer_change_reason');
    expect(await visitsOf(over)).toBe(0);
  });

  it('Scenario: A reason for the booked barber himself is ignored and stored as null', async () => {
    const id = await booked(prisma);
    const { visit } = await startBooking(KO_AUNG, id, { performer_change_reason: 'not needed' });
    expect(visit.performer_change_reason).toBeNull();
    expect(await storedReason(visit.id)).toBeNull();
  });

  it('Scenario: A manager starts Ko Aung booking for him — reason_required without proxy_reason, 201 with 1', async () => {
    const id = await booked(prisma);
    const error = await refusal(() => startBooking(MA_HNIN, id));
    expect([error.code, error.status]).toStrictEqual([ErrorCode.REASON_REQUIRED, 400]);
    expect(await visitsOf(id)).toBe(0);
    const { visit } = await startBooking(MA_HNIN, id, { proxy_reason: 1 });
    expect(visit).toMatchObject({
      performed_by: { id: employees.E004 },
      started_by: { user_id: users.E002 },
      proxy_reason: 1,
      performer_change_reason: null,
    });
  });

  it('Scenario: A manager names a third barber — both reasons are stored', async () => {
    const id = await booked(prisma);
    const { visit } = await startBooking(MA_HNIN, id, {
      performed_by_employee_id: employees.E005,
      proxy_reason: 2,
      performer_change_reason: 'Ko Aung called in sick',
    });
    expect(visit).toMatchObject({
      performed_by: { id: employees.E005 },
      started_by: { user_id: users.E002 },
      proxy_reason: 2,
      performer_change_reason: 'Ko Aung called in sick',
    });
  });

  it('Scenario: The booked barber is no longer assigned — 422 not_assigned_to_branch, the booking stays BOOKED', async () => {
    const id = await bookedForMin(prisma);
    await withoutAssignment(employees.E005, async () => {
      const error = await refusal(() => startBooking(KO_MIN, id));
      expect([error.code, error.status]).toStrictEqual([ErrorCode.NOT_ASSIGNED_TO_BRANCH, 422]);
      expect(await statusOf(id)).toBe(BookingStatus.BOOKED);
    });
  });

  it('Scenario: A reason-1 recorder whose assignment ended is 422; reason 2 is 201', async () => {
    const id = await booked(prisma);
    await withoutAssignment(employees.E002, async () => {
      const error = await refusal(() => startBooking(MA_HNIN, id, { proxy_reason: 1 }));
      expect([error.code, error.status]).toStrictEqual([ErrorCode.NOT_ASSIGNED_TO_BRANCH, 422]);
      expect(await visitsOf(id)).toBe(0);
      const { visit } = await startBooking(MA_HNIN, id, { proxy_reason: 2 });
      expect(visit).toMatchObject({
        performed_by: { id: employees.E004 },
        started_by: { user_id: users.E002 },
        proxy_reason: 2,
      });
    });
  });

  it('Scenario: The booking moved to another barber while START was running — 409 conflict, still BOOKED with the new barber', async () => {
    const id = await booked(prisma);
    const runner = s.app.get(TransactionRunner);
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let locked: () => void = () => undefined;
    const lockTaken = new Promise<void>((resolve) => {
      locked = resolve;
    });
    // A reschedule that gave the booking to Ko Min: it holds the row lock until START has read the booking.
    const reschedule = runner.run(async (tx) => {
      await tx.$queryRaw`SELECT id FROM bookings WHERE id = ${id}::uuid FOR UPDATE`;
      await tx.bookings.update({ where: { id }, data: { booked_employee_id: employees.E005 } });
      locked();
      await held;
    });
    await lockTaken;
    const racing = refusal(() => startBooking(MA_HNIN, id, { proxy_reason: 1 }));
    await new Promise((resolve) => setTimeout(resolve, 700));
    release();
    await reschedule;
    const error = await racing;
    expect([error.code, error.status]).toStrictEqual([ErrorCode.CONFLICT, 409]);
    expect(await visitsOf(id)).toBe(0);
    const row = await prisma.bookings.findUniqueOrThrow({ where: { id } });
    expect([row.status, row.booked_employee_id]).toStrictEqual([
      BookingStatus.BOOKED,
      employees.E005,
    ]);
  });
});
