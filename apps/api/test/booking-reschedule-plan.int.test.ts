import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { FIXTURE_IDS } from '@point/shared/testing';

import { PrismaService } from '../src/common/database/prisma.service.js';
import { B3, bookingBody } from './helpers/booking-create.js';
import { E, S, type ChangeWorld, changeWorld, who } from './helpers/booking-change.js';
import { addPrice, priceBaseline } from './helpers/prices.js';
import { storeSetting } from './helpers/settings.js';

// add-booking-reschedule-cancel tasks 2.3 · 2.4 · 2.5 · 2.7 (tests first — money, CG-TEST-03): the plan behind P3.BKG.07 /
// 08 — the items classified, priced (D-BKG-12 · D-SVC-03 / 08 · P2-RULE-05), blocked (P3-RULE-05 · D-SCH-03) and checked.
// These scenarios read the plan through the preview, which shares the planner with the confirm. Clock: Monday
// 05/Oct/2026 10:00 AM MMT; the B3 Haircut branch price is 8,000, Ko Aung's own 10,000, and a 9,000 row runs from 06/Oct.
let w: ChangeWorld;
let restorePrices: (() => Promise<void>) | undefined;
const cleanup: (() => Promise<unknown>)[] = [];
beforeAll(async () => {
  w = await changeWorld();
}, 120_000);
afterEach(async () => {
  await restorePrices?.();
  restorePrices = undefined;
  for (const undo of cleanup.splice(0)) await undo();
  await w.reset();
});
afterAll(() => w.close());

/** The B3 Haircut branch row of 9,000 from 06/Oct; the old row ends the day before. */
async function higherHaircutFrom6Oct(): Promise<void> {
  const prisma = w.s.app.get(PrismaService);
  restorePrices = await priceBaseline(prisma);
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
    data: { effective_to: new Date('2026-10-05T00:00:00Z') },
  });
  await addPrice(prisma, { service_id: S.HAIRCUT, amount: 9000n, from: '2026-10-06' });
}

interface Proposed {
  readonly items: {
    unit_price_amount: number;
    repriced: boolean;
    reason: string;
    sort_order?: number;
  }[];
  readonly total_amount: number;
  readonly ends_at: string;
  readonly block_starts_at: string;
  readonly block_ends_at: string;
  readonly transport_fee_amount: number | null;
  readonly removed_item_ids: string[];
}
interface PreviewBody {
  readonly available: boolean;
  readonly unavailable_reason: string | null;
  readonly current: { total_amount: number };
  readonly proposed: Proposed;
  readonly price_change: { old_total_amount: number; new_total_amount: number; reason: string };
}
const previewBody = (res: { body: unknown }): PreviewBody => res.body as PreviewBody;

describe('a time-only move keeps the snapshot (D-BKG-12)', () => {
  it('Scenario: moved to a day with a higher price — Haircut stays 8,000, total 11,000, time_only', async () => {
    await higherHaircutFrom6Oct();
    const phyo = await w.phyo();
    const res = await w.preview(who.hnin, phyo, { starts_at: '2026-10-06T16:00:00+06:30' });
    expect(res.status).toBe(200);
    const body = previewBody(res);
    expect(body.available).toBe(true);
    expect(
      body.proposed.items.map((item) => [item.unit_price_amount, item.repriced, item.reason]),
    ).toStrictEqual([
      [8000, false, 'kept'],
      [3000, false, 'kept'],
    ]);
    expect(body.proposed.total_amount).toBe(11000);
    expect(body.proposed.ends_at).toBe('2026-10-06T16:45:00+06:30');
    expect(body.price_change).toStrictEqual({
      old_total_amount: 11000,
      new_total_amount: 11000,
      reason: 'time_only',
    });
  });

  it('Scenario: a HOME booking keeps its fee and travel after the settings changed — block 3:30 – 5:00 PM', async () => {
    await w.changes.homeAllowed(E.E004, S.HAIRCUT);
    await storeSetting(w.s, 'home_service.transport_fee_amount', 6000, { branchId: B3 });
    cleanup.push(() => storeSetting(w.s, 'home_service.transport_fee_amount', 0, { branchId: B3 }));
    const made = await w.book(
      who.hnin,
      bookingBody({
        location_type: 2,
        home_address: 'No. 5, Test Lane, Yangon',
        starts_at: '2026-10-05T14:00:00+06:30',
      }),
    );
    expect(made.status).toBe(201);
    await storeSetting(w.s, 'home_service.transport_fee_amount', 7000, { branchId: B3 });
    await w.changes.setting('home_service.travel_minutes', 45);
    const res = await w.preview(who.hnin, String(made.body.id), {
      starts_at: '2026-10-05T16:00:00+06:30',
    });
    const body = previewBody(res);
    expect(body.available).toBe(true);
    expect(body.proposed.transport_fee_amount).toBe(6000);
    expect(body.proposed.block_starts_at).toBe('2026-10-05T15:30:00+06:30');
    expect(body.proposed.block_ends_at).toBe('2026-10-05T17:00:00+06:30');
    expect(body.proposed.total_amount).toBe(14000);
  });
});

