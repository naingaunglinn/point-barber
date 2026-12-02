import { BookingStatus, ServiceStatus, moneyFromWire } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { Eligibility } from '../src/modules/catalog/index.js';
import { ServiceCatalog } from '../src/modules/catalog/index.js';
import { BookedBlocks } from '../src/modules/booking/bookings/booked-blocks.js';
import { bookingAt } from './builders/bookings.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-schedule-roster task 4.3 (tests first) — the reads the conflicts list stands on (design D1 · owner RS5):
// `BookedBlocksPort.forBranchDates` / `itemsOf` (the booking side), `Eligibility.eligibleSet` and
// `ServiceCatalog.sellableAt` (catalog). Fixture eligibility: Ko Aung and Ko Min at B3 for Haircut, Shave and
// Hair wash from 01/Sep, `home_allowed` false (spec-fixtures §3). Clock 05/Oct/2026 11:00 AM.
const { B1, B3 } = FIXTURE_IDS.branches;
const { HAIRCUT, SHAVE, HAIR_WASH } = FIXTURE_IDS.services;
const E = FIXTURE_IDS.employees;
const mmt = (local: string) => new Date(`${local}+06:30`);
const item = (service: string) => ({ service, price: moneyFromWire(8000), minutes: 30 });

let s: SeededApp;
let withTwoItems: string;
let started: string;

beforeAll(async () => {
  s = await seededApp(mmt('2026-10-05T11:00:00'));
  withTwoItems = await bookingAt(s.prisma, {
    branch: B3,
    status: BookingStatus.BOOKED,
    startsAt: mmt('2026-10-12T10:00:00'),
    items: [item(HAIRCUT), item(SHAVE)],
  });
  started = await bookingAt(s.prisma, {
    branch: B3,
    status: BookingStatus.STARTED,
    startsAt: mmt('2026-10-12T14:00:00'),
  });
  await bookingAt(s.prisma, {
    branch: B3,
    status: BookingStatus.BOOKED,
    startsAt: mmt('2026-10-20T10:00:00'),
  });
});
afterAll(() => s.close());

describe('add-schedule-roster · booking · BookedBlocks.forBranchDates and itemsOf (BookedBlocksPort)', () => {
  it('returns the BOOKED rows of the branch inside the range, with where they are served', async () => {
    const blocks = await s.app
      .get(BookedBlocks)
      .forBranchDates(s.prisma, { branch_id: B3, from: '2026-10-05', to: '2026-10-18' });
    expect(blocks.map((block) => block.booking_id)).toStrictEqual([withTwoItems]);
    expect(blocks[0]).toMatchObject({ branch_id: B3, location_type: 1, status: 1 });
    expect(blocks.map((block) => block.booking_id)).not.toContain(started);
  });

  it('another branch has none', async () => {
    expect(
      await s.app
        .get(BookedBlocks)
        .forBranchDates(s.prisma, { branch_id: B1, from: '2026-10-05', to: '2026-10-25' }),
    ).toStrictEqual([]);
  });

  it('itemsOf lists the services of the bookings in position order; none for no ids', async () => {
    const port = s.app.get(BookedBlocks);
    expect(await port.itemsOf(s.prisma, [withTwoItems])).toStrictEqual([
      { booking_id: withTwoItems, service_id: HAIRCUT },
      { booking_id: withTwoItems, service_id: SHAVE },
    ]);
    expect(await port.itemsOf(s.prisma, [])).toStrictEqual([]);
  });
});

