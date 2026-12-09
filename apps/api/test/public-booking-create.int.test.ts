import { BookingChannel, BookingStatus, CustomerStatus } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { DomainEvents } from '../src/common/events/domain-events.js';
import { TransactionRunner } from '../src/common/database/transaction-runner.js';
import { CaptchaVerifier } from '../src/modules/booking/public/captcha-verifier.js';
import { NotificationTypesSync } from '../src/modules/platform/notifications/notification-types-sync.js';
import { RateLimiter } from '../src/modules/platform/index.js';
import { NOW, closureRow } from './builders/availability.js';
import { cancelBooking } from './builders/bookings.js';
import { addCustomer } from './builders/customers.js';
import {
  B3,
  E,
  MA_SU_PHONE,
  S,
  T1,
  T2,
  type BookingWorld,
  bookingBody,
  bookingWorld,
  freshToken,
  who,
} from './helpers/booking-create.js';
import { FakeCaptcha } from './helpers/captcha.js';

// add-public-booking-modal tasks 6.5 · 6.7 (tests first — money and date-boundary rules, CG-TEST-03): the website create
// through `POST /v1/public/bookings` with the fake bot check. Part A5's checks come before it; here the pipeline of
// #36 with the website's rules: the total must be stated (409 `price_changed`), the slot, the window, the closure, one
// active booking per phone checked last, the stored ONLINE booking with no creator, its answer, and what is announced
// after commit (P3-RULE-04 · P3-RULE-12 · D-BKG-09 · D-BKG-12 · API-AUD-01 · RT-11 = B). Monday 05/Oct/2026, 10:00 AM MMT.
const { users, employees } = FIXTURE_IDS;
const HLA = '09 4600 3344';
const fake = new FakeCaptcha();
let w: BookingWorld;
const events: { name: string; payload: Record<string, unknown>; rooms?: readonly string[] }[] = [];

beforeAll(async () => {
  w = await bookingWorld(undefined, { overrides: [{ provide: CaptchaVerifier, useValue: fake }] });
  w.s.app.get(DomainEvents).on('booking.created', (event) => {
    events.push({ name: event.name, payload: { ...event.payload }, rooms: event.rooms });
  });
  await w.s.app.get(TransactionRunner).run((tx) => w.s.app.get(NotificationTypesSync).run(tx));
}, 120_000);
afterEach(async () => {
  events.length = 0;
  fake.calls.length = 0;
  w.s.app.get(RateLimiter).reset();
  // hard-delete: CG-TEST-09 — each scenario starts without notification rows
  await w.prisma.notifications.deleteMany();
  await w.reset();
});
afterAll(() => w.close());

/** Ma Hla's create — Ko Min, Haircut, B3, 3:00 PM, 8,000; each member can be changed. */
const body = (change: Record<string, unknown> = {}): Record<string, unknown> => ({
  captcha_token: 'cf-ok',
  manage_token: T2,
  branch: 'B3',
  location_type: 1,
  employee_id: employees.E005,
  starts_at: '2026-10-05T15:00:00+06:30',
  items: [{ service_id: S.HAIRCUT }],
  name: 'Ma Hla',
  phone: HLA,
  expected_total_amount: 8_000,
  ...change,
});
const post = (change: Record<string, unknown> = {}) =>
  w.s.http.post('/api/v1/public/bookings').send(body(change));
const withoutMember = (member: string) => {
  const raw = body();
  delete raw[member];
  return w.s.http.post('/api/v1/public/bookings').send(raw);
};
const nextFreeOf = (res: { body: { errors?: { params?: { next_free?: string[] } }[] } }) =>
  res.body.errors?.[0]?.params?.next_free;
const refused = (res: { status: number; body: { code?: string } }) => [res.status, res.body.code];

