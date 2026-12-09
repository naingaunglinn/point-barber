import { BookingStatus, publicReschedulePreviewSchema, toMmtIsoMillis } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { DomainEvents } from '../src/common/events/domain-events.js';
import { B3, T2, T3 } from './helpers/booking-create.js';
import { type ManageWorld, manageWorld } from './helpers/public-manage.js';

// add-public-booking-manage tasks 2.6 · 2.7 (tests first — money, state and date-boundary rules, CG-TEST-03) — P3.PUB.11: the
// link reschedules its booking with #38's pricing, under the row lock and the cutoff, and keeps working (P3-RULE-06 /
// 09 / 10 · D-BKG-03 · D-BKG-12 · D-BKG-15 · D-BKG-23 · owner #8 · API-AUD-01 · API-RT-02). BK-HLA = Ma Hla · B3 · Ko Min · Shop ·
// 05/Oct/2026 3:00 – 3:30 PM · Haircut 8,000 · token T2; BK-SU = Ma Su · Ko Aung · 2:00 – 2:30 PM · Haircut 10,000. Monday
// 05/Oct/2026, 10:00 AM MMT unless a scenario moves the clock.
const { employees, services } = FIXTURE_IDS;
let w: ManageWorld;
const events: { name: string; payload: Record<string, unknown>; rooms?: readonly string[] }[] = [];
beforeAll(async () => {
  w = await manageWorld();
  for (const name of ['booking.updated', 'booking.slot_released']) {
    w.s.app.get(DomainEvents).on(name, (event) => {
      events.push({ name: event.name, payload: { ...event.payload }, rooms: event.rooms });
    });
  }
}, 120_000);
afterEach(async () => {
  events.length = 0;
  await w.reset();
});
afterAll(() => w.close());

const settle = () => new Promise((resolve) => setTimeout(resolve, 200));
const FOUR = '2026-10-05T16:00:00+06:30';
const auditRows = (id: string) =>
  w.prisma.audit_events.findMany({ where: { entity_id: id, action: 'booking.reschedule' } });

/** The body of a reschedule with the total and the `updated_at` the page read. */
async function change(
  total: number,
  body: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  return { expected_total_amount: total, expected_updated_at: await w.stamp(T2), ...body };
}

