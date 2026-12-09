import { BookingStatus, publicReschedulePreviewSchema } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { T2, T3 } from './helpers/booking-create.js';
import { SSR_KEY, type ManageWorld, manageWorld } from './helpers/public-manage.js';

// add-public-booking-manage task 2.5 (tests first — money and state rules) — P3.PUB.10: the link previews a change as old
// and new with the price reason, by #38's planner and without writing (P3-RULE-06 · D-BKG-12 · API-PUB-02 · API-IDEM-06).
// BK-HLA = Ma Hla · B3 · Ko Min · Shop · 05/Oct/2026 3:00 – 3:30 PM · Haircut 8,000 · token T2; BK-SU = Ma Su · Ko Aung · 2:00 –
// 2:30 PM · Haircut 10,000. Monday 05/Oct/2026, 10:00 AM MMT unless a scenario moves the clock.
const { employees, services } = FIXTURE_IDS;
let w: ManageWorld;
beforeAll(async () => {
  w = await manageWorld();
}, 120_000);
afterEach(() => w.reset());
afterAll(() => w.close());

const FOUR = '2026-10-05T16:00:00+06:30';

describe('add-public-booking-manage · booking · The link previews a change as old and new with the price reason', () => {
  it('Scenario: Only the time — 4:00 PM with the same items and barber: available, 8,000 and time_only', async () => {
    await w.bkHla();
    const res = await w.preview(T2, { starts_at: FOUR });
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const body = publicReschedulePreviewSchema.parse(res.body);
    expect(body.available).toBe(true);
    expect(body.proposed.total_amount).toBe(8_000);
    expect(body.price_change).toStrictEqual({
      old_total_amount: 8_000,
      new_total_amount: 8_000,
      reason: 'time_only',
    });
    expect(body.current).toMatchObject({
      starts_at: '2026-10-05T15:00:00+06:30',
      employee_id: employees.E005,
      total_amount: 8_000,
    });
    expect(body.proposed).toMatchObject({ starts_at: FOUR, ends_at: '2026-10-05T16:30:00+06:30' });
  });

  it('Scenario: Another barber — Ko Aung at 4:00 PM: 10,000 and barber_or_location_changed', async () => {
    await w.bkHla();
    const res = await w.preview(T2, { starts_at: FOUR, employee_id: employees.E004 });
    expect(res.status).toBe(200);
    const body = publicReschedulePreviewSchema.parse(res.body);
    expect(body.proposed.items[0]?.unit_price_amount).toBe(10_000);
    expect(body.price_change).toStrictEqual({
      old_total_amount: 8_000,
      new_total_amount: 10_000,
      reason: 'barber_or_location_changed',
    });
  });

  it('Scenario: A taken time — Ko Aung at 2:15 PM with BK-SU at 2:00 – 2:30 PM: available false, slot_taken', async () => {
    await w.bkHla();
    await w.bkSu();
    const res = await w.preview(T2, {
      starts_at: '2026-10-05T14:15:00+06:30',
      employee_id: employees.E004,
    });
    expect(res.status).toBe(200);
    expect([res.body.available, res.body.unavailable_reason]).toStrictEqual([false, 'slot_taken']);
  });

  it('Scenario: A service added — Haircut kept and Shave: 11,000 (8,000 + 3,000), items_changed', async () => {
    const items = await w.bkHla().then((booking) => w.itemIds(booking));
    const res = await w.preview(T2, {
      starts_at: '2026-10-05T15:00:00+06:30',
      items: [
        { booking_item_id: items[0], service_id: services.HAIRCUT },
        { service_id: services.SHAVE },
      ],
    });
    expect(res.status).toBe(200);
    expect(res.body.price_change).toStrictEqual({
      old_total_amount: 8_000,
      new_total_amount: 11_000,
      reason: 'items_changed',
    });
  });

  it('Scenario: Six items — 422 too_many_services', async () => {
    await w.bkHla();
    const items = Array.from({ length: 6 }, () => ({ service_id: services.HAIRCUT }));
    const res = await w.preview(T2, { starts_at: FOUR, items });
    expect([res.status, res.body.code]).toStrictEqual([422, 'too_many_services']);
  });

  it('Scenario: The preview writes nothing — the booking, its items and the audit rows stay', async () => {
    await w.bkHla();
    const before = await w.written();
    const stamp = await w.stamp(T2);
    expect((await w.preview(T2, { starts_at: FOUR, employee_id: employees.E004 })).status).toBe(
      200,
    );
    expect(await w.written()).toStrictEqual(before);
    expect(await w.stamp(T2)).toBe(stamp);
  });

  it('Scenario: A stale updated_at — 409 conflict', async () => {
    await w.bkHla();
    const res = await w.preview(T2, {
      starts_at: FOUR,
      expected_updated_at: '2026-10-05T09:00:00.000+06:30',
    });
    expect([res.status, res.body.code]).toStrictEqual([409, 'conflict']);
  });

  it('Scenario: The customer, the phone and the branch are not members of the request — they change nothing', async () => {
    await w.bkHla();
    const res = await w.preview(T2, {
      starts_at: FOUR,
      phone: '09 1111 1111',
      customer_name: 'X',
      branch: 'B1',
    });
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toContain('Ma Hla');
  });
});