describe('add-public-booking-modal · booking · A website booking passes the same checks as a staff booking and must state its total', () => {
  it('Scenario: Ma Hla books Ko Min — 201, 8,000, 3:00 – 3:30 PM', async () => {
    const res = await post();
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      total_amount: 8_000,
      starts_at: '2026-10-05T15:00:00+06:30',
      ends_at: '2026-10-05T15:30:00+06:30',
    });
  });

  it('Scenario: The total is missing — 400 validation naming expected_total_amount, nothing written', async () => {
    const before = await w.written();
    const res = await withoutMember('expected_total_amount');
    expect(refused(res)).toStrictEqual([400, 'validation']);
    expect(res.body.errors[0].field).toBe('expected_total_amount');
    expect(await w.written()).toStrictEqual(before);
  });

  it('Scenario: The price changed meanwhile — Ko Aung is 10,000, not 8,000: 409 price_changed with the quote, nothing written', async () => {
    const before = await w.written();
    const res = await post({ employee_id: employees.E004, starts_at: '2026-10-05T14:00:00+06:30' });
    expect(refused(res)).toStrictEqual([409, 'price_changed']);
    expect(res.body.context.quote.total_amount).toBe(10_000);
    expect(await w.written()).toStrictEqual(before);
  });

  it('Scenario: The time was just taken — BK-SU holds Ko Aung 2:00 PM, 2:15 PM is 409 slot_taken with 1:30, 2:30 and 2:45 PM', async () => {
    const su = await w.book(
      who.hnin,
      bookingBody({ manage_token: T1, starts_at: '2026-10-05T14:00:00+06:30' }),
    );
    expect(su.status).toBe(201);
    const res = await post({
      employee_id: employees.E004,
      starts_at: '2026-10-05T14:15:00+06:30',
      expected_total_amount: 10_000,
    });
    expect(refused(res)).toStrictEqual([409, 'slot_taken']);
    expect(nextFreeOf(res)).toStrictEqual([
      '2026-10-05T13:30:00+06:30',
      '2026-10-05T14:30:00+06:30',
      '2026-10-05T14:45:00+06:30',
    ]);
  });

  it('Scenario: A closed day and the window — 13/Oct is 422 date_closed, 20/Oct is 422 outside_window', async () => {
    await closureRow(w.prisma, { branch: B3, start: '2026-10-12', end: '2026-10-13' });
    expect(refused(await post({ starts_at: '2026-10-13T15:00:00+06:30' }))).toStrictEqual([
      422,
      'date_closed',
    ]);
    expect(
      refused(await post({ manage_token: freshToken(), starts_at: '2026-10-20T15:00:00+06:30' })),
    ).toStrictEqual([422, 'outside_window']);
  });

  it('Scenario: The name at its limits — 255 characters is processed, 256 and blank are 400 validation naming name', async () => {
    expect((await post({ name: 'x'.repeat(255) })).status).toBe(201);
    for (const name of ['x'.repeat(256), '   ']) {
      const res = await post({ manage_token: freshToken(), name, phone: '09 4600 7788' });
      expect(refused(res)).toStrictEqual([400, 'validation']);
      expect(res.body.errors[0].field).toBe('name');
    }
  });

  it('Scenario: A home address at the limit — 1,000 characters is processed, 1,001 is 400 validation', async () => {
    await w.changes.homeAllowed(E.E004, S.HAIRCUT);
    const quote = await w.s.http.post('/api/v1/public/booking/quote').send({
      branch: 'B3',
      location_type: 2,
      date: '2026-10-06',
      employee_id: employees.E004,
      items: [{ service_id: S.HAIRCUT }],
    });
    const home = {
      location_type: 2,
      employee_id: employees.E004,
      starts_at: '2026-10-06T14:00:00+06:30',
      expected_total_amount: quote.body.total_amount,
    };
    expect((await post({ ...home, home_address: 'x'.repeat(1_000) })).status).toBe(201);
    w.s.app.get(RateLimiter).reset();
    const long = await post({
      ...home,
      manage_token: freshToken(),
      phone: '09 4600 7788',
      home_address: 'x'.repeat(1_001),
    });
    expect(refused(long)).toStrictEqual([400, 'validation']);
    expect(long.body.errors[0].field).toBe('home_address');
  });
});

