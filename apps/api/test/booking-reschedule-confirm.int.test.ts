import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { FIXTURE_IDS } from '@point/shared/testing';

import { DomainEvents } from '../src/common/events/domain-events.js';
import { PrismaService } from '../src/common/database/prisma.service.js';
import { uuidV7 } from '../src/common/http/uuid-v7.js';
import { B3 } from './helpers/booking-create.js';
import { E, S, type ChangeWorld, changeWorld, who } from './helpers/booking-change.js';
import { addPrice, priceBaseline } from './helpers/prices.js';

// add-booking-reschedule-cancel tasks 2.1 (P3.BKG.08), 2.2, 2.8 and 2.11 (tests first — money, permission, lock and
// date rules, CG-TEST-03): the confirm of the reschedule (P3-RULE-06 / 09 · D-BKG-12 · D-BKG-13 · API-IDEM-04 / 06 ·
// owner A2 · design D7 · D9 · D10). Clock: Monday 05/Oct/2026 10:00 AM MMT; BK-SU = Ma Su · Ko Aung · B3 · 2:00 PM ·
// Haircut 10,000 (Ko Aung's own price; the B3 branch price is 8,000); BK-PHYO = Ko Phyo · Ko Min · 4:00 PM ·
// Haircut 8,000 + Shave 3,000.
const { users } = FIXTURE_IDS;
let w: ChangeWorld;
let restorePrices: (() => Promise<void>) | undefined;
const events: { name: string; payload: Record<string, unknown>; rooms?: readonly string[] }[] = [];
beforeAll(async () => {
  w = await changeWorld();
  for (const name of ['booking.updated', 'booking.slot_released']) {
    w.s.app.get(DomainEvents).on(name, (event) => {
      events.push({ name: event.name, payload: { ...event.payload }, rooms: event.rooms });
    });
  }
}, 120_000);
afterEach(async () => {
  await restorePrices?.();
  restorePrices = undefined;
  events.length = 0;
  await w.reset();
});
afterAll(() => w.close());

const settle = () => new Promise((resolve) => setTimeout(resolve, 200));
const at = (time: string) => w.s.clock?.set(new Date(`2026-10-05T${time}+06:30`));

interface Confirmed {
  readonly id: string;
  readonly starts_at: string;
  readonly ends_at: string;
  readonly total_amount: number;
  readonly updated_at: string;
  readonly booked_employee: { id: string };
  readonly items: {
    id: string;
    sort_order: number;
    service: { id: string };
    unit_price_amount: number;
  }[];
  readonly warnings: unknown[];
}
const confirmed = (res: { body: unknown }): Confirmed => res.body as Confirmed;

const auditRows = (id: string) =>
  w.prisma.audit_events.findMany({
    where: { entity_id: id, action: 'booking.reschedule' },
    orderBy: { occurred_at: 'asc' },
  });

const forbidden = {
  status: 403,
  body: { code: 'forbidden', context: { required: 'booking.update' } },
};

