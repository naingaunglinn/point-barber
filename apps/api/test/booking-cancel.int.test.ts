import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { BookingCancelActor } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';

import { DomainEvents } from '../src/common/events/domain-events.js';
import { B3 } from './helpers/booking-create.js';
import { E, S, type ChangeWorld, changeWorld, who } from './helpers/booking-change.js';

// add-booking-reschedule-cancel tasks 3.1 – 3.5 and 4.1 (tests first — permission and date rules, CG-TEST-03): the
// cancel P3.BKG.09 (P3-RULE-07 / 09 / 11 / 13 · D-BKG-13 / 14 / 16 / 17 · API-DATA-11 · API-IDEM-06 · design D8 – D10) and
// the writers of one booking. Clock: Monday 05/Oct/2026 10:00 AM MMT; BK-SU = Ma Su · Ko Aung · B3 · 2:00 PM · Haircut
// 10,000; BK-PHYO = Ko Phyo · Ko Min · 4:00 PM · Haircut 8,000 + Shave 3,000.
const { users } = FIXTURE_IDS;
let w: ChangeWorld;
const events: { name: string; payload: Record<string, unknown>; rooms?: readonly string[] }[] = [];
beforeAll(async () => {
  w = await changeWorld();
  for (const name of ['booking.cancelled', 'booking.slot_released']) {
    w.s.app.get(DomainEvents).on(name, (event) => {
      events.push({ name: event.name, payload: { ...event.payload }, rooms: event.rooms });
    });
  }
}, 120_000);
afterEach(async () => {
  events.length = 0;
  // hard-delete: CG-TEST-09 — a reason a scenario made by hand
  await w.prisma.booking_cancel_reasons.deleteMany({ where: { name_en: 'Test archived' } });
  await w.prisma.booking_cancel_reasons.updateMany({ data: { status: 1 }, where: { status: 0 } });
  await w.reset();
});
afterAll(() => w.close());

const settle = () => new Promise((resolve) => setTimeout(resolve, 200));
const at = (time: string) => w.s.clock?.set(new Date(`2026-10-05T${time}+06:30`));
const reason = async (nameEn: string): Promise<string> =>
  (await w.prisma.booking_cancel_reasons.findFirstOrThrow({ where: { name_en: nameEn } })).id;
const cancel = async (person: Parameters<ChangeWorld['postAs']>[0], id: string, body: object) =>
  w.postAs(person, `/v1/bookings/${id}/cancel`, body);

interface Cancelled {
  readonly status: number;
  readonly cancel: {
    cancelled_at: string;
    note: string | null;
    actor: number;
    reason: { name_en: string; system_code: number | null };
  } | null;
  readonly items: { unit_price_amount: number }[];
}
const cancelled = (res: { body: unknown }): Cancelled => res.body as Cancelled;
const auditRows = (id: string) =>
  w.prisma.audit_events.findMany({ where: { entity_id: id, action: 'booking.cancel' } });
const statusOf = async (id: string) =>
  (await w.prisma.bookings.findUniqueOrThrow({ where: { id } })).status;

describe('who may cancel (P3.BKG.09 · P3-RULE-11)', () => {
  it('Scenario: the booked barber cancels his own booking — 200 with status 0', async () => {
    const su = await w.su();
    const res = await cancel(who.aung, su, { reason_id: await reason('Customer wants to change') });
    expect(res.status).toBe(200);
    expect(cancelled(res).status).toBe(0);
  });

  it('Scenario: another barber — 403 with context.required = booking.delete, BK-SU stays BOOKED', async () => {
    const su = await w.su();
    const before = await w.written();
    const res = await cancel(who.min, su, { reason_id: await reason('Customer wants to change') });
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ code: 'forbidden', context: { required: 'booking.delete' } });
    expect(await w.written()).toStrictEqual(before);
    expect(await statusOf(su)).toBe(1);
  });

  it('Scenario: a Manager of another branch — 403; the branch Manager — 200', async () => {
    const su = await w.su();
    const reasonId = await reason('Customer wants to change');
    expect((await cancel(who.zaw, su, { reason_id: reasonId })).status).toBe(403);
    expect(await statusOf(su)).toBe(1);
    expect((await cancel(who.hnin, su, { reason_id: reasonId })).status).toBe(200);
  });
});

