import { branchRoom, userRoom } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { TransactionRunner } from '../src/common/database/transaction-runner.js';
import { DomainEvents } from '../src/common/events/domain-events.js';
import { InMemoryRealtimePublisher, RealtimePublisher } from '../src/modules/platform/index.js';
import { NotificationTypesSync } from '../src/modules/platform/notifications/notification-types-sync.js';
import { bookingCancelledEvent } from '../src/modules/booking/bookings/booking-events.js';
import { E, type ChangeWorld, changeWorld, who } from './helpers/booking-change.js';
import { B3 } from './helpers/booking-create.js';

// add-booking-reschedule-cancel tasks 5.2 and 5.3 (part A4 — RC-2 ★; tests first): `BookingNotifier` turns a committed
// reschedule into `booking.rescheduled` and a committed cancel into `booking.cancelled` for the booked barber's user,
// minus the actor (P3-RULE-12 · D-BKG-15 · P8-RULE-02), and #6's bridge delivers `booking.updated` / `booking.cancelled`
// to the rooms the event names (API-RT-01 / 02 / 03 · ADR-008). Clock: Monday 05/Oct/2026 10:00 AM MMT; BK-SU = Ma Su ·
// Ko Aung · B3 · 2:00 PM; Ma Hnin manages B3.
const { users } = FIXTURE_IDS;
let w: ChangeWorld;
let publisher: InMemoryRealtimePublisher;

beforeAll(async () => {
  w = await changeWorld();
  await w.s.app.get(TransactionRunner).run((tx) => w.s.app.get(NotificationTypesSync).run(tx));
  const bound = w.s.app.get(RealtimePublisher);
  if (!(bound instanceof InMemoryRealtimePublisher)) throw new Error('expected the in-memory fake');
  publisher = bound;
}, 120_000);
afterEach(async () => {
  vi.restoreAllMocks();
  publisher.clear();
  // hard-delete: CG-TEST-09 — each scenario starts with no notification rows
  await w.prisma.notifications.deleteMany();
  await w.reset();
});
afterAll(() => w.close());

/** The handlers run as background tasks after the commit: give them a moment, and wait for the rows to be quiet. */
const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 600));
const reason = async (nameEn: string): Promise<string> =>
  (await w.prisma.booking_cancel_reasons.findFirstOrThrow({ where: { name_en: nameEn } })).id;
const cancel = (person: Parameters<ChangeWorld['postAs']>[0], id: string, nameEn: string) =>
  reason(nameEn).then((reasonId) =>
    w.postAs(person, `/v1/bookings/${id}/cancel`, { reason_id: reasonId }),
  );
const rows = (userId: string, code: string) =>
  w.prisma.notifications.findMany({
    where: { user_id: userId, notification_types: { code } },
    include: { notification_types: true },
  });
// The create of BK-SU / BK-PHYO in the setup raises its own `booking.new` for the booked barber: only the rows of this
// change's two types count here.
const changeRows = () =>
  w.prisma.notifications.count({
    where: { notification_types: { code: { in: ['booking.rescheduled', 'booking.cancelled'] } } },
  });
const countOf = async (userId: string, code: string) => (await rows(userId, code)).length;

