import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { type FixturePerson, type SeededApp, seededApp } from './helpers/seeded.js';

// add-staff-booking task 3.1 — the reach of `POST /v1/bookings` (P3.BKG.04 · P3-RULE-11 · D-BKG-13 · API-PERM-02 /
// 03 · owner #9 · CG-TEST-05): a manager holds `booking.create` for her branch, a barber needs no code for himself
// at a branch he is assigned to on the booking's date, and every other caller gets 403 `forbidden` with
// `context.required` = `booking.create` and nothing written. This part (A2) writes the refusals; the 201 answers
// of the same people are written with the create itself (part A4), so an allowed request is asserted here only to
// have passed the guard (the handler throws until A3 / A4 build it — never 401, 403 or 404), which also pins the resolver's positive
// path. The date is Monday 05/Oct/2026, the scenario clock being 10:00 AM MMT; Ko Aung and Ko Min are at B3, Ko
// Htet at B1 (spec-fixtures §2 · §10.2).
const { branches, employees } = FIXTURE_IDS;
const NOW = new Date('2026-10-05T10:00:00+06:30');
const STARTS_AT = '2026-10-06T15:00:00+06:30';

let s: SeededApp;
const cookies = new Map<FixturePerson, string>();

beforeAll(async () => {
  s = await seededApp(NOW);
  for (const person of ['E001', 'E002', 'E003', 'E004', 'E005', 'E006'] as const) {
    cookies.set(person, (await s.signIn(person)).cookie);
  }
}, 60_000);
afterAll(() => s.close());

/** The people of the scenarios by the name the spec gives them. */
const who = {
  kyawZin: 'E001',
  hnin: 'E002',
  zaw: 'E003',
  aung: 'E004',
  min: 'E005',
  htet: 'E006',
} as const satisfies Record<string, FixturePerson>;

const body = (change: Record<string, unknown> = {}) => ({
  manage_token: 'A'.repeat(43),
  branch_id: branches.B3,
  location_type: 1,
  booked_employee_id: employees.E004,
  starts_at: STARTS_AT,
  items: [{ service_id: FIXTURE_IDS.services.HAIRCUT }],
  phone: '09 7712 3456',
  customer_name: 'Ma Su',
  ...change,
});

const book = (person: FixturePerson, payload: object) =>
  s.http
    .post('/api/v1/bookings')
    .set('Cookie', cookies.get(person) ?? '')
    .send(payload);

/** What a refusal must leave untouched: bookings, items, customers and audit rows. */
async function written() {
  return {
    bookings: await s.prisma.bookings.count(),
    items: await s.prisma.booking_items.count(),
    customers: await s.prisma.customers.count(),
    audit: await s.prisma.audit_events.count(),
  };
}

/** The guard let the request through: the pipeline is built by parts A3 / A4, so the handler throws and the answer is a 500. */
const reached = (res: { status: number }) => expect([401, 403, 404]).not.toContain(res.status);

describe('add-staff-booking · booking · A staff booking is created with the create code or by the booked barber', () => {
  it('Scenario: A barber books a colleague — Ko Aung for Ko Min at B3 → 403 with context.required', async () => {
    const before = await written();
    const res = await book(who.aung, body({ booked_employee_id: employees.E005 }));
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({
      code: 'forbidden',
      context: { required: 'booking.create' },
    });
    expect(await written()).toStrictEqual(before);
  });

  it('Scenario: A barber books himself at a branch he is not assigned to — Ko Aung at B1 → 403', async () => {
    const before = await written();
    const res = await book(who.aung, body({ branch_id: branches.B1 }));
    expect([res.status, (res.body as { code: string }).code]).toStrictEqual([403, 'forbidden']);
    expect(await written()).toStrictEqual(before);
  });

  it('Scenario: A manager of another branch — Ko Zaw (B1) for Ko Aung at B3 → 403', async () => {
    const before = await written();
    const res = await book(who.zaw, body());
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({
      code: 'forbidden',
      context: { required: 'booking.create' },
    });
    expect(await written()).toStrictEqual(before);
  });

  it('a barber of B1 books himself at B3, where he is not assigned → 403', async () => {
    const res = await book(who.htet, body({ booked_employee_id: employees.E006 }));
    expect(res.status).toBe(403);
  });

  it('answers 403 before the schema would answer 400: a barber whose body the resolver cannot read', async () => {
    const before = await written();
    for (const payload of [
      { branch_id: branches.B3 },
      body({ booked_employee_id: undefined }),
      body({ booked_employee_id: 'not-a-uuid' }),
      body({ branch_id: 'not-a-uuid' }),
      body({ starts_at: 'tomorrow' }),
      body({ starts_at: '2026-10-06T15:00:00' }),
      body({ booked_employee_id: employees.E004, starts_at: 12 }),
    ]) {
      const res = await book(who.aung, payload);
      expect([res.status, (res.body as { code: string }).code]).toStrictEqual([403, 'forbidden']);
    }
    expect(await written()).toStrictEqual(before);
  });

  it('a caller without a session is 401', async () => {
    const res = await s.http.post('/api/v1/bookings').send(body());
    expect(res.status).toBe(401);
  });
});

describe('add-staff-booking · booking · the callers the guard lets through (the 201 answers come in part A4)', () => {
  it('Scenario: A manager books for a barber of her branch — Ma Hnin for Ko Aung at B3', async () => {
    const before = await written();
    const res = await book(who.hnin, body());
    reached(res);
    expect(await written()).toStrictEqual(before);
  });

  it('Scenario: A barber books himself without a code — Ko Aung for Ko Aung at B3', async () => {
    reached(await book(who.aung, body({ starts_at: '2026-10-06T15:00:00+06:30' })));
  });

  it('a barber books himself at his own branch — Ko Htet for Ko Htet at B1', async () => {
    reached(await book(who.htet, body({ branch_id: branches.B1, booked_employee_id: employees.E006 })));
  });

  it('Scenario: The admin at any branch — U Kyaw Zin for Ko Htet at B1', async () => {
    reached(
      await book(
        who.kyawZin,
        body({ branch_id: branches.B1, booked_employee_id: employees.E006 }),
      ),
    );
  });
});