describe('only a BOOKED booking, and cancel is final (P3-RULE-07 · P3-RULE-09)', () => {
  it('Scenario: cancelled twice — 409 invalid_transition, cancelled_at stays 10:00 AM, one audit row', async () => {
    const su = await w.su();
    const reasonId = await reason('Customer wants to change');
    expect((await cancel(who.hnin, su, { reason_id: reasonId })).status).toBe(200);
    const again = await cancel(who.hnin, su, { reason_id: reasonId });
    expect([again.status, again.body.code]).toStrictEqual([409, 'invalid_transition']);
    const row = await w.prisma.bookings.findUniqueOrThrow({ where: { id: su } });
    expect(row.cancelled_at?.toISOString()).toBe('2026-10-05T03:30:00.000Z');
    expect(await auditRows(su)).toHaveLength(1);
  });

  it('Scenario: a started booking — 409 invalid_transition', async () => {
    const phyo = await w.phyo();
    await w.prisma.bookings.update({ where: { id: phyo }, data: { status: 2 } });
    const res = await cancel(who.hnin, phyo, { reason_id: await reason('Barber not available') });
    expect([res.status, res.body.code]).toStrictEqual([409, 'invalid_transition']);
  });
});

describe('the cancel reason (D-BKG-14 · API-DATA-11)', () => {
  it('Scenario: Other with a note — 200 with the reason name and the note', async () => {
    const su = await w.su();
    const res = await cancel(who.hnin, su, {
      reason_id: await reason('Other'),
      note: 'wrong phone',
    });
    expect(res.status).toBe(200);
    expect(cancelled(res).cancel).toMatchObject({
      note: 'wrong phone',
      reason: { name_en: 'Other' },
    });
  });

  it('Scenario: Other without a note — 400 reason_required, BK-SU stays BOOKED', async () => {
    const su = await w.su();
    const res = await cancel(who.hnin, su, { reason_id: await reason('Other') });
    expect([res.status, res.body.code]).toStrictEqual([400, 'reason_required']);
    expect(await statusOf(su)).toBe(1);
  });

  it('Scenario: a note of 1,000 characters — 200; 1,001 — 400 validation too_big with the maximum', async () => {
    const su = await w.su();
    const other = await reason('Other');
    const long = await cancel(who.hnin, su, { reason_id: other, note: 'x'.repeat(1_001) });
    expect([long.status, long.body.code]).toStrictEqual([400, 'validation']);
    expect(long.body.errors[0]).toMatchObject({
      field: 'note',
      code: 'too_big',
      params: { maximum: 1000 },
    });
    expect((await cancel(who.hnin, su, { reason_id: other, note: 'x'.repeat(1_000) })).status).toBe(
      200,
    );
  });

  it('Scenario: no reason — 400 validation on reason_id', async () => {
    const su = await w.su();
    const res = await cancel(who.hnin, su, {});
    expect([res.status, res.body.code, res.body.errors[0].field]).toStrictEqual([
      400,
      'validation',
      'reason_id',
    ]);
  });

  it('Scenario: a switched-off, an archived and an unknown reason — 422 reason_not_allowed each', async () => {
    const su = await w.su();
    const off = await reason('Barber not available');
    await w.prisma.booking_cancel_reasons.update({ where: { id: off }, data: { status: 0 } });
    const inactive = await cancel(who.hnin, su, { reason_id: off });
    expect([inactive.status, inactive.body.code]).toStrictEqual([422, 'reason_not_allowed']);
    const base = await w.prisma.booking_cancel_reasons.findUniqueOrThrow({ where: { id: off } });
    const archived = await w.prisma.booking_cancel_reasons.create({
      data: {
        id: '0199a3f2-0000-7000-8099-0000000000a1',
        company_id: base.company_id,
        name_mm: 'Test archived',
        name_en: 'Test archived',
        requires_note: false,
        sort_order: 99,
        status: 1,
        archived_at: new Date('2026-10-01T00:00:00+06:30'),
      },
    });
    const gone = await cancel(who.hnin, su, { reason_id: archived.id });
    expect([gone.status, gone.body.code]).toStrictEqual([422, 'reason_not_allowed']);
    const unknown = await cancel(who.hnin, su, {
      reason_id: '0199a3f2-0000-7000-8099-0000000000a2',
    });
    expect([unknown.status, unknown.body.code]).toStrictEqual([422, 'reason_not_allowed']);
    expect(await statusOf(su)).toBe(1);
  });

  it('Scenario: staff cancel with Customer no-show at 10:00 AM for 2:00 PM — 200, system_code 1, actor 2', async () => {
    const su = await w.su();
    const res = await cancel(who.hnin, su, { reason_id: await reason('Customer no-show') });
    expect(res.status).toBe(200);
    expect(cancelled(res).cancel).toMatchObject({ actor: 2, reason: { system_code: 1 } });
  });
});