describe('add-public-booking-modal · booking · One active booking per phone on the website, checked last and told without details', () => {
  const su = () =>
    w.book(who.hnin, bookingBody({ manage_token: T1, starts_at: '2026-10-05T14:00:00+06:30' }));
  const suBody = { phone: MA_SU_PHONE, name: 'Ma Su', starts_at: '2026-10-05T16:00:00+06:30' };

  it('Scenario: Ma Su already has a booking — 422 active_booking_exists with no context and no errors, one booking left', async () => {
    expect((await su()).status).toBe(201);
    const before = await w.written();
    const res = await post(suBody);
    expect(refused(res)).toStrictEqual([422, 'active_booking_exists']);
    expect(res.body.context).toBeUndefined();
    expect(res.body.errors).toBeUndefined();
    expect(await w.written()).toStrictEqual(before);
    expect(
      await w.prisma.bookings.count({ where: { customer_id: FIXTURE_IDS.customers.MA_SU } }),
    ).toBe(1);
  });

  it('Scenario: A wrong price learns nothing — 409 price_changed, not active_booking_exists', async () => {
    await su();
    const res = await post({ ...suBody, expected_total_amount: 7_000 });
    expect(refused(res)).toStrictEqual([409, 'price_changed']);
  });

  it('Scenario: A cancelled booking does not count — Ma Su’s website booking is created', async () => {
    const first = await su();
    await cancelBooking(w.prisma, first.body.id, NOW);
    expect((await post(suBody)).status).toBe(201);
  });

  it('Scenario: Two connections for one new phone — one 201 and one 422', async () => {
    const other = { manage_token: freshToken(), starts_at: '2026-10-05T17:00:00+06:30' };
    const both = await Promise.all([post(), post(other)]);
    expect(both.map((res) => res.status).sort()).toStrictEqual([201, 422]);
    expect(both.find((res) => res.status === 422)?.body.code).toBe('active_booking_exists');
  });
});

describe('add-public-booking-modal · booking · A website booking is stored as ONLINE with no creator and its customer found as system', () => {
  it('Scenario: A first-time customer — Ma Hla exists, one customer.create row with a null actor, channel 1, status 1, no creator', async () => {
    const res = await post();
    expect(res.status).toBe(201);
    const customer = await w.prisma.customers.findFirstOrThrow({
      where: { phone_normalized: '+95946003344' },
    });
    expect(customer.name).toBe('Ma Hla');
    const created = await w.prisma.audit_events.findMany({
      where: { action: 'customer.create', entity_id: customer.id },
    });
    expect(created.map((row) => row.actor_user_id)).toStrictEqual([null]);
    const booking = await w.prisma.bookings.findFirstOrThrow({
      where: { customer_id: customer.id },
    });
    expect([booking.channel, booking.status, booking.created_by_user_id]).toStrictEqual([
      BookingChannel.ONLINE,
      BookingStatus.BOOKED,
      null,
    ]);
    expect(booking.customer_name).toBe('Ma Hla');
  });

  it('Scenario: A known customer under another name — the booking keeps "Phyo’s son", the customer stays Ko Phyo', async () => {
    const phyo = await addCustomer(w.prisma, 'KO_PHYO');
    const res = await post({ name: 'Phyo’s son', phone: '09 4500 1122' });
    expect(res.status).toBe(201);
    const booking = await w.prisma.bookings.findFirstOrThrow({ where: { customer_id: phyo } });
    expect(booking.customer_name).toBe('Phyo’s son');
    expect((await w.prisma.customers.findUniqueOrThrow({ where: { id: phyo } })).name).toBe(
      'Ko Phyo',
    );
  });
});

const SHAPE = [
  'branch',
  'business_date',
  'can_change',
  'cancel_reasons',
  'cancelled',
  'change_deadline_at',
  'duration_minutes',
  'employee',
  'ends_at',
  'home_address',
  'home_address_note',
  'items',
  'location_type',
  'manage_url',
  'phone_masked',
  'starts_at',
  'status',
  'subtotal_amount',
  'total_amount',
  'transport_fee_amount',
  'updated_at',
];

