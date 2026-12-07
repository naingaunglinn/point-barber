import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import {
  E,
  T1,
  T2,
  T3,
  type BookingWorld,
  S,
  bookingBody,
  bookingWorld,
  who,
} from './helpers/booking-create.js';

// add-staff-booking tasks 3.10 · 3.11 (tests first) — the slot (P2-RULE-10 · D-BKG-08 · D-BKG-23 · AD-CAL-05 · owner
// SB2 ★): `starts_at` must be a start the availability function offers; otherwise 409 `slot_taken` with the nearest
// three free starts of the same barber and date. The DB exclusion is the last line. Clock: Monday 05/Oct/2026 10:00 AM.
let w: BookingWorld;
beforeAll(async () => {
  w = await bookingWorld();
}, 120_000);
afterEach(() => w.reset());
afterAll(() => w.close());

const taken = (res: { status: number; body: unknown }) => {
  const body = res.body as {
    code: string;
    errors?: { field: string; code: string; params?: { next_free?: string[] } }[];
  };
  return { status: res.status, code: body.code, error: body.errors?.[0] };
};

describe('a staff booking starts on a slot the availability function offers', () => {
  it('Scenario: the first slot after now — 10:00 AM is 409 slot_taken, 10:15 AM is 201', async () => {
    const first = await w.book(
      who.hnin,
      bookingBody({ booked_employee_id: E.E005, starts_at: '2026-10-05T10:00:00+06:30' }),
    );
    expect(taken(first)).toMatchObject({ status: 409, code: 'slot_taken' });
    const second = await w.book(
      who.hnin,
      bookingBody({ booked_employee_id: E.E005, starts_at: '2026-10-05T10:15:00+06:30' }),
    );
    expect(second.status).toBe(201);
  });

  it('Scenario: off the grid — 10:07 AM on 06/Oct is 409 slot_taken', async () => {
    const res = await w.book(
      who.hnin,
      bookingBody({ booked_employee_id: E.E005, starts_at: '2026-10-06T10:07:00+06:30' }),
    );
    expect(taken(res)).toMatchObject({ status: 409, code: 'slot_taken' });
  });

  it('Scenario: taken, with the nearest free times — 2:15 PM next to BK-SU gives 1:30, 2:30 and 2:45 PM', async () => {
    const su = await w.book(
      who.hnin,
      bookingBody({ manage_token: T1, starts_at: '2026-10-05T14:00:00+06:30' }),
    );
    expect(su.status).toBe(201);
    const res = await w.book(who.hnin, bookingBody({ starts_at: '2026-10-05T14:15:00+06:30' }));
    const { status, code, error } = taken(res);
    expect([status, code]).toStrictEqual([409, 'slot_taken']);
    expect(error).toMatchObject({ field: 'starts_at', code: 'slot_taken' });
    expect(error?.params?.next_free).toStrictEqual([
      '2026-10-05T13:30:00+06:30',
      '2026-10-05T14:30:00+06:30',
      '2026-10-05T14:45:00+06:30',
    ]);
  });

  it('Scenario: the block must fit before the shift ends — Haircut + Shave at 8:30 PM is 409, at 8:15 PM 201', async () => {
    const items = [{ service_id: S.HAIRCUT }, { service_id: S.SHAVE }];
    const late = await w.book(
      who.hnin,
      bookingBody({ booked_employee_id: E.E005, items, starts_at: '2026-10-06T20:30:00+06:30' }),
    );
    expect(taken(late)).toMatchObject({ status: 409, code: 'slot_taken' });
    const fits = await w.book(
      who.hnin,
      bookingBody({ booked_employee_id: E.E005, items, starts_at: '2026-10-06T20:15:00+06:30' }),
    );
    expect(fits.status).toBe(201);
  });

  it('Scenario: back to back — 2:30 PM right after BK-SU is 201', async () => {
    await w.book(
      who.hnin,
      bookingBody({ manage_token: T1, starts_at: '2026-10-05T14:00:00+06:30' }),
    );
    const res = await w.book(who.hnin, bookingBody({ starts_at: '2026-10-05T14:30:00+06:30' }));
    expect(res.status).toBe(201);
  });

  it('a refusal writes nothing', async () => {
    const before = await w.written();
    await w.book(who.hnin, bookingBody({ starts_at: '2026-10-06T10:07:00+06:30' }));
    expect(await w.written()).toStrictEqual(before);
  });
});

describe('the database lets only the first of two overlapping bookings in', () => {
  it('Scenario: two managers, one slot — one 201 and one 409 whose next_free lacks 3:00 PM; one booking at 3:00 PM', async () => {
    const at = '2026-10-06T15:00:00+06:30';
    const [a, b] = await Promise.all([
      w.book(who.hnin, bookingBody({ manage_token: T2, starts_at: at })),
      w.book(who.kyawZin, bookingBody({ manage_token: T3, starts_at: at })),
    ]);
    expect([a.status, b.status].sort()).toStrictEqual([201, 409]);
    const loser = a.status === 409 ? a : b;
    const { code, error } = taken(loser);
    expect(code).toBe('slot_taken');
    expect(error?.params?.next_free).toHaveLength(3);
    expect(error?.params?.next_free).not.toContain(at);
    expect(await w.prisma.bookings.count({ where: { starts_at: new Date(at) } })).toBe(1);
  });
});
