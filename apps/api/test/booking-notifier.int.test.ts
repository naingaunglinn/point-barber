import { BookingStatus, moneyFromWire } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { TransactionRunner } from '../src/common/database/transaction-runner.js';
import { DomainEvents } from '../src/common/events/domain-events.js';
import { Notifications } from '../src/modules/platform/index.js';
import { NotificationTypesSync } from '../src/modules/platform/notifications/notification-types-sync.js';
import { bookingAt } from './builders/bookings.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-staff-booking task 6.3 (tests first) — `BookingNotifier` (design D7 · P3-RULE-04 #9 · P3-RULE-12 · D-BKG-23 ·
// AD-TODAY-04 · P8-RULE-02 · ADR-008): after a staff create commits, the booked barber's user gets one `booking.new`
// unless they made the booking themself; it is created after commit, best effort. The events here are collected the way
// the create does it (`booking.created`, payload and rooms of design D7) over a stored booking; the scenarios that go
// through `POST /v1/bookings` itself (the replay, a 409) are added once the create is on `main`.
// Monday 05/Oct/2026, 10:00 AM MMT; BK-SU = Ma Su · Ko Aung · B3 · 2:00 – 2:30 PM · Haircut 10,000.
const { users, employees, branches, services } = FIXTURE_IDS;
const NOW = new Date('2026-10-05T10:00:00+06:30');

let t: SeededApp;
let bkSu: string;

beforeAll(async () => {
  t = await startSeededApp({ now: NOW });
  await t.app.get(TransactionRunner).run((tx) => t.app.get(NotificationTypesSync).run(tx));
}, 120_000);
afterAll(() => t.close());
afterEach(async () => {
  vi.restoreAllMocks();
  // hard-delete: CG-TEST-09 — each scenario starts with no notification rows and no booking
  await t.prisma.notifications.deleteMany();
  // hard-delete: CG-TEST-09 — the bookings the scenario inserted
  await t.prisma.booking_items.deleteMany();
  // hard-delete: CG-TEST-09 — the bookings the scenario inserted
  await t.prisma.bookings.deleteMany();
});

async function storedBkSu(): Promise<string> {
  bkSu = await bookingAt(t.prisma, {
    branch: branches.B3,
    status: BookingStatus.BOOKED,
    startsAt: new Date('2026-10-05T14:00:00+06:30'),
    items: [{ service: services.HAIRCUT, price: moneyFromWire(10000), minutes: 30 }],
  });
  return bkSu;
}

/** `booking.created` as the create collects it, committed in a transaction of its own. */
async function created(id: string, actorUserId: string, barber: string = employees.E004) {
  await t.app.get(TransactionRunner).run(async () => {
    t.app.get(DomainEvents).collect({
      name: 'booking.created',
      payload: {
        booking_id: id,
        branch_id: branches.B3,
        booked_employee_id: barber,
        starts_at: '2026-10-05T14:00:00+06:30',
        ends_at: '2026-10-05T14:30:00+06:30',
        status: 1,
        channel: 2,
        location_type: 1,
        actor_user_id: actorUserId,
      },
      rooms: [`branch:${branches.B3}`],
    });
    return Promise.resolve();
  });
}

/** The handler runs as a background task after the commit: wait for the rows, or for quiet. */
async function settled(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 600));
}

const countFor = (userId: string) =>
  t.prisma.notifications.count({
    where: { user_id: userId, notification_types: { code: 'booking.new' } },
  });

describe('the booked barber is notified of a booking someone else made', () => {
  it('Scenario: Ma Hnin books Ko Aung — Ko Aung has one booking.new with the link and the payload, Ma Hnin none', async () => {
    const id = await storedBkSu();
    await created(id, users.E002);
    await settled();
    expect(await countFor(users.E004)).toBe(1);
    expect(await countFor(users.E002)).toBe(0);
    const row = await t.prisma.notifications.findFirstOrThrow({
      where: { user_id: users.E004 },
      include: { notification_types: true },
    });
    expect(row.notification_types.code).toBe('booking.new');
    expect(row.link_path).toBe(`/bookings/${id}`);
    expect(row.payload).toStrictEqual({
      customer_name: 'Ma Su',
      starts_at: '2026-10-05T14:00:00+06:30',
    });
    expect(row.entity_type).toBe('bookings');
    expect(row.entity_id).toBe(id);
    expect(row.branch_id).toBe(branches.B3);
  });

  it('Scenario: Ko Aung books himself — no booking.new', async () => {
    const id = await storedBkSu();
    await created(id, users.E004);
    await settled();
    expect(await countFor(users.E004)).toBe(0);
  });

  it('the same event delivered twice still gives one row (the booking is the occurrence)', async () => {
    const id = await storedBkSu();
    await created(id, users.E002);
    await created(id, users.E002);
    await settled();
    expect(await countFor(users.E004)).toBe(1);
  });

  it('the recipient is the booked barber of the event and nobody else — Ko Min', async () => {
    const id = await storedBkSu();
    await created(id, users.E002, employees.E005);
    await settled();
    expect(await countFor(users.E004)).toBe(0);
    expect(await countFor(users.E005)).toBe(1);
  });
});

describe('best effort — a failure leaves the booking committed', () => {
  it('Scenario: Notifications.emit throwing — the booking stays and nothing escapes the handler', async () => {
    const id = await storedBkSu();
    const emit = vi
      .spyOn(t.app.get(Notifications), 'emit')
      .mockRejectedValue(new Error('inbox down'));
    await created(id, users.E002);
    await settled();
    expect(emit).toHaveBeenCalledTimes(1);
    expect(await t.prisma.bookings.count({ where: { id } })).toBe(1);
    expect(await countFor(users.E004)).toBe(0);
  });
});
