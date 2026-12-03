import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { closureRow } from './builders/availability.js';
import {
  B1,
  B3,
  BLACK_SHORT,
  E,
  type BookingWorld,
  S,
  bookingBody,
  bookingWorld,
  who,
} from './helpers/booking-create.js';

// add-staff-booking tasks 3.5 · 3.6 (tests first — date-boundary and permission rules, CG-TEST-03) — the checks of
// P3-RULE-04 #3 in their order: items → home address → window → closure → barber; each refusal writes nothing.
// The 201 cases of the same scenarios are here too (part A4). Clock: Monday 05/Oct/2026 10:00 AM MMT.
let w: BookingWorld;
beforeAll(async () => {
  w = await bookingWorld();
}, 120_000);
afterEach(() => w.reset());
afterAll(() => w.close());

/** Asserts the refusal and that nothing was written. */
async function refused(
  person: (typeof who)[keyof typeof who],
  change: Record<string, unknown>,
  expected: { status: number; code: string },
): Promise<{ body: { errors?: { field: string; code: string }[]; context?: unknown } }> {
  const before = await w.written();
  const res = await w.book(person, bookingBody(change));
  expect([res.status, (res.body as { code: string }).code]).toStrictEqual([
    expected.status,
    expected.code,
  ]);
  expect(await w.written()).toStrictEqual(before);
  return res;
}

describe('every booking item is sellable at the branch', () => {
  it('Scenario: Hair colour without its option → 422 variant_required on items[0].service_variant_id', async () => {
    const res = await refused(
      who.hnin,
      { items: [{ service_id: S.HAIR_COLOUR }], starts_at: '2026-10-06T14:00:00+06:30' },
      { status: 422, code: 'variant_required' },
    );
    expect(res.body.errors?.[0]?.field).toBe('items[0].service_variant_id');
  });

  it('Scenario: Hair colour at a branch that does not sell it → 422 not_sold_here on items[0].service_id', async () => {
    const res = await refused(
      who.kyawZin,
      {
        branch_id: B1,
        booked_employee_id: E.E006,
        items: [{ service_id: S.HAIR_COLOUR, service_variant_id: BLACK_SHORT }],
        starts_at: '2026-10-06T11:00:00+06:30',
      },
      { status: 422, code: 'not_sold_here' },
    );
    expect(res.body.errors?.[0]?.field).toBe('items[0].service_id');
  });

  it('Scenario: a switched-off service → 422 service_inactive on items[1].service_id', async () => {
    await w.changes.serviceStatus(S.SHAVE, 0);
    const res = await refused(
      who.hnin,
      {
        booked_employee_id: E.E005,
        items: [{ service_id: S.HAIRCUT }, { service_id: S.SHAVE }],
        starts_at: '2026-10-06T10:15:00+06:30',
      },
      { status: 422, code: 'service_inactive' },
    );
    expect(res.body.errors?.[0]?.field).toBe('items[1].service_id');
  });

  it('Scenario: no item → 400 validation', async () => {
    await refused(who.hnin, { items: [] }, { status: 400, code: 'validation' });
  });

  it('Scenario: several refused items → one problem whose code is the first item’s, errors[] names each', async () => {
    await w.changes.serviceStatus(S.SHAVE, 0);
    const res = await refused(
      who.hnin,
      {
        items: [{ service_id: S.HAIR_COLOUR }, { service_id: S.SHAVE }],
        starts_at: '2026-10-06T14:00:00+06:30',
      },
      { status: 422, code: 'variant_required' },
    );
    expect(res.body.errors?.map((error) => error.field)).toStrictEqual([
      'items[0].service_variant_id',
      'items[1].service_id',
    ]);
  });
});

describe('a home booking needs an address and a shop booking carries none', () => {
  it('Scenario: home without an address ("  ") → 422 home_address_required', async () => {
    await w.changes.homeAllowed(E.E004, S.HAIRCUT);
    await refused(
      who.hnin,
      { location_type: 2, home_address: '  ', starts_at: '2026-10-06T14:00:00+06:30' },
      { status: 422, code: 'home_address_required' },
    );
  });

  it('Scenario: shop with an address → 400 validation on home_address', async () => {
    const res = await refused(
      who.hnin,
      { home_address: 'No. 5, Test Road, Yangon', starts_at: '2026-10-06T14:00:00+06:30' },
      { status: 400, code: 'validation' },
    );
    expect(res.body.errors?.[0]?.field).toBe('home_address');
  });

  it('Scenario: address length at the limit (1,000 → 201) and past it (1,001 → 400 too_big)', async () => {
    await w.changes.homeAllowed(E.E004, S.HAIRCUT);
    const ok = await w.book(
      who.hnin,
      bookingBody({
        location_type: 2,
        home_address: 'x'.repeat(1000),
        starts_at: '2026-10-06T14:00:00+06:30',
      }),
    );
    expect(ok.status).toBe(201);
    const res = await refused(
      who.hnin,
      {
        location_type: 2,
        home_address: 'x'.repeat(1001),
        starts_at: '2026-10-06T16:00:00+06:30',
      },
      { status: 400, code: 'validation' },
    );
    expect(res.body.errors?.[0]).toMatchObject({ field: 'home_address', code: 'too_big' });
  });
});

