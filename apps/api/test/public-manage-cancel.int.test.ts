import { BookingStatus } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { DomainEvents } from '../src/common/events/domain-events.js';
import { B3, T2, T3 } from './helpers/booking-create.js';
import { type ManageWorld, manageWorld } from './helpers/public-manage.js';

// add-public-booking-manage tasks 2.7 · 2.8 (tests first — state, permission and date-boundary rules, CG-TEST-03) — P3.PUB.12:
// the link cancels its booking with one of the shop's reasons, never the no-show reason, and keeps showing it (P3-RULE-07 ·
// P3-RULE-09 · P3-RULE-10 · D-BKG-14 · D-BKG-16 · API-AUD-01 · API-RT-02). BK-HLA = Ma Hla · B3 · Ko Min · Shop · 05/Oct/2026
// 3:00 – 3:30 PM · Haircut 8,000 · token T2. Monday 05/Oct/2026, 10:00 AM MMT unless a scenario moves the clock.
const { employees, services } = FIXTURE_IDS;
let w: ManageWorld;
const events: { name: string; payload: Record<string, unknown>; rooms?: readonly string[] }[] = [];
beforeAll(async () => {
  w = await manageWorld();
  for (const name of ['booking.cancelled', 'booking.slot_released']) {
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
const auditRows = (id: string) =>
  w.prisma.audit_events.findMany({ where: { entity_id: id, action: 'booking.cancel' } });
const statusOf = async (id: string) =>
  (await w.prisma.bookings.findUniqueOrThrow({ where: { id } })).status;

describe('add-public-booking-manage · booking · The link cancels its booking with one of the shop’s reasons', () => {
  it('Scenario: The customer changes plans — 11:00 AM: 200, status 0, the cancel block, and Ko Min’s 3:00 PM is offered again by P3.PUB.03', async () => {
    await w.bkHla();
    w.clockAt('11:00:00');
    const res = await w.cancel(T2, { reason_id: await w.reasonId('Customer wants to change') });
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.status).toBe(0);
    expect(res.body.cancelled).toMatchObject({
      at: '2026-10-05T11:00:00+06:30',
      actor: 1,
      reason_name_en: 'Customer wants to change',
    });
    const offered = await w.s.http.get(
      `/api/v1/public/booking/availability/slots?branch=B3&item=${services.HAIRCUT}&date=2026-10-05&employee_id=${employees.E005}`,
    );
    expect(offered.body.slots.map((slot: { starts_at: string }) => slot.starts_at)).toContain(
      '2026-10-05T15:00:00+06:30',
    );
  });

  it('Scenario: Other needs a note — without one 400 reason_required, with "Going out of town" 200', async () => {
    await w.bkHla();
    const other = await w.reasonId('Other');
    const first = await w.cancel(T2, { reason_id: other });
    expect([first.status, first.body.code]).toStrictEqual([400, 'reason_required']);
    const second = await w.cancel(T2, { reason_id: other, note: 'Going out of town' });
    expect(second.status).toBe(200);
  });

  it('Scenario: The note at its limit — 1,000 characters is 200, 1,001 is 400 validation naming note', async () => {
    await w.bkHla();
    const other = await w.reasonId('Other');
    const long = await w.cancel(T2, { reason_id: other, note: 'n'.repeat(1_001) });
    expect([long.status, long.body.code]).toStrictEqual([400, 'validation']);
    expect(JSON.stringify(long.body.errors)).toContain('note');
    const ok = await w.cancel(T2, { reason_id: other, note: 'n'.repeat(1_000) });
    expect(ok.status).toBe(200);
  });

  it('Scenario: The no-show reason — 422 reason_not_allowed and the booking stays BOOKED', async () => {
    const id = await w.bkHla();
    const res = await w.cancel(T2, { reason_id: await w.reasonId('Customer no-show') });
    expect([res.status, res.body.code]).toStrictEqual([422, 'reason_not_allowed']);
    expect(await statusOf(id)).toBe(BookingStatus.BOOKED);
  });

  it('Scenario: Still readable — the cancelled BK-HLA is read with T2 the next day: status 0, can_change false', async () => {
    await w.bkHla();
    await w.cancel(T2, { reason_id: await w.reasonId('Customer wants to change') });
    w.s.clock?.set(new Date('2026-10-06T10:00:00+06:30'));
    const res = await w.read(T2);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 0, can_change: false });
  });
});