describe('a reschedule notifies the booked barber, never the one who moved it (P3-RULE-12 · D-BKG-15)', () => {
  it('Scenario: Ma Hnin moves BK-SU to 3:00 PM — Ko Aung has one booking.rescheduled, Ma Hnin and Ko Min none', async () => {
    const su = await w.su();
    expect((await w.reschedule(who.hnin, su, {})).status).toBe(200);
    await settled();
    const [row, ...others] = await rows(users.E004, 'booking.rescheduled');
    expect(others).toHaveLength(0);
    expect(row?.link_path).toBe(`/bookings/${su}`);
    expect(row?.branch_id).toBe(B3);
    expect(row?.payload).toStrictEqual({
      customer_name: 'Ma Su',
      starts_at: '2026-10-05T15:00:00+06:30',
      previous_starts_at: '2026-10-05T14:00:00+06:30',
    });
    expect(await countOf(users.E002, 'booking.rescheduled')).toBe(0);
    expect(await countOf(users.E005, 'booking.rescheduled')).toBe(0);
  });

  it('Scenario: Ma Hnin gives BK-SU to Ko Min — Ko Aung (it left him) and Ko Min (it came to him) each have one', async () => {
    const su = await w.su();
    expect((await w.reschedule(who.hnin, su, { booked_employee_id: E.E005 })).status).toBe(200);
    await settled();
    expect(await countOf(users.E004, 'booking.rescheduled')).toBe(1);
    expect(await countOf(users.E005, 'booking.rescheduled')).toBe(1);
    expect(await countOf(users.E002, 'booking.rescheduled')).toBe(0);
  });

  it('Scenario: Ko Aung moves his own booking — no row for him, none for anybody else', async () => {
    const su = await w.su();
    expect((await w.reschedule(who.aung, su, {})).status).toBe(200);
    await settled();
    expect(await changeRows()).toBe(0);
  });

  it('Scenario: a refused move (409 slot_taken) rolls back — no notification and no event', async () => {
    const su = await w.su();
    const phyo = await w.phyo();
    const res = await w.reschedule(who.hnin, su, {
      booked_employee_id: E.E005,
      starts_at: '2026-10-05T16:00:00+06:30',
    });
    expect(res.status).toBe(409);
    await settled();
    expect(await changeRows()).toBe(0);
    expect(publisher.messages.filter((m) => m.envelope.event === 'booking.updated')).toHaveLength(
      0,
    );
    expect(phyo).not.toBe(su);
  });

  it('Scenario: an edit of the details (no previous time) notifies nobody', async () => {
    const su = await w.su();
    const read = await w.getAs(who.hnin, `/v1/bookings/${su}`);
    const res = await w.patch(who.hnin, `/bookings/${su}`, {
      customer_name: 'Ma Su’s son',
      expected_updated_at: (read.body as { updated_at: string }).updated_at,
    });
    expect(res.status).toBe(200);
    await settled();
    expect(await changeRows()).toBe(0);
  });
});

describe('a cancel notifies the booked barber, never the one who cancelled it (P3-RULE-12 · D-BKG-15)', () => {
  it("Scenario: Ma Hnin cancels BK-SU — Ko Aung has one booking.cancelled with actor 2 and the booking's time", async () => {
    const su = await w.su();
    expect((await cancel(who.hnin, su, 'Customer wants to change')).status).toBe(200);
    await settled();
    const [row, ...others] = await rows(users.E004, 'booking.cancelled');
    expect(others).toHaveLength(0);
    expect(row?.link_path).toBe(`/bookings/${su}`);
    expect(row?.payload).toStrictEqual({
      customer_name: 'Ma Su',
      starts_at: '2026-10-05T14:00:00+06:30',
      cancelled_by_actor: 2,
    });
    expect(await countOf(users.E002, 'booking.cancelled')).toBe(0);
  });

  it('Scenario: Ko Aung cancels his own booking — nobody is notified', async () => {
    const su = await w.su();
    expect((await cancel(who.aung, su, 'Customer wants to change')).status).toBe(200);
    await settled();
    expect(await changeRows()).toBe(0);
  });

  it('Scenario: a cancel the Manager is refused (409 on a cancelled booking) adds no second row', async () => {
    const su = await w.su();
    expect((await cancel(who.hnin, su, 'Customer wants to change')).status).toBe(200);
    expect((await cancel(who.hnin, su, 'Customer wants to change')).status).toBe(409);
    await settled();
    expect(await countOf(users.E004, 'booking.cancelled')).toBe(1);
  });

  it('Scenario: #39 auto-cancel (no actor user) reaches the booked barber', async () => {
    const su = await w.su();
    await w.s.app.get(TransactionRunner).run(() => {
      w.s.app
        .get(DomainEvents)
        .collect(
          bookingCancelledEvent(
            { id: su, branch_id: B3, starts_at: new Date('2026-10-05T14:00:00+06:30') },
            { actor: 3, reason_system_code: 1 },
            null,
            users.E004,
          ),
        );
      return Promise.resolve();
    });
    await settled();
    const [row] = await rows(users.E004, 'booking.cancelled');
    expect(row?.payload).toMatchObject({ cancelled_by_actor: 3 });
  });
});