describe('who may confirm a reschedule (P3.BKG.08 · P3-RULE-11)', () => {
  it('Scenario: the booked barber moves his own booking — 200, 3:00 – 3:30 PM, total 10,000', async () => {
    const su = await w.su();
    const res = await w.reschedule(who.aung, su, {});
    expect(res.status).toBe(200);
    const body = confirmed(res);
    expect([body.starts_at, body.ends_at, body.total_amount]).toStrictEqual([
      '2026-10-05T15:00:00+06:30',
      '2026-10-05T15:30:00+06:30',
      10000,
    ]);
  });

  it('Scenario: the barber hands it to another barber — 403, BK-SU keeps Ko Aung at 2:00 PM, nothing written', async () => {
    const su = await w.su();
    const before = await w.written();
    const res = await w.reschedule(who.aung, su, { booked_employee_id: E.E005 });
    expect({ status: res.status, body: res.body }).toMatchObject(forbidden);
    expect(await w.written()).toStrictEqual(before);
    const row = await w.prisma.bookings.findUniqueOrThrow({ where: { id: su } });
    expect([row.booked_employee_id, row.starts_at.toISOString()]).toStrictEqual([
      E.E004,
      '2026-10-05T07:30:00.000Z',
    ]);
  });

  it('Scenario: another barber and a Manager of another branch — 403', async () => {
    const su = await w.su();
    expect((await w.reschedule(who.min, su, {})).status).toBe(403);
    expect((await w.reschedule(who.zaw, su, {})).status).toBe(403);
    expect(await auditRows(su)).toHaveLength(0);
  });

  it('Scenario: the branch Manager gives it to Ko Min, then the Admin moves it back — both 200', async () => {
    const su = await w.su();
    const toMin = await w.reschedule(who.hnin, su, { booked_employee_id: E.E005 });
    expect(toMin.status).toBe(200);
    at('10:01:00');
    const back = await w.reschedule(who.kyawZin, su, { booked_employee_id: E.E004 });
    expect(back.status).toBe(200);
  });

  it('Scenario: an unknown booking — 404 not_found', async () => {
    const res = await w.postAs(who.hnin, `/v1/bookings/${uuidV7(Date.now())}/reschedule`, {
      starts_at: '2026-10-05T15:00:00+06:30',
      expected_updated_at: '2026-10-05T09:30:00.000+06:30',
    });
    expect([res.status, res.body.code]).toStrictEqual([404, 'not_found']);
  });
});

describe('only a BOOKED booking, and the stale-edit check (P3-RULE-09 · API-IDEM-04)', () => {
  it('Scenario: a cancelled booking cannot be moved back — 409 invalid_transition, status stays 0', async () => {
    const su = await w.su();
    const reason = await w.prisma.booking_cancel_reasons.findFirstOrThrow({
      where: { archived_at: null },
    });
    await w.prisma.bookings.update({
      where: { id: su },
      data: {
        status: 0,
        cancelled_at: new Date('2026-10-05T10:00:00+06:30'),
        cancel_reason_id: reason.id,
        cancelled_by_actor: 3,
      },
    });
    at('10:05:00');
    const res = await w.reschedule(who.hnin, su, {});
    expect([res.status, res.body.code]).toStrictEqual([409, 'invalid_transition']);
    const row = await w.prisma.bookings.findUniqueOrThrow({ where: { id: su } });
    expect(row.status).toBe(0);
    expect(await auditRows(su)).toHaveLength(0);
  });

  it('Scenario: a started booking — 409 invalid_transition', async () => {
    const phyo = await w.phyo();
    await w.prisma.bookings.update({ where: { id: phyo }, data: { status: 2 } });
    const res = await w.reschedule(who.hnin, phyo, { starts_at: '2026-10-05T17:00:00+06:30' });
    expect([res.status, res.body.code]).toStrictEqual([409, 'invalid_transition']);
  });

  it('Scenario: someone changed the booking in between — 409 conflict, BK-SU stays at 2:00 PM', async () => {
    const su = await w.su();
    const stamp = await w.stamp(su);
    at('10:01:00');
    const rename = await w.patch(who.aung, `/bookings/${su}`, {
      customer_name: 'Ma Su (mum)',
      expected_updated_at: stamp,
    });
    expect(rename.status).toBe(200);
    at('10:02:00');
    const res = await w.reschedule(who.hnin, su, { expected_updated_at: stamp });
    expect([res.status, res.body.code]).toStrictEqual([409, 'conflict']);
    const row = await w.prisma.bookings.findUniqueOrThrow({ where: { id: su } });
    expect(row.starts_at.toISOString()).toBe('2026-10-05T07:30:00.000Z');
  });

  it('Scenario: a retry after a lost reply — 409 conflict, moved once, one audit row', async () => {
    const su = await w.su();
    const stamp = await w.stamp(su);
    at('10:01:00');
    expect((await w.reschedule(who.hnin, su, { expected_updated_at: stamp })).status).toBe(200);
    at('10:02:00');
    const again = await w.reschedule(who.hnin, su, { expected_updated_at: stamp });
    expect([again.status, again.body.code]).toStrictEqual([409, 'conflict']);
    expect(await auditRows(su)).toHaveLength(1);
  });
});

