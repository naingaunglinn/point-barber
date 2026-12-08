import { BookingStatus } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { DomainEvents } from '../src/common/events/domain-events.js';
import {
  B3,
  E,
  T1,
  type BookingWorld,
  S,
  bookingBody,
  bookingWorld,
  who,
} from './helpers/booking-create.js';

// add-staff-booking tasks 3.12 – 3.14 (tests first) — the stored booking (D-BKG-18 · P3-RULE-04 #8 · P3-RULE-05 ·
// D-BKG-09), the answer with the manage link once (D-BKG-11), the upcoming-booking warning (AD-BKG-06), and the event
// and audit row of step 12 (P3-RULE-12 · API-RT-02 · API-AUD-01 · D-BKG-11). Clock: Monday 05/Oct/2026 10:00 AM MMT.
const { users } = FIXTURE_IDS;

let w: BookingWorld;
const events: { name: string; payload: Record<string, unknown>; rooms?: readonly string[] }[] = [];
beforeAll(async () => {
  w = await bookingWorld();
  w.s.app.get(DomainEvents).on('booking.created', (event) => {
    events.push({ name: event.name, payload: { ...event.payload }, rooms: event.rooms });
  });
}, 120_000);
afterEach(async () => {
  events.length = 0;
  await w.reset();
});
afterAll(() => w.close());

const bkSu = (change: Record<string, unknown> = {}) =>
  bookingBody({ manage_token: T1, starts_at: '2026-10-05T14:00:00+06:30', ...change });

describe('a staff booking is stored as BOOKED, channel STAFF, with its creator', () => {
  it('Scenario: BK-SU — status 1, channel 2, created by Ma Hnin, no cancel fields; 10,000 and 30 minutes', async () => {
    // The display name is in the caller's language (AD-L10N-03): Ma Hnin reads English here.
    await w.prisma.users.update({ where: { id: users.E002 }, data: { ui_language: 2 } });
    const res = await w.book(who.hnin, bkSu());
    await w.prisma.users.update({ where: { id: users.E002 }, data: { ui_language: null } });
    expect(res.status).toBe(201);
    const row = await w.prisma.bookings.findUniqueOrThrow({ where: { id: res.body.id } });
    expect(row).toMatchObject({
      status: BookingStatus.BOOKED,
      channel: 2,
      created_by_user_id: users.E002,
      cancelled_at: null,
      cancel_reason_id: null,
      cancelled_by_actor: null,
      cancelled_by_user_id: null,
    });
    expect(res.body).toMatchObject({
      subtotal_amount: 10000,
      total_amount: 10000,
      duration_minutes: 30,
      status: 1,
      channel: 2,
      branch_id: B3,
      business_date: '2026-10-05',
      visit_id: null,
      noshow: null,
      cancel: null,
    });
    expect(res.body.created_by.display_name).toBe('Ma Hnin');
  });

  it('Scenario: the answer carries the manage link once, built from the token received', async () => {
    const res = await w.book(who.hnin, bkSu());
    expect(res.body.manage_url).toBe(`https://point.test/booking/${T1}`);
  });
});

describe('the booking’s times and the barber’s block are computed from its items', () => {
  it('Scenario: a buffer after the haircut — Haircut 5 + Shave at 2:00 PM ends 2:45 PM, block ends 2:50 PM', async () => {
    await w.changes.serviceBuffer(S.HAIRCUT, 5);
    const res = await w.book(
      who.hnin,
      bookingBody({
        items: [{ service_id: S.HAIRCUT }, { service_id: S.SHAVE }],
        starts_at: '2026-10-06T14:00:00+06:30',
      }),
    );
    expect(res.status).toBe(201);
    expect([res.body.ends_at, res.body.block_starts_at, res.body.block_ends_at]).toStrictEqual([
      '2026-10-06T14:45:00+06:30',
      '2026-10-06T14:00:00+06:30',
      '2026-10-06T14:50:00+06:30',
    ]);
    expect(
      res.body.items.map((item: { buffer_minutes: number }) => item.buffer_minutes),
    ).toStrictEqual([5, 0]);
  });

  it('Scenario: three services back to back — ends 10:55 AM, block 10:00 – 10:55 AM', async () => {
    const res = await w.book(
      who.hnin,
      bookingBody({
        items: [{ service_id: S.HAIRCUT }, { service_id: S.SHAVE }, { service_id: S.HAIR_WASH }],
        starts_at: '2026-10-06T10:00:00+06:30',
      }),
    );
    expect([res.body.ends_at, res.body.block_starts_at, res.body.block_ends_at]).toStrictEqual([
      '2026-10-06T10:55:00+06:30',
      '2026-10-06T10:00:00+06:30',
      '2026-10-06T10:55:00+06:30',
    ]);
  });

  it('Scenario: late evening keeps its date — Hair wash at 8:45 PM on 06/Oct has business_date 2026-10-06', async () => {
    const res = await w.book(
      who.hnin,
      bookingBody({
        booked_employee_id: E.E005,
        items: [{ service_id: S.HAIR_WASH }],
        starts_at: '2026-10-06T20:45:00+06:30',
      }),
    );
    expect(res.status).toBe(201);
    expect(res.body.business_date).toBe('2026-10-06');
  });
});