describe('best effort — a failure leaves the cancel committed', () => {
  it('Scenario: Notifications.emit failing after a cancel — the booking stays cancelled and the reply was 200', async () => {
    const su = await w.su();
    const { Notifications } = await import('../src/modules/platform/index.js');
    vi.spyOn(w.s.app.get(Notifications), 'emit').mockRejectedValue(new Error('inbox down'));
    expect((await cancel(who.hnin, su, 'Customer wants to change')).status).toBe(200);
    await settled();
    expect((await w.prisma.bookings.findUniqueOrThrow({ where: { id: su } })).status).toBe(0);
  });
});

describe('the realtime events reach the rooms of the event (API-RT-01 / 03 · design D11)', () => {
  const sent = (event: string) =>
    publisher.messages.filter((message) => message.envelope.event === event);

  it('Scenario: a barber change — booking.updated reaches branch:B3, user:Ko Aung and user:Ko Min', async () => {
    const su = await w.su();
    publisher.clear();
    expect((await w.reschedule(who.hnin, su, { booked_employee_id: E.E005 })).status).toBe(200);
    await vi.waitFor(() => expect(sent('booking.updated')).toHaveLength(1));
    const [message] = sent('booking.updated');
    expect([...(message?.rooms ?? [])].sort()).toStrictEqual(
      [branchRoom(B3), userRoom(users.E004), userRoom(users.E005)].sort(),
    );
    expect(message?.envelope).toMatchObject({
      entity_type: 'bookings',
      entity_id: su,
      branch_id: B3,
      actor_user_id: users.E002,
      data: {
        booking_id: su,
        booked_employee_id: E.E005,
        previous_employee_id: E.E004,
        previous_starts_at: '2026-10-05T14:00:00+06:30',
      },
    });
  });

  it('Scenario: a cancel — booking.cancelled reaches branch:B3 and user:Ko Aung, with no name and no note', async () => {
    const su = await w.su();
    publisher.clear();
    expect((await cancel(who.hnin, su, 'Customer wants to change')).status).toBe(200);
    await vi.waitFor(() => expect(sent('booking.cancelled')).toHaveLength(1));
    const [message] = sent('booking.cancelled');
    expect([...(message?.rooms ?? [])].sort()).toStrictEqual(
      [branchRoom(B3), userRoom(users.E004)].sort(),
    );
    expect(message?.envelope).toMatchObject({
      entity_type: 'bookings',
      entity_id: su,
      branch_id: B3,
      actor_user_id: users.E002,
      data: { booking_id: su, starts_at: '2026-10-05T14:00:00+06:30', cancelled_by_actor: 2 },
    });
    expect(Object.keys(message?.envelope.data ?? {}).sort()).toStrictEqual([
      'booking_id',
      'cancelled_by_actor',
      'starts_at',
    ]);
  });

  it("Scenario: the no-show reason adds reason_system_code 1; #39's auto-cancel has actor_user_id null", async () => {
    const su = await w.su();
    publisher.clear();
    expect((await cancel(who.hnin, su, 'Customer no-show')).status).toBe(200);
    await vi.waitFor(() => expect(sent('booking.cancelled')).toHaveLength(1));
    expect(sent('booking.cancelled')[0]?.envelope.data).toMatchObject({ reason_system_code: 1 });

    publisher.clear();
    await w.s.app.get(TransactionRunner).run(() => {
      w.s.app
        .get(DomainEvents)
        .collect(
          bookingCancelledEvent(
            { id: su, branch_id: B3, starts_at: new Date('2026-10-05T14:00:00+06:30') },
            { actor: 3, reason_system_code: 1 },
            null,
            users.E004,
          ),
        );
      return Promise.resolve();
    });
    await vi.waitFor(() => expect(sent('booking.cancelled')).toHaveLength(1));
    expect(sent('booking.cancelled')[0]?.envelope.actor_user_id ?? null).toBeNull();
  });
});
