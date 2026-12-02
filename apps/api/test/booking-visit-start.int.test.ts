import { randomUUID } from 'node:crypto';

import {
  BookingStatus,
  ErrorCode,
  LocationType,
  type Mmk,
  VisitStatus,
  visitSchema,
} from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { isVisitOnePerBooking } from '../src/common/database/errors.js';
import { PrismaService } from '../src/common/database/prisma.service.js';
import { ProblemException } from '../src/common/http/problem.exception.js';
import { Visits } from '../src/modules/delivery/index.js';
import { bookingAt } from './builders/bookings.js';
import { booked } from './helpers/booking-start.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';
import { KO_AUNG, KO_HTET, KO_MIN, type FixturePerson, as } from './helpers/walkin.js';

// add-booking-visit-start tasks 2.1 and 2.2 — visits spec "START from a BOOKED booking creates the visit…",
// "A booking that cannot be started is refused with its reason and nothing is written" and the key rules
// of "START from a booking is idempotent" (P4.VIS.03 · P4-RULE-02 · P3-RULE-09 · D-BKG-16 · D-BKG-18),
// through `Visits.start` — the request members are switched on over HTTP at the end of part A3. The booked
// lines are part A2, so the sale of these scenarios is empty. The clock is 05/Oct/2026 2:05 PM MMT.
const { branches, services, employees, users, customers } = FIXTURE_IDS;
const NOW = '2026-10-05T14:05:00+06:30';

let s: SeededApp;
let prisma: PrismaService;
let visits: Visits;

beforeAll(async () => {
  s = await seededApp(new Date(NOW));
  prisma = s.app.get(PrismaService);
  visits = s.app.get(Visits);
});
afterAll(() => s.close());

interface Body {
  branch_id: string;
  booking_id?: string;
  items?: { service_id: string }[];
  performed_by_employee_id?: string;
  performer_change_reason?: string;
}
const start = (who: FixturePerson, body: Body, key: string = randomUUID()) =>
  as(who, () => visits.start(who.viewer, who.scope, body, key));
const startBooking = (who: FixturePerson, bookingId: string, extra: Partial<Body> = {}) =>
  start(who, { branch_id: branches.B3, booking_id: bookingId, ...extra });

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
const counts = async () => ({
  visits: await prisma.visits.count(),
  sales: await prisma.sales.count(),
});