describe('changed and added items are repriced, kept items stay (D-BKG-12)', () => {
  it('Scenario: Shave added to Ma Su’s haircut — 13,000, ends 2:45 PM, items_changed', async () => {
    const su = await w.su();
    const [haircut] = await w.itemIds(su);
    const res = await w.preview(who.hnin, su, {
      starts_at: '2026-10-05T14:00:00+06:30',
      items: [{ booking_item_id: haircut, service_id: S.HAIRCUT }, { service_id: S.SHAVE }],
    });
    const body = previewBody(res);
    expect(body.proposed.items.map((item) => [item.unit_price_amount, item.reason])).toStrictEqual([
      [10000, 'kept'],
      [3000, 'added'],
    ]);
    expect(body.proposed.total_amount).toBe(13000);
    expect(body.proposed.ends_at).toBe('2026-10-05T14:45:00+06:30');
    expect(body.price_change.reason).toBe('items_changed');
  });

  it('Scenario: Shave added on a day with a new Haircut price — kept 8,000 + 3,000 and Hair wash 2,000 = 13,000, ends 4:55 PM', async () => {
    await higherHaircutFrom6Oct();
    const phyo = await w.phyo();
    const [haircut, shave] = await w.itemIds(phyo);
    const res = await w.preview(who.hnin, phyo, {
      starts_at: '2026-10-06T16:00:00+06:30',
      items: [
        { booking_item_id: haircut, service_id: S.HAIRCUT },
        { booking_item_id: shave, service_id: S.SHAVE },
        { service_id: S.HAIR_WASH },
      ],
    });
    const body = previewBody(res);
    expect(body.proposed.items.map((item) => item.unit_price_amount)).toStrictEqual([
      8000, 3000, 2000,
    ]);
    expect(body.proposed.total_amount).toBe(13000);
    expect(body.proposed.ends_at).toBe('2026-10-06T16:55:00+06:30');
  });

  it('Scenario: a changed option is repriced — Black Short 25,000 to Black Medium 30,000', async () => {
    const made = await w.book(
      who.hnin,
      bookingBody({
        items: [
          {
            service_id: S.HAIR_COLOUR,
            service_variant_id: FIXTURE_IDS.hairColour.variants.BLACK_SHORT,
          },
        ],
        starts_at: '2026-10-06T11:00:00+06:30',
        phone: '09 7712 3456',
      }),
    );
    expect(made.status).toBe(201);
    const id = String(made.body.id);
    const [item] = await w.itemIds(id);
    const res = await w.preview(who.hnin, id, {
      starts_at: '2026-10-06T11:00:00+06:30',
      items: [
        {
          booking_item_id: item,
          service_id: S.HAIR_COLOUR,
          service_variant_id: FIXTURE_IDS.hairColour.variants.BLACK_MEDIUM,
        },
      ],
    });
    const body = previewBody(res);
    expect(body.proposed.items[0]).toMatchObject({
      unit_price_amount: 30000,
      reason: 'changed',
      repriced: true,
    });
    expect(body.price_change).toStrictEqual({
      old_total_amount: 25000,
      new_total_amount: 30000,
      reason: 'items_changed',
    });
  });

  it('Scenario: items reordered — Shave first, total stays 11,000', async () => {
    const phyo = await w.phyo();
    const [haircut, shave] = await w.itemIds(phyo);
    const res = await w.preview(who.hnin, phyo, {
      starts_at: '2026-10-05T17:00:00+06:30',
      items: [
        { booking_item_id: shave, service_id: S.SHAVE },
        { booking_item_id: haircut, service_id: S.HAIRCUT },
      ],
    });
    const body = previewBody(res);
    expect(body.proposed.items.map((item) => item.unit_price_amount)).toStrictEqual([3000, 8000]);
    expect(body.proposed.total_amount).toBe(11000);
    expect(body.price_change.reason).toBe('time_only');
  });

  it('Scenario: the Shave removed — one item, 8,000, removed_item_ids holds it, items_changed', async () => {
    const phyo = await w.phyo();
    const [haircut, shave] = await w.itemIds(phyo);
    const res = await w.preview(who.hnin, phyo, {
      starts_at: '2026-10-05T16:00:00+06:30',
      items: [{ booking_item_id: haircut, service_id: S.HAIRCUT }],
    });
    const body = previewBody(res);
    expect(body.proposed.removed_item_ids).toStrictEqual([shave]);
    expect(body.proposed.total_amount).toBe(8000);
    expect(body.proposed.ends_at).toBe('2026-10-05T16:30:00+06:30');
    expect(body.price_change.reason).toBe('items_changed');
  });
});