describe('add-schedule-roster · catalog · Eligibility.eligibleSet', () => {
  const pair = (employee: string, service: string, date: string, home = false) => ({
    employee_id: employee,
    service_id: service,
    date,
    home,
  });

  it('answers the eligible pairs in one call — the definition of isEligible', async () => {
    const eligibility = s.app.get(Eligibility);
    const pairs = [
      pair(E.E004, HAIRCUT, '2026-10-12'),
      pair(E.E004, HAIRCUT, '2026-08-31'),
      pair(E.E002, HAIRCUT, '2026-10-12'),
      pair(E.E005, SHAVE, '2026-10-20'),
    ];
    const set = await eligibility.eligibleSet(s.prisma, { branch_id: B3, pairs });
    expect(set).toStrictEqual([pairs[0], pairs[3]]);
    for (const one of pairs) {
      expect(
        await eligibility.isEligible(s.prisma, {
          employee_id: one.employee_id,
          branch_id: B3,
          service_id: one.service_id,
          date: one.date,
        }),
      ).toBe(set.includes(one));
    }
  });

  it('a HOME pair needs home_allowed', async () => {
    const eligibility = s.app.get(Eligibility);
    const home = pair(E.E004, HAIRCUT, '2026-10-12', true);
    expect(await eligibility.eligibleSet(s.prisma, { branch_id: B3, pairs: [home] })).toStrictEqual(
      [],
    );
    await s.prisma.employee_service_eligibilities.updateMany({
      where: { employee_id: E.E004, branch_id: B3, service_id: HAIRCUT },
      data: { home_allowed: true },
    });
    expect(await eligibility.eligibleSet(s.prisma, { branch_id: B3, pairs: [home] })).toStrictEqual(
      [home],
    );
  });

  it('an ended row and an archived row do not count; no pairs, no query result', async () => {
    const eligibility = s.app.get(Eligibility);
    await s.prisma.employee_service_eligibilities.updateMany({
      where: { employee_id: E.E005, branch_id: B3, service_id: HAIR_WASH },
      data: { effective_to: new Date('2026-10-10T00:00:00Z') },
    });
    const pairs = [pair(E.E005, HAIR_WASH, '2026-10-10'), pair(E.E005, HAIR_WASH, '2026-10-11')];
    expect(await eligibility.eligibleSet(s.prisma, { branch_id: B3, pairs })).toStrictEqual([
      pairs[0],
    ]);
    expect(await eligibility.eligibleSet(s.prisma, { branch_id: B3, pairs: [] })).toStrictEqual([]);
  });
});

describe('add-schedule-roster · catalog · ServiceCatalog.sellableAt (owner RS5)', () => {
  it('keeps the services that are ACTIVE with an ACTIVE branch row, drops the others', async () => {
    const catalog = s.app.get(ServiceCatalog);
    expect(
      (await catalog.sellableAt(s.prisma, B3, [HAIRCUT, SHAVE, HAIR_WASH])).sort(),
    ).toStrictEqual([HAIRCUT, SHAVE, HAIR_WASH].sort());
    await s.prisma.branch_services.updateMany({
      where: { branch_id: B3, service_id: HAIR_WASH },
      data: { status: ServiceStatus.INACTIVE },
    });
    await s.prisma.services.update({
      where: { id: SHAVE },
      data: { archived_at: new Date('2026-10-01T00:00:00Z') },
    });
    expect(await catalog.sellableAt(s.prisma, B3, [HAIRCUT, SHAVE, HAIR_WASH])).toStrictEqual([
      HAIRCUT,
    ]);
    expect(
      await catalog.sellableAt(s.prisma, '0199a3f2-0000-7000-8001-00000000dead', [HAIRCUT]),
    ).toStrictEqual([]);
    expect(await catalog.sellableAt(s.prisma, B3, [])).toStrictEqual([]);
  });

  it('a service whose category is switched off is not sellable', async () => {
    const catalog = s.app.get(ServiceCatalog);
    const service = await s.prisma.services.findUniqueOrThrow({
      where: { id: HAIRCUT },
      select: { category_id: true },
    });
    await s.prisma.service_categories.update({
      where: { id: service.category_id },
      data: { status: 0 },
    });
    expect(await catalog.sellableAt(s.prisma, B3, [HAIRCUT])).toStrictEqual([]);
  });
});