describe('add-public-booking-modal · booking · The website create answer shows the booking and its link and nothing about the customer record', () => {
  it('Scenario: The answer to Ma Hla — manage_url, status 1, 09•••••344, can_change, deadline 1:00 PM, no customer members, no-store', async () => {
    const res = await post();
    expect(res.status).toBe(201);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toMatchObject({
      manage_url: `https://point.test/booking/${T2}`,
      status: 1,
      phone_masked: '09•••••344',
      can_change: true,
      change_deadline_at: '2026-10-05T13:00:00+06:30',
    });
    for (const member of ['warnings', 'customer_name', 'name', 'phone', 'customer', 'created_by']) {
      expect(res.body).not.toHaveProperty(member);
    }
    expect(JSON.stringify(res.body)).not.toMatch(/Ma Hla|4600 3344|\+95946003344/);
    expect(Object.keys(res.body).sort()).toStrictEqual(SHAPE);
  });

  it('Scenario: A returning customer gets the same shape — Ko Phyo, archived before, is restored', async () => {
    await addCustomer(w.prisma, 'KO_PHYO', {
      status: CustomerStatus.INACTIVE,
      archivedAt: new Date('2026-09-01T00:00:00Z'),
    });
    const res = await post({ name: 'Ko Phyo', phone: '09 4500 1122' });
    expect(res.status).toBe(201);
    expect(Object.keys(res.body).sort()).toStrictEqual(SHAPE);
  });

  it('Scenario: A number from abroad — phone_masked is empty', async () => {
    const res = await post({ phone: '+66812345678' });
    expect(res.status).toBe(201);
    expect(res.body.phone_masked).toBe('');
  });

  it('Scenario: The reply was lost — the same body answers 200 Idempotent-Replayed with the same link, no verify call', async () => {
    const first = await post();
    fake.calls.length = 0;
    const again = await post({ captcha_token: 'cf-used' });
    expect(again.status).toBe(200);
    expect(again.headers['idempotent-replayed']).toBe('true');
    expect(again.body.manage_url).toBe(first.body.manage_url);
    expect(again.body.updated_at).toBe(first.body.updated_at);
    expect(fake.calls).toStrictEqual([]);
    expect(await w.prisma.bookings.count()).toBe(1);
  });
});

describe('add-public-booking-modal · booking · A website booking is announced, notified and audited after commit', () => {
  const settled = () => new Promise((resolve) => setTimeout(resolve, 600));

  it('Scenario: Ko Min hears about Ma Hla — one booking.created with channel 1, one booking.new with the link, one booking.create row with a null actor', async () => {
    const res = await post();
    expect(res.status).toBe(201);
    await settled();
    const booking = await w.prisma.bookings.findFirstOrThrow();
    expect(events).toHaveLength(1);
    expect(events[0]?.payload).toMatchObject({
      booking_id: booking.id,
      channel: BookingChannel.ONLINE,
      actor_user_id: null,
    });
    expect(JSON.stringify(events[0])).not.toMatch(/Ma Hla/);
    const note = await w.prisma.notifications.findMany({
      where: { user_id: users.E005, notification_types: { code: 'booking.new' } },
    });
    expect(note.map((row) => row.link_path)).toStrictEqual([`/bookings/${booking.id}`]);
    const audit = await w.prisma.audit_events.findMany({
      where: { action: 'booking.create', entity_id: booking.id },
    });
    expect(audit.map((row) => [row.branch_id, row.actor_user_id])).toStrictEqual([[B3, null]]);
    expect(JSON.stringify(audit)).not.toContain(T2);
  });

  it('Scenario: A replay and a refusal write nothing — Ko Min still has one booking.new', async () => {
    expect((await post()).status).toBe(201);
    await settled();
    const written = async () => ({
      events: events.length,
      audit: await w.prisma.audit_events.count(),
      notes: await w.prisma.notifications.count(),
    });
    const before = await written();
    expect((await post()).status).toBe(200);
    const again = await post({
      manage_token: freshToken(),
      starts_at: '2026-10-05T16:00:00+06:30',
    });
    expect(refused(again)).toStrictEqual([422, 'active_booking_exists']);
    await settled();
    expect(await written()).toStrictEqual(before);
    const mine = await w.prisma.notifications.count({
      where: { user_id: users.E005, notification_types: { code: 'booking.new' } },
    });
    expect(mine).toBe(1);
  });
});