describe('a barber or location change reprices every item (D-BKG-12 · D-SVC-03 · D-SVC-06)', () => {
  it('Scenario: Ko Aung’s booking given to Ko Min — Haircut 8,000, barber_or_location_changed', async () => {
    const su = await w.su();
    const res = await w.preview(who.hnin, su, { booked_employee_id: E.E005 });
    const body = previewBody(res);
    expect(body.available).toBe(true);
    expect(body.current.total_amount).toBe(10000);
    expect(body.proposed.items[0]).toMatchObject({
      unit_price_amount: 8000,
      repriced: true,
      reason: 'barber_or_location_changed',
    });
    expect(body.price_change).toStrictEqual({
      old_total_amount: 10000,
      new_total_amount: 8000,
      reason: 'barber_or_location_changed',
    });
  });

  it('Scenario: Ko Min’s booking given to Ko Aung — Haircut 10,000 + Shave 3,000 = 13,000', async () => {
    const phyo = await w.phyo();
    const res = await w.preview(who.hnin, phyo, {
      booked_employee_id: E.E004,
      starts_at: '2026-10-05T16:00:00+06:30',
    });
    const body = previewBody(res);
    expect(body.proposed.items.map((item) => item.unit_price_amount)).toStrictEqual([10000, 3000]);
    expect(body.proposed.total_amount).toBe(13000);
  });

  it('Scenario: a barber change on the day of the new price — 9,000', async () => {
    await higherHaircutFrom6Oct();
    const su = await w.su();
    const res = await w.preview(who.hnin, su, {
      booked_employee_id: E.E005,
      starts_at: '2026-10-06T14:00:00+06:30',
    });
    expect(previewBody(res).proposed.total_amount).toBe(9000);
  });

  it('Scenario: a barber change at HOME re-reads the fee (7,000) but keeps the travel — 15,000, block 1:30 – 3:00 PM', async () => {
    await w.changes.homeAllowed(E.E004, S.HAIRCUT);
    await w.changes.homeAllowed(E.E005, S.HAIRCUT);
    await storeSetting(w.s, 'home_service.transport_fee_amount', 6000, { branchId: B3 });
    cleanup.push(() => storeSetting(w.s, 'home_service.transport_fee_amount', 0, { branchId: B3 }));
    const made = await w.book(
      who.hnin,
      bookingBody({
        location_type: 2,
        home_address: 'No. 5, Test Lane, Yangon',
        starts_at: '2026-10-05T14:00:00+06:30',
      }),
    );
    expect(made.status).toBe(201);
    await storeSetting(w.s, 'home_service.transport_fee_amount', 7000, { branchId: B3 });
    await w.changes.setting('home_service.travel_minutes', 45);
    const res = await w.preview(who.hnin, String(made.body.id), {
      booked_employee_id: E.E005,
      starts_at: '2026-10-05T14:00:00+06:30',
    });
    const body = previewBody(res);
    expect(body.available).toBe(true);
    expect(body.proposed.transport_fee_amount).toBe(7000);
    expect(body.proposed.total_amount).toBe(15000);
    expect(body.proposed.block_starts_at).toBe('2026-10-05T13:30:00+06:30');
    expect(body.proposed.block_ends_at).toBe('2026-10-05T15:00:00+06:30');
  });
});