describe('the price the screen showed is re-checked (D-BKG-12 · API-ERR-01)', () => {
  it('Scenario: a same-day price row arrives between preview and confirm — 409 price_changed with the fresh preview', async () => {
    const su = await w.su();
    const prisma = w.s.app.get(PrismaService);
    const preview = await w.preview(who.hnin, su, { booked_employee_id: E.E005 });
    expect(preview.body.price_change.new_total_amount).toBe(8000);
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
      data: { effective_to: new Date('2026-10-04T00:00:00Z') },
    });
    await addPrice(prisma, { service_id: S.HAIRCUT, amount: 8500n, from: '2026-10-05' });
    const res = await w.reschedule(who.hnin, su, {
      booked_employee_id: E.E005,
      expected_total_amount: 8000,
    });
    expect([res.status, res.body.code]).toStrictEqual([409, 'price_changed']);
    expect(res.body.context.preview.price_change.new_total_amount).toBe(8500);
    const row = await w.prisma.bookings.findUniqueOrThrow({ where: { id: su } });
    expect(row.booked_employee_id).toBe(E.E004);
    expect(await auditRows(su)).toHaveLength(0);
  });

  it('Scenario: the expected total matches — 200 with total_amount 8,000 and warnings []', async () => {
    const su = await w.su();
    const res = await w.reschedule(who.hnin, su, {
      booked_employee_id: E.E005,
      expected_total_amount: 8000,
    });
    expect(res.status).toBe(200);
    const body = confirmed(res);
    expect([body.total_amount, body.booked_employee.id, body.warnings]).toStrictEqual([
      8000,
      E.E005,
      [],
    ]);
  });
});

describe('the item rows (owner A2 · D-DAT-05)', () => {
  it('Scenario: a removed row is deleted, the kept one keeps its id and sort_order 1', async () => {
    const phyo = await w.phyo();
    const [haircut, shave] = await w.itemIds(phyo);
    const res = await w.reschedule(who.hnin, phyo, {
      starts_at: '2026-10-05T16:00:00+06:30',
      items: [{ booking_item_id: haircut, service_id: S.HAIRCUT }],
    });
    expect(res.status).toBe(200);
    expect(confirmed(res).total_amount).toBe(8000);
    const rows = await w.prisma.booking_items.findMany({ where: { booking_id: phyo } });
    expect(rows.map((row) => [row.id, row.sort_order])).toStrictEqual([[haircut, 1]]);
    expect(rows.some((row) => row.id === shave)).toBe(false);
  });

  it('Scenario: swapping two items — 200 with Shave 1 and Haircut 2 (no unique-index error)', async () => {
    const phyo = await w.phyo();
    const [haircut, shave] = await w.itemIds(phyo);
    const res = await w.reschedule(who.hnin, phyo, {
      starts_at: '2026-10-05T16:00:00+06:30',
      items: [
        { booking_item_id: shave, service_id: S.SHAVE },
        { booking_item_id: haircut, service_id: S.HAIRCUT },
      ],
    });
    expect(res.status).toBe(200);
    expect(confirmed(res).items.map((item) => [item.id, item.sort_order])).toStrictEqual([
      [shave, 1],
      [haircut, 2],
    ]);
  });

  it('Scenario: Shave added to BK-SU — a new row 3,000, the kept Haircut stays 10,000, total 13,000', async () => {
    const su = await w.su();
    const [haircut] = await w.itemIds(su);
    const res = await w.reschedule(who.hnin, su, {
      items: [{ booking_item_id: haircut, service_id: S.HAIRCUT }, { service_id: S.SHAVE }],
    });
    expect(res.status).toBe(200);
    const body = confirmed(res);
    expect(body.total_amount).toBe(13000);
    expect(body.items.map((item) => [item.service.id, item.unit_price_amount])).toStrictEqual([
      [S.HAIRCUT, 10000],
      [S.SHAVE, 3000],
    ]);
  });
});

