import { randomUUID } from 'node:crypto';

import { BookingStatus, moneyFromWire } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { CancelActor, bookingAt, seedCancelReasons } from './builders/bookings.js';
import {
  B3,
  E,
  MA_SU_PHONE,
  S,
  type BookingWorld,
  bookingBody,
  bookingWorld,
  who,
} from './helpers/booking-create.js';

// add-staff-booking tasks 4.1 · 4.2 (tests first) — `GET /v1/bookings/{id}` (P3.BKG.05 · P3-RULE-11 · API-PERM-02 /
// 03 · CG-TEST-05): a `booking.*` holder of the booking's branch or the booked barber reads it; a holder of another
// branch gets 404 with the body of an unknown id; no code and not the booked barber gets 403 `forbidden` with
// `context.required` = `booking.view`. The DTO shows the snapshots, the people and the state (F-BK-18). Clock:
// Monday 05/Oct/2026 10:00 AM MMT; BK-SU is Ma Su · Ko Aung · B3 · 05/Oct 2:00 – 2:30 PM · Haircut 10,000.
const { users } = FIXTURE_IDS;

let w: BookingWorld;
let bkSu: string;
beforeAll(async () => {
  w = await bookingWorld();
}, 120_000);
afterEach(() => w.reset());
afterAll(() => w.close());

async function makeBkSu(): Promise<string> {
  const res = await w.book(
    who.hnin,
    bookingBody({ starts_at: '2026-10-05T14:00:00+06:30', manage_token: 'A'.repeat(43) }),
  );
  expect(res.status).toBe(201);
  bkSu = res.body.id;
  return bkSu;
}

const strip = ({ request_id: _id, instance: _at, ...rest }: Record<string, unknown>) => rest;

describe('who reads a booking', () => {
  it('Scenario: the manager of the branch — Ma Hnin reads BK-SU with the phone', async () => {
    await makeBkSu();
    const res = await w.get(who.hnin, `/bookings/${bkSu}`);
    expect(res.status).toBe(200);
    expect(res.body.customer.phone).toBe(MA_SU_PHONE);
    expect(res.body.manage_url).toBeUndefined();
  });

  it('Scenario: a barber of the branch with the seed code — Ko Min reads it', async () => {
    await makeBkSu();
    expect((await w.get(who.min, `/bookings/${bkSu}`)).status).toBe(200);
  });

  it('Scenario: a barber of another branch — Ko Htet gets 404 with the body of an unknown id', async () => {
    await makeBkSu();
    const outside = await w.get(who.htet, `/bookings/${bkSu}`);
    const unknown = await w.get(who.htet, `/bookings/${randomUUID()}`);
    expect(outside.status).toBe(404);
    expect(outside.body).toMatchObject({ code: 'not_found' });
    expect(strip(outside.body)).toStrictEqual(strip(unknown.body));
  });

  it('Scenario: the booked barber without a code — Ko Aung, whose roles are gone, reads his own booking', async () => {
    await makeBkSu();
    await w.revokeRoles(E.E004);
    expect((await w.get(who.aung, `/bookings/${bkSu}`)).status).toBe(200);
  });

  it('Scenario: no code, not his booking — Ko Min without any booking code gets 403 with context.required booking.view', async () => {
    await makeBkSu();
    await w.revokeRoles(E.E005);
    const res = await w.get(who.min, `/bookings/${bkSu}`);
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ code: 'forbidden', context: { required: 'booking.view' } });
  });

  it('an unknown id is 404 and no session is 401', async () => {
    expect((await w.get(who.hnin, `/bookings/${randomUUID()}`)).status).toBe(404);
    expect((await w.get(null, `/bookings/${randomUUID()}`)).status).toBe(401);
  });
});

describe('the booking detail shows the snapshots, the people and the state', () => {
  it('Scenario: Ko Aung’s three services — items, totals, 55 minutes, status 1, cancel null', async () => {
    const created = await w.book(
      who.hnin,
      bookingBody({
        items: [{ service_id: S.HAIRCUT }, { service_id: S.SHAVE }, { service_id: S.HAIR_WASH }],
        starts_at: '2026-10-06T10:00:00+06:30',
      }),
    );
    const res = await w.get(who.hnin, `/bookings/${created.body.id}`);
    expect(res.status).toBe(200);
    expect(
      res.body.items.map((item: Record<string, any>) => [
        item.service.name_en,
        item.unit_price_amount,
        item.duration_minutes,
        item.buffer_minutes,
      ]),
    ).toStrictEqual([
      ['Haircut', 10000, 30, 0],
      ['Shave', 3000, 15, 0],
      ['Hair wash', 2000, 10, 0],
    ]);
    expect(res.body).toMatchObject({
      subtotal_amount: 15000,
      total_amount: 15000,
      duration_minutes: 55,
      status: 1,
      cancel: null,
      branch_id: B3,
    });
  });

  it('Scenario: a renamed service shows its current name with the price unchanged', async () => {
    const created = await w.book(
      who.hnin,
      bookingBody({
        items: [{ service_id: S.HAIRCUT }, { service_id: S.SHAVE }],
        starts_at: '2026-10-06T10:00:00+06:30',
      }),
    );
    await w.prisma.services.update({ where: { id: S.SHAVE }, data: { name_en: 'Beard shave' } });
    try {
      const res = await w.get(who.hnin, `/bookings/${created.body.id}`);
      expect(res.body.items[1].service.name_en).toBe('Beard shave');
      expect(res.body.items[1].unit_price_amount).toBe(3000);
    } finally {
      await w.prisma.services.update({ where: { id: S.SHAVE }, data: { name_en: 'Shave' } });
    }
  });

  it('Scenario: a cancelled booking — status 0 and the cancel block with reason, actor 2 and Ma Hnin', async () => {
    const reasons = await seedCancelReasons(w.prisma);
    const id = await bookingAt(w.prisma, {
      branch: B3,
      status: BookingStatus.CANCELLED,
      startsAt: new Date('2026-10-06T10:00:00+06:30'),
      items: [{ service: S.HAIRCUT, price: moneyFromWire(10000), minutes: 30 }],
      cancel: { reason: reasons.CHANGE, actor: CancelActor.STAFF, by: 'E002' },
    });
    await w.prisma.users.update({ where: { id: users.E002 }, data: { ui_language: 2 } });
    const res = await w.get(who.hnin, `/bookings/${id}`);
    expect(res.status).toBe(200);
    expect(res.body.status).toBe(0);
    expect(res.body.cancel).toMatchObject({
      reason: { name_en: 'Customer wants to change' },
      actor: 2,
      by_user: { id: users.E002, display_name: 'Ma Hnin' },
    });
  });

  it('a variant item carries its label and the creator, the barber and the customer are named', async () => {
    const created = await w.book(
      who.hnin,
      bookingBody({
        items: [
          {
            service_id: S.HAIR_COLOUR,
            service_variant_id: FIXTURE_IDS.hairColour.variants.BLACK_SHORT,
          },
        ],
        starts_at: '2026-10-06T10:00:00+06:30',
      }),
    );
    const res = await w.get(who.hnin, `/bookings/${created.body.id}`);
    expect(res.body.items[0].variant_label_en).toBeTypeOf('string');
    expect(res.body.items[0].variant_label_en).toContain('Black');
    expect(res.body.booked_employee.id).toBe(E.E004);
    expect(res.body.customer).toMatchObject({ name: 'Ma Su', phone: MA_SU_PHONE, status: 1 });
  });
});