describe('location rules on a reschedule (D-BKG-22 · D-SCH-03 · P3-RULE-05)', () => {
  it('Scenario: shop to home — Haircut 8,000 (the 10,000 override does not apply at home), fee 6,000, 14,000, block 1:30 – 3:00 PM', async () => {
    await w.changes.homeAllowed(E.E004, S.HAIRCUT);
    await storeSetting(w.s, 'home_service.transport_fee_amount', 6000, { branchId: B3 });
    cleanup.push(() => storeSetting(w.s, 'home_service.transport_fee_amount', 0, { branchId: B3 }));
    const su = await w.su();
    const res = await w.preview(who.hnin, su, {
      starts_at: '2026-10-05T14:00:00+06:30',
      location_type: 2,
      home_address: 'No. 5, Test Lane, Yangon',
    });
    const body = previewBody(res);
    expect(body.available).toBe(true);
    expect(body.proposed.items[0]?.unit_price_amount).toBe(8000);
    expect(body.proposed.transport_fee_amount).toBe(6000);
    expect(body.proposed.total_amount).toBe(14000);
    expect(body.proposed.block_starts_at).toBe('2026-10-05T13:30:00+06:30');
    expect(body.proposed.block_ends_at).toBe('2026-10-05T15:00:00+06:30');
  });

  it('Scenario: home without an address — 422 home_address_required', async () => {
    const su = await w.su();
    const res = await w.preview(who.hnin, su, { location_type: 2 });
    expect([res.status, res.body.code]).toStrictEqual([422, 'home_address_required']);
  });

  it('Scenario: an address note on a shop booking — 400 validation on that member', async () => {
    const phyo = await w.phyo();
    const res = await w.preview(who.hnin, phyo, {
      starts_at: '2026-10-05T17:00:00+06:30',
      home_address_note: 'blue gate',
    });
    expect([res.status, res.body.code, res.body.errors?.[0]?.field]).toStrictEqual([
      400,
      'validation',
      'home_address_note',
    ]);
  });

  it('Scenario: home back to shop — fee and address gone, Haircut 10,000 again, block 2:00 – 2:30 PM', async () => {
    await w.changes.homeAllowed(E.E004, S.HAIRCUT);
    await storeSetting(w.s, 'home_service.transport_fee_amount', 6000, { branchId: B3 });
    cleanup.push(() => storeSetting(w.s, 'home_service.transport_fee_amount', 0, { branchId: B3 }));
    const made = await w.book(
      who.hnin,
      bookingBody({
        location_type: 2,
        home_address: 'No. 5, Test Lane, Yangon',
        starts_at: '2026-10-05T14:00:00+06:30',
      }),
    );
    const res = await w.preview(who.hnin, String(made.body.id), {
      starts_at: '2026-10-05T14:00:00+06:30',
      location_type: 1,
    });
    const body = previewBody(res);
    expect(body.proposed.transport_fee_amount).toBeNull();
    expect(body.proposed.total_amount).toBe(10000);
    expect(body.proposed.block_starts_at).toBe('2026-10-05T14:00:00+06:30');
    expect(body.proposed.block_ends_at).toBe('2026-10-05T14:30:00+06:30');
  });
});

