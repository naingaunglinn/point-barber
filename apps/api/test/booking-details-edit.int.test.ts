import { BookingStatus, moneyFromWire } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { DomainEvents } from '../src/common/events/domain-events.js';
import { bookingAt } from './builders/bookings.js';
import { storeSetting } from './helpers/settings.js';
import {
  B3,
  E,
  S,
  type BookingWorld,
  bookingBody,
  bookingWorld,
  who,
} from './helpers/booking-create.js';

// add-staff-booking tasks 4.3 · 4.4 (tests first) — `PATCH /v1/bookings/{id}` (P3.BKG.06 · P3-RULE-09 · API-IDEM-04 ·
// owner #10): only the name for this booking and the home address text change, under the row lock, with the last-read
// `updated_at`; a changing edit writes one `booking.update` audit row and collects one `booking.updated` event, an
// unchanged one nothing. Clock: Monday 05/Oct/2026 10:00 AM MMT.
const { users } = FIXTURE_IDS;

let w: BookingWorld;
const events: { name: string; payload: Record<string, unknown>; rooms?: readonly string[] }[] = [];
beforeAll(async () => {
  w = await bookingWorld();
  w.s.app.get(DomainEvents).on('booking.updated', (event) => {
    events.push({ name: event.name, payload: { ...event.payload }, rooms: event.rooms });
  });
}, 120_000);
afterEach(async () => {
  events.length = 0;
  await w.reset();
});
afterAll(() => w.close());

/** Ko Aung's BOOKED Haircut for Ma Su at 3:00 PM on 06/Oct, made by Ma Hnin. */
async function bookedBooking(change: Record<string, unknown> = {}) {
  const res = await w.book(who.hnin, bookingBody(change));
  expect(res.status).toBe(201);
  return res.body as { id: string; updated_at: string; total_amount: number };
}

const edit = (
  person: (typeof who)[keyof typeof who],
  booking: { id: string; updated_at: string },
  change: object,
) =>
  w.patch(person, `/bookings/${booking.id}`, {
    ...change,
    expected_updated_at: booking.updated_at,
  });

const settle = () => new Promise((resolve) => setTimeout(resolve, 200));

describe('who edits', () => {
  it('Scenario: the booked barber edits — Ko Aung renames; the customer stays "Ma Su"', async () => {
    const booking = await bookedBooking();
    const res = await edit(who.aung, booking, { customer_name: 'Ma Su’s son' });
    expect(res.status).toBe(200);
    expect(res.body.customer_name).toBe('Ma Su’s son');
    expect(res.body.customer.name).toBe('Ma Su');
  });

  it('Scenario: a colleague with the view code only — Ko Min gets 403 with context.required booking.update', async () => {
    const booking = await bookedBooking();
    const res = await edit(who.min, booking, { customer_name: 'Ma Su’s son' });
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ code: 'forbidden', context: { required: 'booking.update' } });
  });

  it('Scenario: another branch — Ko Zaw, a manager of B1, is refused 403 with context.required booking.update (a changing request outside the branches — API-PERM-03)', async () => {
    const booking = await bookedBooking();
    const res = await edit(who.zaw, booking, { customer_name: 'x' });
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ code: 'forbidden', context: { required: 'booking.update' } });
  });

  it('a barber of another branch with the view code only (Ko Htet) is refused 403 with context.required booking.update', async () => {
    const booking = await bookedBooking();
    const res = await edit(who.htet, booking, { customer_name: 'x' });
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ context: { required: 'booking.update' } });
  });
});

describe('the row lock, the state and the last-read time', () => {
  it('Scenario: a cancelled booking — 409 invalid_transition and the row unchanged', async () => {
    const id = await bookingAt(w.prisma, {
      branch: B3,
      status: BookingStatus.CANCELLED,
      startsAt: new Date('2026-10-06T10:00:00+06:30'),
      items: [{ service: S.HAIRCUT, price: moneyFromWire(10000), minutes: 30 }],
    });
    const read = await w.get(who.hnin, `/bookings/${id}`);
    const res = await w.patch(who.hnin, `/bookings/${id}`, {
      customer_name: 'x',
      expected_updated_at: read.body.updated_at,
    });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: 'invalid_transition', context: { status: 0 } });
    const after = await w.prisma.bookings.findUniqueOrThrow({ where: { id } });
    expect(after.customer_name).toBe('Ma Su');
  });

  it('Scenario: edited by someone else meanwhile — a stale expected_updated_at is 409 conflict', async () => {
    const booking = await bookedBooking();
    w.s.clock?.set(new Date('2026-10-05T10:02:00+06:30'));
    const first = await edit(who.aung, booking, { customer_name: 'Ma Su’s son' });
    expect(first.status).toBe(200);
    const stale = await edit(who.hnin, booking, { customer_name: 'Ma Su’s daughter' });
    expect(stale.status).toBe(409);
    expect(stale.body).toMatchObject({ code: 'conflict' });
    const stored = await w.prisma.bookings.findUniqueOrThrow({ where: { id: booking.id } });
    expect(stored.customer_name).toBe('Ma Su’s son');
  });
});

