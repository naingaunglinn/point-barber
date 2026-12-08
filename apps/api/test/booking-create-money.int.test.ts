import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/common/database/prisma.service.js';
import {
  B3,
  BLACK_SHORT,
  E,
  type BookingWorld,
  S,
  bookingBody,
  bookingWorld,
  who,
} from './helpers/booking-create.js';
import { addPrice, priceBaseline } from './helpers/prices.js';
import { storeSetting } from './helpers/settings.js';

// add-staff-booking tasks 3.7 · 3.8 (tests first — money, CG-TEST-03): each item keeps the price, duration and buffer
// quoted for the booking date (D-SVC-03 – 08 · P3-RULE-05), the HOME transport fee, the total, and
// `expected_total_amount` (D-BKG-12 · 409 `price_changed`). Prices are fixture rows plus the scenario rows of design
// D3. Clock: Monday 05/Oct/2026 10:00 AM MMT.
let w: BookingWorld;
let restore: (() => Promise<void>) | undefined;
const cleanup: (() => Promise<unknown>)[] = [];
beforeAll(async () => {
  w = await bookingWorld();
}, 120_000);
afterEach(async () => {
  await restore?.();
  restore = undefined;
  for (const undo of cleanup.splice(0)) await undo();
  await w.reset();
});
afterAll(() => w.close());

/** The B3 Haircut branch row of `amount` from `from`; the old row ends the day before (the scheduled row of #14). */
async function newHaircutRow(amount: bigint, from: string): Promise<void> {
  const prisma = w.s.app.get(PrismaService);
  restore = await priceBaseline(prisma);
  await prisma.service_prices.updateMany({
    where: {
      branch_id: B3,
      service_id: S.HAIRCUT,
      employee_id: null,
      service_variant_id: null,
      location_type: 1,
      archived_at: null,
      effective_to: null,
    },
    data: { effective_to: new Date(new Date(`${from}T00:00:00Z`).getTime() - 86_400_000) },
  });
  await addPrice(prisma, { service_id: S.HAIRCUT, amount, from });
}

describe('what a booking stores for each item', () => {
  it('Scenario: the barber’s own price — Ko Aung Haircut 10,000, 30 min, buffer 0, fee null', async () => {
    const res = await w.book(who.hnin, bookingBody({ starts_at: '2026-10-05T14:00:00+06:30' }));
    expect(res.status).toBe(201);
    expect(res.body.items).toHaveLength(1);
    expect(res.body.items[0]).toMatchObject({
      sort_order: 1,
      unit_price_amount: 10000,
      duration_minutes: 30,
      buffer_minutes: 0,
    });
    expect(res.body.transport_fee_amount).toBeNull();
    expect([res.body.subtotal_amount, res.body.total_amount]).toStrictEqual([10000, 10000]);
  });

  it('Scenario: two services in order — Ko Min Haircut + Shave 11,000, sort_order 1 and 2', async () => {
    const res = await w.book(
      who.hnin,
      bookingBody({
        booked_employee_id: E.E005,
        items: [{ service_id: S.HAIRCUT }, { service_id: S.SHAVE }],
        starts_at: '2026-10-06T10:15:00+06:30',
      }),
    );
    expect(res.status).toBe(201);
    expect(
      res.body.items.map((item: Record<string, unknown>) => [
        item.sort_order,
        item.unit_price_amount,
        item.duration_minutes,
      ]),
    ).toStrictEqual([
      [1, 8000, 30],
      [2, 3000, 15],
    ]);
    expect(res.body.total_amount).toBe(11000);
  });

  it('Scenario: Ko Aung three services — 15,000 and ends 10:55 AM', async () => {
    const res = await w.book(
      who.hnin,
      bookingBody({
        items: [{ service_id: S.HAIRCUT }, { service_id: S.SHAVE }, { service_id: S.HAIR_WASH }],
        starts_at: '2026-10-06T10:00:00+06:30',
      }),
    );
    expect(res.status).toBe(201);
    expect(res.body.total_amount).toBe(15000);
    expect(res.body.ends_at).toBe('2026-10-06T10:55:00+06:30');
  });

  it('Scenario: an option — Hair colour · Black · Short 25,000 and 90 minutes', async () => {
    const res = await w.book(
      who.hnin,
      bookingBody({
        items: [{ service_id: S.HAIR_COLOUR, service_variant_id: BLACK_SHORT }],
        starts_at: '2026-10-06T10:00:00+06:30',
      }),
    );
    expect(res.status).toBe(201);
    expect(res.body.items[0]).toMatchObject({
      service_variant_id: BLACK_SHORT,
      unit_price_amount: 25000,
      duration_minutes: 90,
    });
    expect(res.body.total_amount).toBe(25000);
  });

  it('Scenario: six items for a staff booking — 30,000 and ends 11:50 AM', async () => {
    const trio = [{ service_id: S.HAIRCUT }, { service_id: S.SHAVE }, { service_id: S.HAIR_WASH }];
    const res = await w.book(
      who.hnin,
      bookingBody({ items: [...trio, ...trio], starts_at: '2026-10-06T10:00:00+06:30' }),
    );
    expect(res.status).toBe(201);
    expect(res.body.items).toHaveLength(6);
    expect(res.body.total_amount).toBe(30000);
    expect(res.body.ends_at).toBe('2026-10-06T11:50:00+06:30');
  });

  it('Scenario: a price that starts on the booking date — Ko Min today 8,000 and on 06/Oct 9,000', async () => {
    await newHaircutRow(9000n, '2026-10-06');
    const today = await w.book(
      who.hnin,
      bookingBody({ booked_employee_id: E.E005, starts_at: '2026-10-05T16:00:00+06:30' }),
    );
    const tuesday = await w.book(
      who.hnin,
      bookingBody({ booked_employee_id: E.E005, starts_at: '2026-10-06T10:00:00+06:30' }),
    );
    expect([today.status, tuesday.status]).toStrictEqual([201, 201]);
    expect(today.body.items[0].unit_price_amount).toBe(8000);
    expect(tuesday.body.items[0].unit_price_amount).toBe(9000);
  });
});

