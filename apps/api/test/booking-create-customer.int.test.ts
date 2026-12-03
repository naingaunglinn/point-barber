import { CustomerStatus } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import {
  E,
  KO_PHYO_PHONE,
  MA_SU_PHONE,
  T2,
  T3,
  type BookingWorld,
  bookingBody,
  bookingWorld,
  who,
} from './helpers/booking-create.js';

// add-staff-booking tasks 3.9 · 3.11 (tests first) — the booking finds or creates its customer by phone without a
// customer code (D-CUS-02 · D-CUS-03 · F-BK-19 · F-BK-21 · P3-RULE-01 · API-DATA-06) and the name for this booking
// never overwrites the customer's name. Clock: Monday 05/Oct/2026 10:00 AM MMT.
const { customers, users } = FIXTURE_IDS;

let w: BookingWorld;
beforeAll(async () => {
  w = await bookingWorld();
}, 120_000);
afterEach(() => w.reset());
afterAll(() => w.close());

const phyo = (change: Record<string, unknown> = {}) =>
  bookingBody({ phone: KO_PHYO_PHONE, customer_name: 'Ko Phyo', ...change });

describe('the booking finds or creates its customer by phone', () => {
  it('Scenario: a first-time customer — Ko Aung books Ko Phyo for himself; one customer.create audit row names him', async () => {
    const res = await w.book(who.aung, phyo());
    expect(res.status).toBe(201);
    expect(res.body.warnings).toStrictEqual([]);
    const customer = await w.prisma.customers.findFirstOrThrow({
      where: { phone_normalized: '+95945001122' },
    });
    expect(customer.name).toBe('Ko Phyo');
    const audit = await w.prisma.audit_events.findMany({
      where: { action: 'customer.create', entity_id: customer.id },
    });
    expect(audit).toHaveLength(1);
    expect(audit[0]?.actor_user_id).toBe(users.E004);
  });

  it('Scenario: an inactive customer comes back — customer_reactivated and status 1', async () => {
    await w.prisma.customers.update({
      where: { id: customers.MA_SU },
      data: { status: CustomerStatus.INACTIVE },
    });
    const res = await w.book(who.hnin, bookingBody());
    expect(res.status).toBe(201);
    expect(res.body.warnings).toContainEqual({ code: 'customer_reactivated' });
    const row = await w.prisma.customers.findUniqueOrThrow({ where: { id: customers.MA_SU } });
    expect(row.status).toBe(CustomerStatus.ACTIVE);
    expect(
      await w.prisma.audit_events.count({
        where: { action: 'customer.reactivate', entity_id: customers.MA_SU },
      }),
    ).toBeGreaterThan(0);
  });

  it('Scenario: an archived customer — customer_restored and archived_at null', async () => {
    await w.prisma.customers.update({
      where: { id: customers.MA_SU },
      data: { archived_at: new Date('2026-09-01T00:00:00Z') },
    });
    const res = await w.book(who.hnin, bookingBody());
    expect(res.status).toBe(201);
    expect(res.body.warnings).toContainEqual({ code: 'customer_restored' });
    const row = await w.prisma.customers.findUniqueOrThrow({ where: { id: customers.MA_SU } });
    expect(row.archived_at).toBeNull();
  });

  it('Scenario: not a phone — "12" is 400 phone_invalid and no booking exists', async () => {
    const before = await w.written();
    const res = await w.book(who.hnin, bookingBody({ phone: '12' }));
    expect([res.status, (res.body as { code: string }).code]).toStrictEqual([400, 'phone_invalid']);
    expect(await w.written()).toStrictEqual(before);
  });

  it('Scenario: two first bookings for one new phone — both 201 and one customer', async () => {
    const at = '2026-10-06T15:00:00+06:30';
    const [a, b] = await Promise.all([
      w.book(who.aung, phyo({ manage_token: T2, starts_at: at })),
      w.book(who.min, phyo({ manage_token: T3, booked_employee_id: E.E005, starts_at: at })),
    ]);
    expect([a.status, b.status]).toStrictEqual([201, 201]);
    expect(await w.prisma.customers.count({ where: { phone_normalized: '+95945001122' } })).toBe(1);
  });
});

describe('the name for this booking never overwrites the customer’s name', () => {
  it('Scenario: a son on his mother’s phone — the booking keeps "Ma Su’s son", the customer stays "Ma Su"', async () => {
    const before = await w.prisma.customers.findUniqueOrThrow({ where: { id: customers.MA_SU } });
    const res = await w.book(
      who.hnin,
      bookingBody({ phone: MA_SU_PHONE, customer_name: 'Ma Su’s son' }),
    );
    expect(res.status).toBe(201);
    const booking = await w.prisma.bookings.findUniqueOrThrow({ where: { id: res.body.id } });
    expect(booking.customer_name).toBe('Ma Su’s son');
    const after = await w.prisma.customers.findUniqueOrThrow({ where: { id: customers.MA_SU } });
    expect(after).toStrictEqual(before);
  });

  it('Scenario: a name of 256 characters → 400 validation on customer_name', async () => {
    const res = await w.book(who.hnin, bookingBody({ customer_name: 'n'.repeat(256) }));
    expect(res.status).toBe(400);
    expect(res.body.errors[0].field).toBe('customer_name');
  });
});