describe('item and eligibility checks (P3-RULE-06 · D-BKG-19 · P2-RULE-10)', () => {
  it('Scenario: a service switched off since the booking does not block a time move — Shave keeps 3,000', async () => {
    const phyo = await w.phyo();
    await w.changes.serviceStatus(S.SHAVE, 0);
    const res = await w.preview(who.hnin, phyo, { starts_at: '2026-10-05T17:00:00+06:30' });
    const body = previewBody(res);
    expect(body.available).toBe(true);
    expect(body.proposed.items[1]?.unit_price_amount).toBe(3000);
  });

  it('Scenario: an inactive service cannot be added — available false, service_inactive', async () => {
    const su = await w.su();
    const [haircut] = await w.itemIds(su);
    await w.changes.serviceStatus(S.SHAVE, 0);
    const res = await w.preview(who.hnin, su, {
      starts_at: '2026-10-05T14:00:00+06:30',
      items: [{ booking_item_id: haircut, service_id: S.HAIRCUT }, { service_id: S.SHAVE }],
    });
    const body = previewBody(res);
    expect([body.available, body.unavailable_reason]).toStrictEqual([false, 'service_inactive']);
  });

  it('Scenario: an inactive kept item with a barber change answers its item code', async () => {
    const phyo = await w.phyo();
    await w.changes.serviceStatus(S.SHAVE, 0);
    const res = await w.preview(who.hnin, phyo, {
      booked_employee_id: E.E004,
      starts_at: '2026-10-05T17:00:00+06:30',
    });
    expect([previewBody(res).available, previewBody(res).unavailable_reason]).toStrictEqual([
      false,
      'service_inactive',
    ]);
  });

  it('Scenario: a barber of another branch — not_assigned_to_branch', async () => {
    const su = await w.su();
    const res = await w.preview(who.hnin, su, { booked_employee_id: E.E006 });
    expect([previewBody(res).available, previewBody(res).unavailable_reason]).toStrictEqual([
      false,
      'not_assigned_to_branch',
    ]);
  });

  it('Scenario: a person without eligibility — not_eligible', async () => {
    const su = await w.su();
    const res = await w.preview(who.kyawZin, su, { booked_employee_id: E.E002 });
    expect([previewBody(res).available, previewBody(res).unavailable_reason]).toStrictEqual([
      false,
      'not_eligible',
    ]);
  });
});

describe('items are matched by booking_item_id (RC-1 ★)', () => {
  it('Scenario: an item of another booking — 404 not_found', async () => {
    const su = await w.su();
    const phyo = await w.phyo();
    const [foreign] = await w.itemIds(su);
    const res = await w.preview(who.hnin, phyo, {
      starts_at: '2026-10-05T16:00:00+06:30',
      items: [{ booking_item_id: foreign, service_id: S.HAIRCUT }],
    });
    expect([res.status, res.body.code]).toStrictEqual([404, 'not_found']);
  });

  it('Scenario: the same item twice — 400 validation on items[1].booking_item_id', async () => {
    const phyo = await w.phyo();
    const [haircut] = await w.itemIds(phyo);
    const res = await w.preview(who.hnin, phyo, {
      items: [
        { booking_item_id: haircut, service_id: S.HAIRCUT },
        { booking_item_id: haircut, service_id: S.HAIRCUT },
      ],
    });
    expect([res.status, res.body.code, res.body.errors?.[0]?.field]).toStrictEqual([
      400,
      'validation',
      'items[1].booking_item_id',
    ]);
  });
});