describe('at home', () => {
  const home = (change: Record<string, unknown> = {}) =>
    bookingBody({
      location_type: 2,
      home_address: 'No. 5, Test Road, Yangon',
      starts_at: '2026-10-06T14:00:00+06:30',
      ...change,
    });

  it('Scenario: with a transport fee of 6,000 — the shop price 8,000, fee 6,000, total 14,000, block 1:30 – 3:00 PM', async () => {
    await w.changes.homeAllowed(E.E004, S.HAIRCUT);
    await storeSetting(w.s, 'home_service.transport_fee_amount', 6000, { branchId: B3 });
    cleanup.push(() => storeSetting(w.s, 'home_service.transport_fee_amount', 0, { branchId: B3 }));
    const res = await w.book(who.hnin, home());
    expect(res.status).toBe(201);
    expect(res.body.items[0].unit_price_amount).toBe(8000);
    expect(res.body.transport_fee_amount).toBe(6000);
    expect(res.body.total_amount).toBe(14000);
    expect([res.body.starts_at, res.body.ends_at]).toStrictEqual([
      '2026-10-06T14:00:00+06:30',
      '2026-10-06T14:30:00+06:30',
    ]);
    expect([res.body.block_starts_at, res.body.block_ends_at]).toStrictEqual([
      '2026-10-06T13:30:00+06:30',
      '2026-10-06T15:00:00+06:30',
    ]);
  });

  it('Scenario: at home, the shop pays the transport (fee 0) — total 8,000', async () => {
    await w.changes.homeAllowed(E.E004, S.HAIRCUT);
    const res = await w.book(who.hnin, home());
    expect(res.status).toBe(201);
    expect(res.body.transport_fee_amount).toBe(0);
    expect(res.body.total_amount).toBe(8000);
  });
});

describe('a total the drawer showed must still be the total', () => {
  it('Scenario: the price changed while the drawer was open → 409 price_changed with the new quote, nothing written', async () => {
    await newHaircutRow(9000n, '2026-10-06');
    const before = await w.written();
    const res = await w.book(
      who.hnin,
      bookingBody({
        booked_employee_id: E.E005,
        starts_at: '2026-10-06T10:00:00+06:30',
        expected_total_amount: 8000,
      }),
    );
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      code: 'price_changed',
      context: { quote: { subtotal_amount: 9000, transport_fee_amount: 0 } },
    });
    expect(await w.written()).toStrictEqual(before);
  });

  it('Scenario: the same total — expected_total_amount 10,000 for Ko Aung’s Haircut → 201', async () => {
    const res = await w.book(
      who.hnin,
      bookingBody({ starts_at: '2026-10-06T10:00:00+06:30', expected_total_amount: 10000 }),
    );
    expect(res.status).toBe(201);
  });

  it('without expected_total_amount nothing is compared', async () => {
    await newHaircutRow(9000n, '2026-10-06');
    const res = await w.book(
      who.hnin,
      bookingBody({ booked_employee_id: E.E005, starts_at: '2026-10-06T10:00:00+06:30' }),
    );
    expect(res.status).toBe(201);
  });
});