describe('START from a BOOKED booking (task 2.2 · D-VIS-01 · D-BKG-18)', () => {
  it('Scenario: Ko Aung starts BK-SU — the visit, the sale with the booking customer, the booking STARTED', async () => {
    const id = await booked(prisma);
    const { replayed, visit } = await startBooking(KO_AUNG, id);
    expect(replayed).toBe(false);
    expect(visitSchema.parse(visit)).toStrictEqual(visit);
    expect(visit).toMatchObject({
      status: VisitStatus.STARTED,
      booking_id: id,
      performed_by: { id: employees.E004 },
      started_by: { user_id: users.E004 },
      proxy_reason: null,
      performer_change_reason: null,
      location_type: LocationType.BRANCH,
      is_late_entry: false,
      business_date: '2026-10-05',
      started_at: NOW,
    });
    expect(await statusOf(id)).toBe(BookingStatus.STARTED);
    const sale = await prisma.sales.findUniqueOrThrow({ where: { visit_id: visit.id } });
    expect([sale.status, sale.customer_id]).toStrictEqual([1, customers.MA_SU]);
    expect(
      (await prisma.bookings.findUniqueOrThrow({ where: { id } })).updated_at.toISOString(),
    ).toBe(new Date(NOW).toISOString());
  });

  it('Scenario: A customer who comes 30 minutes early is started — any time on the date', async () => {
    const id = await booked(prisma, { startsAt: new Date('2026-10-05T14:35:00+06:30') });
    const { visit } = await startBooking(KO_AUNG, id);
    expect(visit.status).toBe(VisitStatus.STARTED);
    expect(await statusOf(id)).toBe(BookingStatus.STARTED);
  });

  it('Scenario: A service list sent with a booking is ignored — no line from it, the booking STARTED', async () => {
    const id = await booked(prisma);
    const { visit } = await startBooking(KO_AUNG, id, { items: [{ service_id: services.SHAVE }] });
    expect(visit.sale.items.map((item) => item.description_en)).not.toContain('Shave');
    expect(await statusOf(id)).toBe(BookingStatus.STARTED);
  });

  it('Scenario: The audit row of a booking START names the booking and its new status', async () => {
    const id = await booked(prisma);
    const { visit } = await startBooking(KO_AUNG, id);
    const rows = await prisma.audit_events.findMany({
      where: { entity_type: 'visits', entity_id: visit.id, action: 'visit.start' },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.after_data).toMatchObject({ booking_id: id, booking_status: 2 });
  });
});

describe('A booking that cannot be started (task 2.1 · P4-RULE-02 · D-BKG-16)', () => {
  it('Scenario: Already started on another phone — 409 with context.status 2 and the first visit', async () => {
    const id = await booked(prisma);
    const first = await startBooking(KO_AUNG, id);
    const before = await counts();
    const error = await refusal(() => startBooking(KO_AUNG, id));
    expect([error.code, error.status]).toStrictEqual([ErrorCode.INVALID_TRANSITION, 409]);
    expect(error.options.context).toStrictEqual({ status: 2, visit_id: first.visit.id });
    expect(await counts()).toStrictEqual(before);
    expect(await prisma.visits.count({ where: { booking_id: id } })).toBe(1);
  });

  it('Scenario: A cancelled booking is never reactivated — 409 with status 0; a walk-in START still works', async () => {
    const id = await booked(prisma, { status: BookingStatus.CANCELLED });
    const before = await counts();
    const error = await refusal(() => startBooking(KO_AUNG, id));
    expect([error.code, error.status]).toStrictEqual([ErrorCode.INVALID_TRANSITION, 409]);
    expect(error.options.context).toStrictEqual({ status: 0 });
    expect(await counts()).toStrictEqual(before);
    expect(await statusOf(id)).toBe(BookingStatus.CANCELLED);
    const walkIn = await start(KO_AUNG, { branch_id: branches.B3 });
    expect(walkIn.visit.booking_id).toBeNull();
  });

  it('Scenario: A finished booking — 409 with status 3 and the visit', async () => {
    const id = await booked(prisma);
    const first = await startBooking(KO_AUNG, id);
    await prisma.bookings.update({ where: { id }, data: { status: BookingStatus.COMPLETED } });
    const error = await refusal(() => startBooking(KO_AUNG, id));
    expect([error.code, error.status]).toStrictEqual([ErrorCode.INVALID_TRANSITION, 409]);
    expect(error.options.context).toStrictEqual({ status: 3, visit_id: first.visit.id });
  });

  it('Scenario: A booking of another branch — 422 booking_other_branch, the booking stays BOOKED', async () => {
    const id = await booked(prisma, { employee: 'E006', branch: branches.B1 });
    const before = await counts();
    const error = await refusal(() =>
      startBooking(KO_MIN, id, {
        performed_by_employee_id: employees.E005,
        performer_change_reason: 'Ko Htet is at B1',
      }),
    );
    expect([error.code, error.status]).toStrictEqual([ErrorCode.BOOKING_OTHER_BRANCH, 422]);
    expect(await statusOf(id)).toBe(BookingStatus.BOOKED);
    expect(await counts()).toStrictEqual(before);
  });

  it('Scenario: A booking of another day — 422 booking_not_today, nothing created', async () => {
    const id = await bookingAt(prisma, {
      branch: branches.B3,
      status: BookingStatus.BOOKED,
      startsAt: new Date('2026-10-06T10:00:00+06:30'),
      employee: 'E004',
      items: [{ service: services.HAIRCUT, price: 10_000n as Mmk, minutes: 30 }],
    });
    const before = await counts();
    const error = await refusal(() => startBooking(KO_AUNG, id));
    expect([error.code, error.status]).toStrictEqual([ErrorCode.BOOKING_NOT_TODAY, 422]);
    expect(await statusOf(id)).toBe(BookingStatus.BOOKED);
    expect(await counts()).toStrictEqual(before);
  });

  it('Scenario: The status is judged before the date — a cancelled booking of another day is 409', async () => {
    const id = await bookingAt(prisma, {
      branch: branches.B3,
      status: BookingStatus.CANCELLED,
      startsAt: new Date('2026-10-06T11:00:00+06:30'),
      employee: 'E004',
      items: [{ service: services.HAIRCUT, price: 10_000n as Mmk, minutes: 30 }],
    });
    const error = await refusal(() => startBooking(KO_AUNG, id));
    expect([error.code, error.status]).toStrictEqual([ErrorCode.INVALID_TRANSITION, 409]);
  });

  it('Scenario: The status is judged before the branch', async () => {
    const id = await booked(prisma, {
      employee: 'E006',
      branch: branches.B1,
      status: BookingStatus.CANCELLED,
    });
    const error = await refusal(() =>
      startBooking(KO_MIN, id, {
        performed_by_employee_id: employees.E005,
        performer_change_reason: 'cover',
      }),
    );
    expect(error.code).toBe(ErrorCode.INVALID_TRANSITION);
  });

  it('Scenario: No such booking — 404 before the 400 checks, nothing created', async () => {
    const none = '0199a3f2-0000-7000-8000-000000000000';
    const before = await counts();
    for (const extra of [{}, { performed_by_employee_id: employees.E005 }]) {
      const error = await refusal(() => startBooking(KO_AUNG, none, extra));
      expect([error.code, error.status]).toStrictEqual([ErrorCode.NOT_FOUND, 404]);
    }
    expect(await counts()).toStrictEqual(before);
  });

  it('Scenario: A branch outside the read scope — 403 out_of_scope, the booking stays BOOKED', async () => {
    const id = await booked(prisma);
    const before = await counts();
    const error = await refusal(() => startBooking(KO_HTET, id));
    expect([error.code, error.status]).toStrictEqual([ErrorCode.OUT_OF_SCOPE, 403]);
    expect(await statusOf(id)).toBe(BookingStatus.BOOKED);
    expect(await counts()).toStrictEqual(before);
  });
});

describe('The key rules of a booking START (D-VIS-10 · API-IDEM-02 · D4)', () => {
  it('Scenario: Double tap — the same key replays the visit and the booking stays STARTED', async () => {
    const id = await booked(prisma);
    const key = randomUUID();
    const first = await start(KO_AUNG, { branch_id: branches.B3, booking_id: id }, key);
    const again = await start(KO_AUNG, { branch_id: branches.B3, booking_id: id }, key);
    expect([first.replayed, again.replayed]).toStrictEqual([false, true]);
    expect(again.visit.id).toBe(first.visit.id);
    expect(await prisma.visits.count({ where: { booking_id: id } })).toBe(1);
    expect(await statusOf(id)).toBe(BookingStatus.STARTED);
  });

  it('Scenario: Same key, now as a walk-in — 422 idempotency_mismatch, no walk-in created', async () => {
    const id = await booked(prisma);
    const key = randomUUID();
    await start(KO_AUNG, { branch_id: branches.B3, booking_id: id }, key);
    const before = await counts();
    const error = await refusal(() => start(KO_AUNG, { branch_id: branches.B3 }, key));
    expect([error.code, error.status]).toStrictEqual([ErrorCode.IDEMPOTENCY_MISMATCH, 422]);
    expect(await counts()).toStrictEqual(before);
  });

  it('Scenario: The unique index visits_one_per_booking is the second wall — its violation is recognised', async () => {
    const id = await booked(prisma);
    const { visit } = await startBooking(KO_AUNG, id);
    const row = await prisma.visits.findUniqueOrThrow({ where: { id: visit.id } });
    const second = prisma.visits.create({
      data: { ...row, id: randomUUID(), client_request_id: randomUUID() },
    });
    const caught = await second.then(
      () => null,
      (error: unknown) => error,
    );
    expect(isVisitOnePerBooking(caught)).toBe(true);
  });
});