describe('add-public-booking-manage · booking · The link reschedules its booking with #38’s pricing and keeps working', () => {
  it('Scenario: A later time, same price — 4:00 PM with 8,000: 200, the deadline moves to 2:00 PM, the same link shows it', async () => {
    await w.bkHla();
    const res = await w.reschedule(T2, await change(8_000, { starts_at: FOUR }));
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toMatchObject({
      starts_at: '2026-10-05T16:00:00+06:30',
      total_amount: 8_000,
      change_deadline_at: '2026-10-05T14:00:00+06:30',
    });
    const again = await w.read(T2);
    expect(again.body).toMatchObject({ starts_at: '2026-10-05T16:00:00+06:30', can_change: true });
  });

  it('Scenario: Another barber, new price — Ko Aung at 4:00 PM with 8,000 is 409 price_changed (10,000), with 10,000 it is 200', async () => {
    await w.bkHla();
    const wrong = await w.reschedule(
      T2,
      await change(8_000, { starts_at: FOUR, employee_id: employees.E004 }),
    );
    expect([wrong.status, wrong.body.code]).toStrictEqual([409, 'price_changed']);
    expect(wrong.body.context.preview.price_change.new_total_amount).toBe(10_000);
    expect(publicReschedulePreviewSchema.safeParse(wrong.body.context.preview).success).toBe(true);
    const stamp = await w.stamp(T2);
    const right = await w.reschedule(T2, {
      starts_at: FOUR,
      employee_id: employees.E004,
      expected_total_amount: 10_000,
      expected_updated_at: stamp,
    });
    expect(right.status).toBe(200);
    expect(right.body.employee.name_en).toBe('Ko Aung');
    expect(right.body.total_amount).toBe(10_000);
  });

  it('Scenario: A service added — Haircut kept and Shave at 3:00 PM with 11,000 (8,000 + 3,000): 200, ends at 3:45 PM', async () => {
    const [haircut] = await w.bkHla().then((id) => w.itemIds(id));
    const res = await w.reschedule(
      T2,
      await change(11_000, {
        starts_at: '2026-10-05T15:00:00+06:30',
        items: [
          { booking_item_id: haircut, service_id: services.HAIRCUT },
          { service_id: services.SHAVE },
        ],
      }),
    );
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ total_amount: 11_000, ends_at: '2026-10-05T15:45:00+06:30' });
    expect(res.body.items).toHaveLength(2);
  });

  it('Scenario: Six services — 422 too_many_services and nothing changes', async () => {
    await w.bkHla();
    const items = Array.from({ length: 6 }, () => ({ service_id: services.HAIRCUT }));
    const res = await w.reschedule(T2, await change(48_000, { starts_at: FOUR, items }));
    expect([res.status, res.body.code]).toStrictEqual([422, 'too_many_services']);
    expect((await w.read(T2)).body.starts_at).toBe('2026-10-05T15:00:00+06:30');
  });

  it('Scenario: Staff changed it meanwhile — Ma Hnin moved BK-HLA to 3:30 PM and the old updated_at is 409 conflict', async () => {
    const id = await w.bkHla();
    const old = await w.stamp(T2);
    w.clockAt('10:05:00');
    const row = await w.prisma.bookings.findUniqueOrThrow({ where: { id } });
    const { cookie } = await w.s.signIn('E002');
    const moved = await w.s.http
      .post(`/api/v1/bookings/${id}/reschedule`)
      .set('Cookie', cookie)
      .send({
        starts_at: '2026-10-05T15:30:00+06:30',
        expected_updated_at: toMmtIsoMillis(row.updated_at),
      });
    expect(moved.status).toBe(200);
    const res = await w.reschedule(T2, {
      starts_at: FOUR,
      expected_total_amount: 8_000,
      expected_updated_at: old,
    });
    expect([res.status, res.body.code]).toStrictEqual([409, 'conflict']);
    expect((await w.read(T2)).body.starts_at).toBe('2026-10-05T15:30:00+06:30');
  });

  it('Scenario: The total is missing — 400 validation naming expected_total_amount', async () => {
    await w.bkHla();
    const res = await w.reschedule(T2, { starts_at: FOUR });
    expect([res.status, res.body.code]).toStrictEqual([400, 'validation']);
    expect(JSON.stringify(res.body.errors)).toContain('expected_total_amount');
  });

  it('Scenario: A time not offered — Ko Aung at 2:15 PM with BK-SU at 2:00 – 2:30 PM is 409 slot_taken', async () => {
    await w.bkHla();
    await w.bkSu();
    const res = await w.reschedule(
      T2,
      await change(10_000, { starts_at: '2026-10-05T14:15:00+06:30', employee_id: employees.E004 }),
    );
    expect([res.status, res.body.code]).toStrictEqual([409, 'slot_taken']);
  });

  it('Scenario: Five reschedules in a row — each answers 200 (no limit per booking, owner MG-B)', async () => {
    await w.bkHla();
    for (const time of ['15:15', '15:30', '15:45', '16:00', '16:15']) {
      const res = await w.reschedule(
        T2,
        await change(8_000, { starts_at: `2026-10-05T${time}:00+06:30` }),
      );
      expect([time, res.status]).toStrictEqual([time, 200]);
    }
  });
});