describe('a staff booking lies inside the advance window', () => {
  it('Scenario: the last day of the window (19/Oct) → 201', async () => {
    const res = await w.book(who.hnin, bookingBody({ starts_at: '2026-10-19T10:00:00+06:30' }));
    expect(res.status).toBe(201);
  });

  it('Scenario: one day past it (20/Oct) → 422 outside_window', async () => {
    await refused(
      who.hnin,
      { starts_at: '2026-10-20T10:00:00+06:30' },
      { status: 422, code: 'outside_window' },
    );
  });

  it('Scenario: yesterday (04/Oct) → 422 outside_window', async () => {
    await refused(
      who.hnin,
      { starts_at: '2026-10-04T14:00:00+06:30' },
      { status: 422, code: 'outside_window' },
    );
  });

  it('Scenario: the window moves at midnight Myanmar time — 20/Oct at 23:59 is 422, at 00:00 it is 201', async () => {
    w.s.clock?.set(new Date('2026-10-05T23:59:00+06:30'));
    await refused(
      who.hnin,
      { starts_at: '2026-10-20T10:00:00+06:30' },
      { status: 422, code: 'outside_window' },
    );
    w.s.clock?.set(new Date('2026-10-06T00:00:00+06:30'));
    const res = await w.book(who.hnin, bookingBody({ starts_at: '2026-10-20T10:00:00+06:30' }));
    expect(res.status).toBe(201);
  });
});

describe('no staff booking falls on a branch closure', () => {
  it('Scenario: B3 closed 12 – 13/Oct → 13/Oct is 422 date_closed, 14/Oct is 201', async () => {
    await closureRow(w.prisma, { branch: B3, start: '2026-10-12', end: '2026-10-13' });
    await refused(
      who.hnin,
      { starts_at: '2026-10-13T10:00:00+06:30' },
      { status: 422, code: 'date_closed' },
    );
    const res = await w.book(who.hnin, bookingBody({ starts_at: '2026-10-14T10:00:00+06:30' }));
    expect(res.status).toBe(201);
  });

  it('an archived closure does not block', async () => {
    await closureRow(w.prisma, {
      branch: B3,
      start: '2026-10-12',
      end: '2026-10-13',
      archived: true,
    });
    const res = await w.book(who.hnin, bookingBody({ starts_at: '2026-10-13T10:00:00+06:30' }));
    expect(res.status).toBe(201);
  });
});

describe('the booked barber works at the branch and may do every item on the date', () => {
  it('Scenario: a barber of another branch — U Kyaw Zin books Ko Htet at B3 → 422 not_assigned_to_branch', async () => {
    await refused(
      who.kyawZin,
      { booked_employee_id: E.E006, starts_at: '2026-10-06T14:00:00+06:30' },
      { status: 422, code: 'not_assigned_to_branch' },
    );
  });

  it('Scenario: a barber without the service — Ma Thida → 422 not_eligible on items[0].service_id', async () => {
    const res = await refused(
      who.kyawZin,
      { booked_employee_id: E.E008, starts_at: '2026-10-06T14:00:00+06:30' },
      { status: 422, code: 'not_eligible' },
    );
    expect(res.body.errors?.[0]?.field).toBe('items[0].service_id');
  });

  it('Scenario: home not allowed — Ko Min at HOME for Haircut → 422 not_eligible', async () => {
    await refused(
      who.hnin,
      {
        booked_employee_id: E.E005,
        location_type: 2,
        home_address: 'No. 5, Test Road, Yangon',
        starts_at: '2026-10-06T14:00:00+06:30',
      },
      { status: 422, code: 'not_eligible' },
    );
  });

  it('an INACTIVE barber is 422 not_assigned_to_branch', async () => {
    await w.changes.employeeInactive(E.E005);
    await refused(
      who.hnin,
      { booked_employee_id: E.E005, starts_at: '2026-10-06T14:00:00+06:30' },
      { status: 422, code: 'not_assigned_to_branch' },
    );
  });

  it('the order of checks: items before the window, the window before the closure', async () => {
    await closureRow(w.prisma, { branch: B3, start: '2026-10-12', end: '2026-10-13' });
    await refused(
      who.hnin,
      { items: [{ service_id: S.HAIR_COLOUR }], starts_at: '2026-10-20T10:00:00+06:30' },
      { status: 422, code: 'variant_required' },
    );
    await refused(
      who.hnin,
      { starts_at: '2026-10-20T10:00:00+06:30', booked_employee_id: E.E006 },
      { status: 422, code: 'outside_window' },
    );
  });
});
