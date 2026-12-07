import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { BookingStatus } from '@point/shared';

import { closureRow } from './builders/availability.js';
import { B3 } from './helpers/booking-create.js';
import { E, S, type ChangeWorld, changeWorld, who } from './helpers/booking-change.js';

// add-booking-reschedule-cancel tasks 2.6 · 2.9 (tests first — date-boundary rules, CG-TEST-03): the new time must
// be an offered slot (P3-RULE-06 · P3-RULE-04 #6 · P2-RULE-10 · D-BKG-04 / 06 / 08 / 23), the advance window and the
// closures, and what the preview writes (nothing — API-IDEM-06).
// Clock: Monday 05/Oct/2026 10:00 AM MMT; shifts of Ko Aung and Ko Min at B3 9:00 AM – 9:00 PM, 05 – 20/Oct.
let w: ChangeWorld;
beforeAll(async () => {
  w = await changeWorld();
}, 120_000);
afterEach(() => w.reset());
afterAll(() => w.close());

interface Preview {
  readonly available: boolean;
  readonly unavailable_reason: string | null;
  readonly proposed: {
    block_starts_at: string;
    block_ends_at: string;
    starts_at: string;
    ends_at: string;
  };
}
async function previewOf(
  id: string,
  change: Record<string, unknown>,
  person: (typeof who)[keyof typeof who] = who.hnin,
): Promise<Preview> {
  const res = await w.preview(person, id, change);
  expect(res.status).toBe(200);
  return res.body as Preview;
}

describe('the new time must be an offered slot (preview: available and unavailable_reason)', () => {
  it.each([
    ['the first slot after now — 10:15 AM', '2026-10-05T10:15:00+06:30', true, null],
    ['now is not a slot — 10:00 AM', '2026-10-05T10:00:00+06:30', false, 'slot_taken'],
    ['off the grid — 2:10 PM', '2026-10-05T14:10:00+06:30', false, 'slot_taken'],
    ['over its own old block — 2:15 PM', '2026-10-05T14:15:00+06:30', true, null],
  ])('Scenario: %s', async (_name, startsAt, available, reason) => {
    const su = await w.su();
    const body = await previewOf(su, { starts_at: startsAt });
    expect([body.available, body.unavailable_reason]).toStrictEqual([available, reason]);
  });

  it('Scenario: overlapping its own old block gives the block 2:15 – 2:45 PM', async () => {
    const su = await w.su();
    const body = await previewOf(su, { starts_at: '2026-10-05T14:15:00+06:30' });
    expect([body.proposed.block_starts_at, body.proposed.block_ends_at]).toStrictEqual([
      '2026-10-05T14:15:00+06:30',
      '2026-10-05T14:45:00+06:30',
    ]);
  });

  it('Scenario: the new barber is busy — Ko Min at 4:00 PM while BK-PHYO holds 4:00 – 4:45 PM', async () => {
    const su = await w.su();
    await w.phyo();
    const body = await previewOf(su, {
      booked_employee_id: E.E005,
      starts_at: '2026-10-05T16:00:00+06:30',
    });
    expect([body.available, body.unavailable_reason]).toStrictEqual([false, 'slot_taken']);
  });
});

describe('the advance window and closures apply to staff (D-BKG-06 · P2-RULE-10 #4)', () => {
  it('Scenario: the last day of the window — 19/Oct 2:00 PM is available', async () => {
    const su = await w.su();
    const body = await previewOf(su, { starts_at: '2026-10-19T14:00:00+06:30' });
    expect(body.available).toBe(true);
  });

  it('Scenario: one day beyond the window — 20/Oct is outside_window', async () => {
    const su = await w.su();
    const body = await previewOf(su, { starts_at: '2026-10-20T14:00:00+06:30' });
    expect([body.available, body.unavailable_reason]).toStrictEqual([false, 'outside_window']);
  });

  it('Scenario: a closed day — 07/Oct is date_closed', async () => {
    const su = await w.su();
    await closureRow(w.prisma, { branch: B3, start: '2026-10-07', end: '2026-10-07' });
    const body = await previewOf(su, { starts_at: '2026-10-07T14:00:00+06:30' });
    expect([body.available, body.unavailable_reason]).toStrictEqual([false, 'date_closed']);
  });
});

describe('the preview writes nothing (P3.BKG.07 · API-IDEM-06)', () => {
  it('Scenario: a barber change preview leaves the booking, its items and the audit rows as they were', async () => {
    const su = await w.su();
    const before = await w.written();
    const stamp = await w.stamp(su);
    const body = await previewOf(su, { booked_employee_id: E.E005 });
    expect(body.available).toBe(true);
    expect(await w.written()).toStrictEqual(before);
    expect(await w.stamp(su)).toBe(stamp);
    const row = await w.prisma.bookings.findUniqueOrThrow({ where: { id: su } });
    expect(row.booked_employee_id).toBe(E.E004);
  });

  it('Scenario: a started booking — 409 invalid_transition', async () => {
    const phyo = await w.phyo();
    await w.prisma.bookings.update({
      where: { id: phyo },
      data: { status: BookingStatus.STARTED },
    });
    const res = await w.preview(who.hnin, phyo, { starts_at: '2026-10-05T17:00:00+06:30' });
    expect([res.status, res.body.code]).toStrictEqual([409, 'invalid_transition']);
  });

  it('Scenario: a stale expected_updated_at — 409 conflict', async () => {
    const su = await w.su();
    const res = await w.preview(who.hnin, su, {
      expected_updated_at: '2026-10-05T09:00:00.000+06:30',
    });
    expect([res.status, res.body.code]).toStrictEqual([409, 'conflict']);
  });

  it('Scenario: no expected_updated_at — 400 validation naming it', async () => {
    const su = await w.su();
    const res = await w.post(who.hnin, `/v1/bookings/${su}/reschedule/preview`, {
      starts_at: '2026-10-05T15:00:00+06:30',
    });
    expect([res.status, res.body.code, res.body.errors?.[0]?.field]).toStrictEqual([
      400,
      'validation',
      'expected_updated_at',
    ]);
  });

  it('Scenario: an empty item list — 400 validation, too_small on items', async () => {
    const su = await w.su();
    const res = await w.preview(who.hnin, su, { items: [] });
    expect([res.status, res.body.errors?.[0]?.field, res.body.errors?.[0]?.code]).toStrictEqual([
      400,
      'items',
      'too_small',
    ]);
  });
});