describe('staff are not bound by the customer cutoff (D-BKG-12 · P3-RULE-10)', () => {
  it('Scenario: thirty minutes before the booking — the cancel is 200', async () => {
    const su = await w.su();
    at('13:30:00');
    const res = await cancel(who.hnin, su, { reason_id: await reason('Barber not available') });
    expect(res.status).toBe(200);
  });

  it('Scenario: ten minutes before the booking — Ko Aung moves BK-SU to 3:00 PM, 200', async () => {
    const su = await w.su();
    at('13:50:00');
    const res = await w.reschedule(who.aung, su, {});
    expect(res.status).toBe(200);
  });
});

describe('what a cancel writes (P3-RULE-07 · DB bookings_cancel_fields_chk)', () => {
  it('Scenario: Ma Hnin cancels — status 0, cancelled_at 10:00 AM, actor 2, her user, the Haircut keeps 10,000', async () => {
    const su = await w.su();
    const res = await cancel(who.hnin, su, { reason_id: await reason('Customer wants to change') });
    expect(res.status).toBe(200);
    expect(cancelled(res).cancel?.cancelled_at).toBe('2026-10-05T10:00:00+06:30');
    const row = await w.prisma.bookings.findUniqueOrThrow({
      where: { id: su },
      include: { booking_items: true },
    });
    expect([row.status, row.cancelled_by_actor, row.cancelled_by_user_id, row.cancel_note]).toEqual(
      [0, 2, users.E002, null],
    );
    expect(row.booking_items.map((item) => item.unit_price_amount)).toStrictEqual([10000n]);
  });
});

