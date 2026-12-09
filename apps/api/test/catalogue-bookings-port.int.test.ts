import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { CatalogueBookings } from '../src/modules/catalog/index.js';
import { type ConfigRows, configRows } from './builders/config-warnings.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-booking-config-warnings task 1.3 (tests first) — the port `CatalogueBookingsPort` that `booking` implements
// for `catalog` (design D1 · ADR-001 rule 1 · owner BW1): BOOKED bookings holding a service or a variant, from a
// business date on, by `starts_at` then id. "Now" is Monday 05/Oct/2026 10:00 AM MMT; rows of design D9.
const { services, branches, employees, hairColour } = FIXTURE_IDS;
const NOW = new Date('2026-10-05T10:00:00+06:30');

let s: SeededApp;
let rows: ConfigRows;
beforeAll(async () => {
  s = await seededApp(NOW);
  rows = await configRows(s.prisma);
}, 60_000);
afterAll(() => s.close());

const holder = () => s.app.get(CatalogueBookings);
const ids = (found: readonly { booking_id: string }[]) => found.map((row) => row.booking_id);

describe('add-booking-config-warnings · CatalogueBookingsPort · BOOKED bookings that hold a service', () => {
  it('Scenario: Shave from today — BW-LATE (9:00 AM, not started) then BK-PHYO; nothing cancelled', async () => {
    const found = await holder().holdingService(s.prisma, {
      service_id: services.SHAVE,
      from: '2026-10-05',
      take: 100,
    });
    expect(ids(found)).toStrictEqual([rows.LATE, rows.PHYO]);
    expect(found[1]).toMatchObject({
      employee_id: employees.E005,
      branch_id: branches.B3,
      location_type: 1,
      business_date: '2026-10-05',
    });
    expect(found[1]?.items.map((item) => item.service_id)).toStrictEqual([
      services.HAIRCUT,
      services.SHAVE,
    ]);
  });

  it('Scenario: Haircut from today — six bookings in starts_at order, BW-CXL (CANCELLED) not among them', async () => {
    const found = await holder().holdingService(s.prisma, {
      service_id: services.HAIRCUT,
      from: '2026-10-05',
      take: 100,
    });
    expect(ids(found)).toStrictEqual([rows.SU, rows.PHYO, rows.B1, rows.B2, rows.D07, rows.HOME]);
    expect(ids(found)).not.toContain(rows.CXL);
  });

  it('Scenario: from a later date, by branch and by employee', async () => {
    const later = await holder().holdingService(s.prisma, {
      service_id: services.HAIRCUT,
      from: '2026-10-07',
      take: 100,
    });
    expect(ids(later)).toStrictEqual([rows.D07, rows.HOME]);
    const atB1 = await holder().holdingService(s.prisma, {
      service_id: services.HAIRCUT,
      from: '2026-10-05',
      branch_ids: [branches.B1],
      take: 100,
    });
    expect(ids(atB1)).toStrictEqual([rows.B1]);
    const ofMin = await holder().holdingService(s.prisma, {
      service_id: services.HAIRCUT,
      from: '2026-10-05',
      employee_ids: [employees.E005],
      take: 100,
    });
    expect(ids(ofMin)).toStrictEqual([rows.PHYO, rows.D07]);
  });

  it('Scenario: take bounds the answer', async () => {
    const found = await holder().holdingService(s.prisma, {
      service_id: services.HAIRCUT,
      from: '2026-10-05',
      take: 2,
    });
    expect(ids(found)).toStrictEqual([rows.SU, rows.PHYO]);
  });

  it('Scenario: a service nobody booked — nothing', async () => {
    const found = await holder().holdingService(s.prisma, {
      service_id: services.HAIR_WASH,
      from: '2026-10-05',
      take: 100,
    });
    expect(found).toStrictEqual([]);
  });
});

describe('add-booking-config-warnings · CatalogueBookingsPort · variants and the unregistered holder', () => {
  it('Scenario: Brown · Short — BW-COL; Brown · Medium — nothing', async () => {
    const short = await holder().holdingVariants(s.prisma, {
      variant_ids: [hairColour.variants.BROWN_SHORT],
      from: '2026-10-05',
      take: 100,
    });
    expect(ids(short)).toStrictEqual([rows.COL]);
    const medium = await holder().holdingVariants(s.prisma, {
      variant_ids: [hairColour.variants.BROWN_MEDIUM],
      from: '2026-10-05',
      take: 100,
    });
    expect(medium).toStrictEqual([]);
  });

  it('Scenario: an unregistered holder answers nothing', async () => {
    const empty = new CatalogueBookings();
    expect(
      await empty.holdingService(s.prisma, {
        service_id: services.HAIRCUT,
        from: '2026-10-05',
        take: 10,
      }),
    ).toStrictEqual([]);
    expect(
      await empty.holdingVariants(s.prisma, {
        variant_ids: [hairColour.variants.BROWN_SHORT],
        from: '2026-10-05',
        take: 10,
      }),
    ).toStrictEqual([]);
  });
});