describe('only the name and the home address text are editable', () => {
  const home = (change: Record<string, unknown> = {}) =>
    bookingBody({
      location_type: 2,
      home_address: 'No. 5, Test Road, Yangon',
      starts_at: '2026-10-06T14:00:00+06:30',
      ...change,
    });

  it('Scenario: the home address corrected — both values, the fee 6,000 and the total 14,000 unchanged', async () => {
    await w.changes.homeAllowed(E.E004, S.HAIRCUT);
    await storeSetting(w.s, 'home_service.transport_fee_amount', 6000, { branchId: B3 });
    try {
      const created = await w.book(who.hnin, home());
      expect(created.status).toBe(201);
      const res = await edit(who.hnin, created.body, {
        home_address: 'No. 7, Test Road, Yangon',
        home_address_note: 'Blue gate',
      });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        home_address: 'No. 7, Test Road, Yangon',
        home_address_note: 'Blue gate',
        transport_fee_amount: 6000,
        total_amount: 14000,
      });
    } finally {
      await storeSetting(w.s, 'home_service.transport_fee_amount', 0, { branchId: B3 });
    }
  });

  it('Scenario: an address on a shop booking — 422 not_home_booking', async () => {
    const booking = await bookedBooking();
    const res = await edit(who.hnin, booking, { home_address_note: 'Blue gate' });
    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({ code: 'not_home_booking' });
  });

  it('a blank home address on a HOME booking is 400 validation', async () => {
    await w.changes.homeAllowed(E.E004, S.HAIRCUT);
    const created = await w.book(who.hnin, home());
    const res = await edit(who.hnin, created.body, { home_address: '   ' });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: 'validation' });
  });

  it('Scenario: the phone cannot be changed here — 200 and the booking is still Ma Su’s', async () => {
    const booking = await bookedBooking();
    const res = await edit(who.hnin, booking, {
      phone: '09 4500 1122',
      customer_name: 'Ma Su',
    });
    expect(res.status).toBe(200);
    expect(res.body.customer.phone).toBe('09 7712 3456');
  });
});

describe('a changed booking detail is announced and audited, an unchanged one is not', () => {
  it('Scenario: a real change — one booking.update row with before and after, and one booking.updated event', async () => {
    const booking = await bookedBooking();
    w.s.clock?.set(new Date('2026-10-05T10:01:00+06:30'));
    const res = await edit(who.aung, booking, { customer_name: 'Ma Su’s son' });
    expect(res.status).toBe(200);
    expect(res.body.updated_at).not.toBe(booking.updated_at);
    const rows = await w.prisma.audit_events.findMany({
      where: { action: 'booking.update', entity_id: booking.id },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.branch_id).toBe(B3);
    expect(rows[0]?.before_data).toStrictEqual({ customer_name: 'Ma Su' });
    expect(rows[0]?.after_data).toStrictEqual({ customer_name: 'Ma Su’s son' });
    await settle();
    expect(events).toHaveLength(1);
    expect(events[0]?.payload).toMatchObject({
      booking_id: booking.id,
      branch_id: B3,
      booked_employee_id: E.E004,
      status: 1,
      channel: 2,
      location_type: 1,
      actor_user_id: users.E004,
    });
    expect(events[0]?.rooms).toStrictEqual([`branch:${B3}`, `user:${users.E004}`]);
  });

  it('Scenario: saved without a change — 200, updated_at unchanged, no audit row and no event', async () => {
    const booking = await bookedBooking();
    w.s.clock?.set(new Date('2026-10-05T10:01:00+06:30'));
    const changed = await edit(who.aung, booking, { customer_name: 'Ma Su’s son' });
    events.length = 0;
    const auditBefore = await w.prisma.audit_events.count();
    const again = await edit(who.aung, changed.body, { customer_name: 'Ma Su’s son' });
    expect(again.status).toBe(200);
    expect(again.body.updated_at).toBe(changed.body.updated_at);
    expect(await w.prisma.audit_events.count()).toBe(auditBefore);
    await settle();
    expect(events).toHaveLength(0);
  });
});