describe('add-public-booking-manage · booking · The preview is refused after the cutoff and for a booking that is no longer BOOKED', () => {
  it('Scenario: At 1:00:00 PM — 422 change_cutoff_passed, and 12:59:59 PM answers 200', async () => {
    await w.bkHla();
    w.clockAt('12:59:59');
    expect((await w.preview(T2, { starts_at: FOUR })).status).toBe(200);
    w.clockAt('13:00:00');
    const res = await w.preview(T2, { starts_at: FOUR });
    expect([res.status, res.body.code]).toStrictEqual([422, 'change_cutoff_passed']);
  });

  it('Scenario: A STARTED booking after the cutoff — 409 invalid_transition, not 422', async () => {
    await w.stored(T3, { status: BookingStatus.STARTED });
    w.clockAt('14:00:00');
    const res = await w.preview(T3, { starts_at: FOUR });
    expect([res.status, res.body.code]).toStrictEqual([409, 'invalid_transition']);
  });

  it('Scenario: An unknown link — 404 not_found, and a bad body is 400 before the lookup', async () => {
    const unknown = await w.preview('Z'.repeat(43), { starts_at: FOUR });
    expect([unknown.status, unknown.body.code]).toStrictEqual([404, 'not_found']);
    const bad = await w.preview('Z'.repeat(43), {});
    expect([bad.status, bad.body.code]).toStrictEqual([400, 'validation']);
  });
});

describe('add-public-booking-manage · booking · P3.PUB.10 – 12 are limited per address (API-LIM-01 · owner PB-D · MG-B)', () => {
  it('Scenario: 60 a minute on the read bucket — the 61st preview is 429 rate_limited, the web server’s key not lifting it', async () => {
    const unknown = 'Z'.repeat(43);
    for (let i = 0; i < 60; i += 1) {
      const res = await w.s.raw
        .post(`/api/v1/public/bookings/${unknown}/reschedule/preview`)
        .set('X-Internal-Key', SSR_KEY)
        .send({ starts_at: FOUR });
      expect(res.status).toBe(404);
    }
    const refused = await w.s.raw
      .post(`/api/v1/public/bookings/${unknown}/cancel`)
      .set('X-Internal-Key', SSR_KEY)
      .send({});
    expect([refused.status, refused.body.code]).toStrictEqual([429, 'rate_limited']);
    expect(refused.body.retry_after).toBeGreaterThan(0);
  });

  it('Scenario: Without the key it is counted the same — the 61st request of P3.PUB.10 – 12 is 429', async () => {
    const unknown = 'Z'.repeat(43);
    for (let i = 0; i < 60; i += 1) {
      const res = await w.s.raw.post(`/api/v1/public/bookings/${unknown}/reschedule`).send({});
      expect(res.status).toBe(400);
    }
    const refused = await w.s.raw.post(`/api/v1/public/bookings/${unknown}/reschedule`).send({});
    expect([refused.status, refused.body.code]).toStrictEqual([429, 'rate_limited']);
  });
});