describe('staff bookings are never limited to one per customer', () => {
  it('Scenario: a second booking for Ma Su — customer_has_upcoming_booking with the earlier start', async () => {
    await w.book(who.hnin, bkSu());
    const res = await w.book(
      who.hnin,
      bookingBody({ booked_employee_id: E.E005, starts_at: '2026-10-08T10:00:00+06:30' }),
    );
    expect(res.status).toBe(201);
    expect(res.body.warnings).toStrictEqual([
      { code: 'customer_has_upcoming_booking', params: { starts_at: '2026-10-05T14:00:00+06:30' } },
    ]);
  });

  it('Scenario: the other booking is out of the caller’s read scope — Ko Zaw (B1) books Ma Su with Ko Htet → warnings []', async () => {
    await w.book(who.hnin, bkSu());
    const res = await w.book(
      who.zaw,
      bookingBody({
        branch_id: FIXTURE_IDS.branches.B1,
        booked_employee_id: E.E006,
        starts_at: '2026-10-06T11:00:00+06:30',
      }),
    );
    expect(res.status).toBe(201);
    expect(res.body.warnings).toStrictEqual([]);
  });
});

describe('who may create (the 201 cases of task 3.1)', () => {
  it('Scenario: a manager books for a barber of her branch — Ma Hnin, BK-SU → 201', async () => {
    expect((await w.book(who.hnin, bkSu())).status).toBe(201);
  });

  it('Scenario: a barber books himself without a code — Ko Aung books Ko Phyo for himself → 201', async () => {
    const res = await w.book(
      who.aung,
      bookingBody({ phone: '09 4500 1122', customer_name: 'Ko Phyo' }),
    );
    expect(res.status).toBe(201);
  });

  it('Scenario: the admin at any branch — U Kyaw Zin books Ko Htet at B1 for Haircut → 201 at 6,000', async () => {
    const res = await w.book(
      who.kyawZin,
      bookingBody({
        branch_id: FIXTURE_IDS.branches.B1,
        booked_employee_id: E.E006,
        starts_at: '2026-10-06T11:00:00+06:30',
      }),
    );
    expect(res.status).toBe(201);
    expect(res.body.items[0].unit_price_amount).toBe(6000);
  });

  it('a barber books himself at his own branch — Ko Htet at B1 → 201', async () => {
    const res = await w.book(
      who.htet,
      bookingBody({
        branch_id: FIXTURE_IDS.branches.B1,
        booked_employee_id: E.E006,
        starts_at: '2026-10-06T11:00:00+06:30',
      }),
    );
    expect(res.status).toBe(201);
  });

  it('a refused request writes nothing (403 of a colleague, 403 of another branch)', async () => {
    const before = await w.written();
    await w.book(who.aung, bookingBody({ booked_employee_id: E.E005 }));
    await w.book(who.zaw, bookingBody());
    expect(await w.written()).toStrictEqual(before);
  });
});

describe('a created booking is announced after commit and audited', () => {
  it('Scenario: one booking.created event — rooms branch and the barber’s user, no amount, no name; none for a replay', async () => {
    const first = await w.book(who.hnin, bkSu());
    await w.book(who.hnin, bkSu());
    // The event handlers run as background tasks after commit.
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(events).toHaveLength(1);
    const [event] = events;
    expect(event?.rooms).toStrictEqual([`branch:${B3}`, `user:${users.E004}`]);
    expect(event?.payload).toStrictEqual({
      booking_id: first.body.id,
      branch_id: B3,
      booked_employee_id: E.E004,
      starts_at: '2026-10-05T14:00:00+06:30',
      ends_at: '2026-10-05T14:30:00+06:30',
      status: 1,
      channel: 2,
      location_type: 1,
      actor_user_id: users.E002,
    });
    expect(Object.keys(event?.payload ?? {}).some((key) => key.endsWith('_amount'))).toBe(false);
  });

  it('Scenario: no event for a refusal (slot_taken)', async () => {
    const res = await w.book(who.hnin, bkSu({ starts_at: '2026-10-05T14:07:00+06:30' }));
    expect(res.status).toBe(409);
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(events).toHaveLength(0);
  });

  it('Scenario: one booking.create audit row with branch B3 and an allow-listed after; neither T1 nor its hash anywhere', async () => {
    const res = await w.book(who.hnin, bkSu());
    const rows = await w.prisma.audit_events.findMany({
      where: { action: 'booking.create', entity_id: res.body.id },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.branch_id).toBe(B3);
    const after = rows[0]?.after_data as Record<string, unknown>;
    expect(after).toMatchObject({
      branch_id: B3,
      booked_employee_id: E.E004,
      location_type: 1,
      business_date: '2026-10-05',
      starts_at: '2026-10-05T14:00:00+06:30',
      ends_at: '2026-10-05T14:30:00+06:30',
      status: 1,
      channel: 2,
      transport_fee_amount: null,
      subtotal_amount: 10000,
      total_amount: 10000,
    });
    expect(after.customer_id).toBe(FIXTURE_IDS.customers.MA_SU);
    expect(after.items).toStrictEqual([
      {
        sort_order: 1,
        service_id: S.HAIRCUT,
        service_variant_id: null,
        unit_price_amount: 10000,
        duration_minutes: 30,
        buffer_minutes: 0,
      },
    ]);
    const everything = JSON.stringify(
      await w.prisma.audit_events.findMany({ where: { request_id: rows[0]?.request_id } }),
    );
    expect(everything).not.toContain(T1);
    expect(everything).not.toContain('manage_token');
    expect(everything).not.toContain(res.body.manage_url);
  });
});