describe('a reschedule that changes nothing (API-IDEM-04)', () => {
  it('Scenario: confirm without a change — 200, the same updated_at, no audit row, no event', async () => {
    const su = await w.su();
    const stamp = await w.stamp(su);
    at('10:01:00');
    const res = await w.reschedule(who.hnin, su, {
      starts_at: '2026-10-05T14:00:00+06:30',
      expected_updated_at: stamp,
    });
    expect(res.status).toBe(200);
    expect(confirmed(res).updated_at).toBe(stamp);
    expect(await auditRows(su)).toHaveLength(0);
    await settle();
    expect(events).toStrictEqual([]);
  });
});

describe('audit, release and event (P3-RULE-13 · API-AUD-01 · design D9 · D10)', () => {
  it('Scenario: the removed Shave is in the before-image of one booking.reschedule row with branch B3', async () => {
    const phyo = await w.phyo();
    const [haircut] = await w.itemIds(phyo);
    at('10:01:00');
    await w.reschedule(who.hnin, phyo, {
      starts_at: '2026-10-05T16:00:00+06:30',
      items: [{ booking_item_id: haircut, service_id: S.HAIRCUT }],
    });
    const rows = await auditRows(phyo);
    expect(rows).toHaveLength(1);
    const [row] = rows;
    expect(row?.branch_id).toBe(B3);
    const items = (side: unknown): number[] =>
      (side as { items: { unit_price_amount: number }[] }).items.map(
        (item) => item.unit_price_amount,
      );
    expect(items(row?.before_data)).toStrictEqual([8000, 3000]);
    expect(items(row?.after_data)).toStrictEqual([8000]);
  });

  it('Scenario: a move to 3:00 PM releases the old 2:00 – 2:30 PM block once, and booking.updated names the old barber and time', async () => {
    const su = await w.su();
    at('10:01:00');
    await w.reschedule(who.hnin, su, { booked_employee_id: E.E005 });
    await settle();
    const released = events.filter((event) => event.name === 'booking.slot_released');
    expect(released).toHaveLength(1);
    expect(released[0]?.payload).toStrictEqual({
      branch_id: B3,
      employee_id: E.E004,
      block: { starts_at: '2026-10-05T14:00:00+06:30', ends_at: '2026-10-05T14:30:00+06:30' },
    });
    const [updated] = events.filter((event) => event.name === 'booking.updated');
    expect(updated?.payload).toMatchObject({
      booking_id: su,
      booked_employee_id: E.E005,
      starts_at: '2026-10-05T15:00:00+06:30',
      previous_employee_id: E.E004,
      previous_starts_at: '2026-10-05T14:00:00+06:30',
    });
    expect(Object.keys(updated?.payload ?? {}).filter((key) => key.endsWith('_amount'))).toEqual(
      [],
    );
    expect([...(updated?.rooms ?? [])].sort()).toStrictEqual(
      [`branch:${B3}`, `user:${users.E004}`, `user:${users.E005}`].sort(),
    );
  });

  it('Scenario: a refused move writes nothing and raises nothing — Ko Min at 4:00 PM is 409 slot_taken', async () => {
    const su = await w.su();
    await w.phyo();
    const before = await w.written();
    const res = await w.reschedule(who.hnin, su, {
      booked_employee_id: E.E005,
      starts_at: '2026-10-05T16:00:00+06:30',
    });
    expect([res.status, res.body.code]).toStrictEqual([409, 'slot_taken']);
    expect(await w.written()).toStrictEqual(before);
    await settle();
    expect(events).toStrictEqual([]);
  });
});