describe('release, audit and event (P3-RULE-13 · API-AUD-01 · API-RT-03)', () => {
  it('Scenario: one booking.slot_released 2:00 – 2:30 PM, and the time is offered again', async () => {
    const su = await w.su();
    await cancel(who.hnin, su, { reason_id: await reason('Customer wants to change') });
    await settle();
    const released = events.filter((event) => event.name === 'booking.slot_released');
    expect(released).toHaveLength(1);
    expect(released[0]?.payload).toStrictEqual({
      branch_id: B3,
      employee_id: E.E004,
      block: { starts_at: '2026-10-05T14:00:00+06:30', ends_at: '2026-10-05T14:30:00+06:30' },
    });
    const slots = await w.get(
      who.hnin,
      `/availability/slots?branch_id=${B3}&employee_id=${E.E004}&item=${S.HAIRCUT}&date=2026-10-05`,
    );
    expect(slots.status).toBe(200);
    expect(slots.body.slots).toContainEqual(
      expect.objectContaining({ starts_at: '2026-10-05T14:00:00+06:30' }),
    );
  });

  it('Scenario: one booking.cancel audit row with branch B3 and the reason with its note', async () => {
    const su = await w.su();
    await cancel(who.hnin, su, { reason_id: await reason('Other'), note: 'wrong phone' });
    const rows = await auditRows(su);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.branch_id).toBe(B3);
    // recorded reading 10: name_mm, " · ", the note
    expect(rows[0]?.reason).toBe('Other · wrong phone');
    expect(rows[0]?.after_data).toMatchObject({
      system_code: null,
      note: 'wrong phone',
      cancelled_by_actor: BookingCancelActor.STAFF,
    });
  });

  it('Scenario: booking.cancelled goes to branch B3 and Ko Aung’s user, without reason_system_code; no-show carries 1', async () => {
    const su = await w.su();
    await cancel(who.hnin, su, { reason_id: await reason('Customer wants to change') });
    await settle();
    const [first] = events.filter((event) => event.name === 'booking.cancelled');
    expect(first?.payload).toMatchObject({
      booking_id: su,
      starts_at: '2026-10-05T14:00:00+06:30',
      cancelled_by_actor: 2,
    });
    expect(first?.payload).not.toHaveProperty('reason_system_code');
    expect([...(first?.rooms ?? [])].sort()).toStrictEqual(
      [`branch:${B3}`, `user:${users.E004}`].sort(),
    );
    const phyo = await w.phyo();
    events.length = 0;
    await cancel(who.hnin, phyo, { reason_id: await reason('Customer no-show') });
    await settle();
    const [noShow] = events.filter((event) => event.name === 'booking.cancelled');
    expect(noShow?.payload).toMatchObject({ reason_system_code: 1 });
  });

  it('Scenario: a refused cancel raises and releases nothing', async () => {
    const su = await w.su();
    await cancel(who.min, su, { reason_id: await reason('Customer wants to change') });
    await settle();
    expect(events).toStrictEqual([]);
  });
});

describe('writers of one booking are serialised (P3-RULE-09 · API-IDEM-06)', () => {
  it('Scenario: cancel and reschedule at the same moment — the second writer sees the first one’s result', async () => {
    const su = await w.su();
    const reasonId = await reason('Customer wants to change');
    const stamp = await w.stamp(su);
    const [cancelRes, moveRes] = await Promise.all([
      cancel(who.hnin, su, { reason_id: reasonId }),
      w.reschedule(who.kyawZin, su, { expected_updated_at: stamp }),
    ]);
    const row = await w.prisma.bookings.findUniqueOrThrow({ where: { id: su } });
    if (moveRes.status === 409) {
      // the cancel committed first: the move meets a CANCELLED booking at 2:00 PM
      expect([cancelRes.status, moveRes.body.code, row.status]).toStrictEqual([
        200,
        'invalid_transition',
        0,
      ]);
      expect(row.starts_at.toISOString()).toBe('2026-10-05T07:30:00.000Z');
    } else {
      // the move committed first: the cancel (no stale check — API-IDEM-04 covers the move only) cancels the moved booking
      expect([moveRes.status, cancelRes.status, row.status]).toStrictEqual([200, 200, 0]);
    }
    expect(await auditRows(su)).toHaveLength(1);
  });

  it('Scenario: BK-SU and BK-PHYO into Ko Min’s 6:00 PM at once — one 200, one 409 slot_taken', async () => {
    const su = await w.su();
    const phyo = await w.phyo();
    const move = (id: string) =>
      w.reschedule(who.hnin, id, {
        booked_employee_id: E.E005,
        starts_at: '2026-10-05T18:00:00+06:30',
      });
    const results = await Promise.all([move(su), move(phyo)]);
    expect(results.map((res) => res.status).sort()).toStrictEqual([200, 409]);
    const refused = results.find((res) => res.status === 409);
    expect(refused?.body.code).toBe('slot_taken');
  });
});