describe('add-public-booking-manage · booking · Changes through the link stop at the cutoff, under the row lock', () => {
  it('Scenario: One second before — 12:59:59 PM reschedules to 4:00 PM: 200', async () => {
    await w.bkHla();
    const body = await change(8_000, { starts_at: FOUR });
    w.clockAt('12:59:59');
    expect((await w.reschedule(T2, body)).status).toBe(200);
  });

  it('Scenario: At the deadline — 1:00:00 PM is 422 change_cutoff_passed and the booking is unchanged', async () => {
    const id = await w.bkHla();
    const body = await change(8_000, { starts_at: FOUR });
    const before = await w.prisma.bookings.findUniqueOrThrow({ where: { id } });
    w.clockAt('13:00:00');
    const res = await w.reschedule(T2, body);
    expect([res.status, res.body.code]).toStrictEqual([422, 'change_cutoff_passed']);
    const after = await w.prisma.bookings.findUniqueOrThrow({ where: { id } });
    expect([after.starts_at, after.updated_at]).toStrictEqual([
      before.starts_at,
      before.updated_at,
    ]);
    expect(await auditRows(id)).toHaveLength(0);
  });

  it('Scenario: The state comes first — a STARTED booking after the cutoff is 409 invalid_transition and changes nothing', async () => {
    const id = await w.stored(T3, { status: BookingStatus.STARTED });
    w.clockAt('15:02:00');
    const res = await w.reschedule(T3, { starts_at: FOUR, expected_total_amount: 8_000 });
    expect([res.status, res.body.code]).toStrictEqual([409, 'invalid_transition']);
    expect((await w.prisma.bookings.findUniqueOrThrow({ where: { id } })).status).toBe(
      BookingStatus.STARTED,
    );
  });

  it('Scenario: Staff after the cutoff are not limited — Ma Hnin reschedules BK-HLA at 2:00 PM: 200 (P3.BKG.08)', async () => {
    const id = await w.bkHla();
    w.clockAt('14:00:00');
    const row = await w.prisma.bookings.findUniqueOrThrow({ where: { id } });
    const { cookie } = await w.s.signIn('E002');
    const res = await w.s.http
      .post(`/api/v1/bookings/${id}/reschedule`)
      .set('Cookie', cookie)
      .send({
        starts_at: '2026-10-05T15:30:00+06:30',
        expected_updated_at: toMmtIsoMillis(row.updated_at),
      });
    expect(res.status).toBe(200);
  });
});

describe('add-public-booking-manage · booking · A change through the link is announced, notified and audited like a staff change', () => {
  it('Scenario: Ma Hla moves to Ko Aung — one booking.updated with previous_employee_id = Ko Min, one audit row with no actor', async () => {
    const id = await w.bkHla();
    events.length = 0;
    await w.reschedule(T2, await change(10_000, { starts_at: FOUR, employee_id: employees.E004 }));
    await settle();
    const updated = events.filter((event) => event.name === 'booking.updated');
    expect(updated).toHaveLength(1);
    expect(updated[0]?.payload).toMatchObject({
      booking_id: id,
      branch_id: B3,
      previous_employee_id: employees.E005,
      actor_user_id: null,
    });
    const rows = await auditRows(id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ actor_user_id: null, branch_id: B3 });
  });

  it('Scenario: No row holds the token and no event holds a name — the audit rows and the event data are ids and status only', async () => {
    const id = await w.bkHla();
    await w.reschedule(T2, await change(8_000, { starts_at: FOUR }));
    await settle();
    expect(JSON.stringify(await auditRows(id))).not.toContain(T2);
    const text = JSON.stringify(events);
    for (const secret of ['Ma Hla', '09 4600 3344', T2]) expect(text).not.toContain(secret);
  });

  // The notification mappings `booking.rescheduled` come from row 38 part A4 (#425, open): until it is on main, these two
  // cases cannot be written against the notifier and stay as todos (proposal reading 5 · D-BKG-15).
  it.todo(
    'Scenario: Ma Hla moves to Ko Aung — Ko Min and Ko Aung each have one booking.rescheduled notification (#425)',
  );
  it.todo(
    'Scenario: Five reschedules in a row — Ko Min has five booking.rescheduled notifications (#425)',
  );
});