describe('add-public-booking-manage · booking · A booking that is no longer BOOKED cannot be cancelled again, and the cutoff stops the link', () => {
  it('Scenario: Cancelled twice — the second cancel is 409 invalid_transition', async () => {
    await w.bkHla();
    const reason = await w.reasonId('Customer wants to change');
    expect((await w.cancel(T2, { reason_id: reason })).status).toBe(200);
    const again = await w.cancel(T2, { reason_id: reason });
    expect([again.status, again.body.code]).toStrictEqual([409, 'invalid_transition']);
  });

  it('Scenario: Already started — Ko Min started BK-HLA: 409 invalid_transition and the booking stays STARTED', async () => {
    const id = await w.stored(T3, { status: BookingStatus.STARTED });
    w.clockAt('15:02:00');
    const res = await w.cancel(T3, { reason_id: await w.reasonId('Customer wants to change') });
    expect([res.status, res.body.code]).toStrictEqual([409, 'invalid_transition']);
    expect(await statusOf(id)).toBe(BookingStatus.STARTED);
  });

  it('Scenario: One second before — BK-HLA (3:00 PM) at 12:59:59 PM is cancelled: 200', async () => {
    await w.bkHla();
    w.clockAt('12:59:59');
    expect(
      (await w.cancel(T2, { reason_id: await w.reasonId('Customer wants to change') })).status,
    ).toBe(200);
  });

  it('Scenario: At the deadline — 1:00:00 PM is 422 change_cutoff_passed and the booking stays BOOKED, with no audit row', async () => {
    const id = await w.bkHla();
    w.clockAt('13:00:00');
    const res = await w.cancel(T2, { reason_id: await w.reasonId('Customer wants to change') });
    expect([res.status, res.body.code]).toStrictEqual([422, 'change_cutoff_passed']);
    expect(await statusOf(id)).toBe(BookingStatus.BOOKED);
    expect(await auditRows(id)).toHaveLength(0);
  });

  it('Scenario: Another cutoff — 30 minutes: 2:29 PM cancels (200)', async () => {
    await w.bkHla();
    await w.setCutoff(30);
    w.clockAt('14:29:00');
    expect(
      (await w.cancel(T2, { reason_id: await w.reasonId('Customer wants to change') })).status,
    ).toBe(200);
  });

  it('Scenario: An unknown link — 404 not_found', async () => {
    const res = await w.cancel('Z'.repeat(43), { reason_id: await w.reasonId('Other'), note: 'x' });
    expect([res.status, res.body.code]).toStrictEqual([404, 'not_found']);
  });
});

describe('add-public-booking-manage · booking · A cancel through the link is announced and audited with no actor', () => {
  it('Scenario: Ma Hla cancels — booking.cancelled with cancelled_by_actor 1 and no name, one booking.cancel row with no actor', async () => {
    const id = await w.bkHla();
    events.length = 0;
    w.clockAt('11:00:00');
    await w.cancel(T2, { reason_id: await w.reasonId('Other'), note: 'Going out of town' });
    await settle();
    const cancelled = events.filter((event) => event.name === 'booking.cancelled');
    expect(cancelled).toHaveLength(1);
    expect(cancelled[0]?.payload).toMatchObject({
      booking_id: id,
      branch_id: B3,
      cancelled_by_actor: 1,
      actor_user_id: null,
    });
    const text = JSON.stringify(events);
    for (const secret of ['Ma Hla', 'Going out of town', T2]) expect(text).not.toContain(secret);
    const rows = await auditRows(id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ actor_user_id: null, branch_id: B3 });
    expect(JSON.stringify(rows)).not.toContain(T2);
  });

  // The notification mapping `booking.cancelled` comes from row 38 part A4 (#425, open): until it is on main this case
  // cannot be written against the notifier and stays a todo (proposal reading 5 · D-BKG-15).
  it.todo('Scenario: Ma Hla cancels — Ko Min has one booking.cancelled notification (#425)');
});
