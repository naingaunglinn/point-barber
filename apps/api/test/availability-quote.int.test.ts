import { ErrorCode, LocationType, ServiceStatus } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/common/database/prisma.service.js';
import { PriceQuote } from '../src/modules/catalog/index.js';
import { B1, B3, HAIRCUT, KO_AUNG, KO_MIN, NOW, SHAVE } from './builders/availability.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';
import { addPrice } from './helpers/prices.js';
import { statementsOf } from './helpers/statements.js';

// add-availability-lookup task 3.2 — `PriceQuote.checkItems` and `PriceQuote.quoteEach` (design D3 step 2 ·
// D5 · P2-RULE-05 · P2-RULE-03): the quote for many pairs equals the quote pair by pair, one load per call,
// and the date-independent refusals come back for the whole request. The existing quote tests are
// price-quote.int.test.ts and stay unchanged.
const { HAIR_COLOUR } = FIXTURE_IDS.services;

let s: SeededApp;
let prisma: PrismaService;
let quotes: PriceQuote;

beforeAll(async () => {
  s = await seededApp(NOW);
  prisma = s.app.get(PrismaService);
  quotes = s.app.get(PriceQuote);
  // The B3 Haircut branch cell becomes 8,000 with 40 minutes from 06/Oct (spec-fixtures §10.4).
  await prisma.service_prices.updateMany({
    where: {
      branch_id: B3,
      service_id: HAIRCUT,
      employee_id: null,
      service_variant_id: null,
      location_type: LocationType.BRANCH,
      archived_at: null,
      effective_to: null,
    },
    data: { effective_to: new Date('2026-10-05T00:00:00Z') },
  });
  await addPrice(prisma, {
    service_id: HAIRCUT,
    amount: 8000n,
    duration_minutes: 40,
    from: '2026-10-06',
  });
});
afterAll(() => s.close());

describe('PriceQuote.quoteEach (design D5)', () => {
  const items = [{ service_id: HAIRCUT }, { service_id: SHAVE }];
  const dates = ['2026-10-05', '2026-10-06'];
  const barbers = [KO_AUNG, KO_MIN, null];
  const pairs = dates.flatMap((date) => barbers.map((employee_id) => ({ date, employee_id })));

  it('Scenario: equals quote for Ko Aung, Ko Min and no barber on 05/Oct and 06/Oct', async () => {
    const each = await quotes.quoteEach(prisma, {
      branch_id: B3,
      location_type: LocationType.BRANCH,
      items,
      pairs,
    });
    expect(each).toHaveLength(6);
    for (const [index, pair] of pairs.entries()) {
      const one = await quotes.quote(prisma, {
        branch_id: B3,
        location_type: LocationType.BRANCH,
        date: pair.date,
        employee_id: pair.employee_id,
        items,
      });
      expect(each[index]).toStrictEqual(one);
    }
  });

  it('Scenario: the 40-minute cell lengthens the branch and Ko Min from 06/Oct, not Ko Aung (own row, no duration)', async () => {
    const each = await quotes.quoteEach(prisma, {
      branch_id: B3,
      location_type: LocationType.BRANCH,
      items: [{ service_id: HAIRCUT }],
      pairs,
    });
    expect(each.map((quote) => quote.block_minutes)).toStrictEqual([30, 30, 30, 30, 40, 40]);
  });

  it('Scenario: one load per call — many pairs send the statements of one', async () => {
    const input = { branch_id: B3, location_type: LocationType.BRANCH, items };
    const one = await statementsOf(() =>
      quotes.quoteEach(prisma, { ...input, pairs: pairs.slice(0, 1) }),
    );
    const many = await statementsOf(() => quotes.quoteEach(prisma, { ...input, pairs }));
    expect(many).toHaveLength(one.length);
  });
});

describe('PriceQuote.checkItems (design D3 step 2)', () => {
  it('Scenario: sellable items pass', async () => {
    expect(await quotes.checkItems(prisma, B3, [{ service_id: HAIRCUT }])).toStrictEqual([]);
  });

  it('Scenario: an unknown service is not_sold_here', async () => {
    expect(await quotes.checkItems(prisma, B3, [{ service_id: randomUUID() }])).toStrictEqual([
      { index: 0, code: ErrorCode.NOT_SOLD_HERE },
    ]);
  });

  it('Scenario: Hair colour without a variant is variant_required; at B1 it is not sold', async () => {
    expect(await quotes.checkItems(prisma, B3, [{ service_id: HAIR_COLOUR }])).toStrictEqual([
      { index: 0, code: ErrorCode.VARIANT_REQUIRED },
    ]);
    expect(await quotes.checkItems(prisma, B1, [{ service_id: HAIR_COLOUR }])).toStrictEqual([
      { index: 0, code: ErrorCode.NOT_SOLD_HERE },
    ]);
  });

  it('Scenario: two failing items — Shave INACTIVE and Hair colour without a variant', async () => {
    await prisma.services.update({
      where: { id: SHAVE },
      data: { status: ServiceStatus.INACTIVE },
    });
    try {
      expect(
        await quotes.checkItems(prisma, B3, [{ service_id: SHAVE }, { service_id: HAIR_COLOUR }]),
      ).toStrictEqual([
        { index: 0, code: ErrorCode.SERVICE_INACTIVE },
        { index: 1, code: ErrorCode.VARIANT_REQUIRED },
      ]);
    } finally {
      await prisma.services.update({
        where: { id: SHAVE },
        data: { status: ServiceStatus.ACTIVE },
      });
    }
  });

  it('Scenario: an INACTIVE category is category_inactive', async () => {
    const category = FIXTURE_IDS.serviceCategories.SERVICES;
    await prisma.service_categories.update({ where: { id: category }, data: { status: 0 } });
    try {
      expect(await quotes.checkItems(prisma, B3, [{ service_id: HAIRCUT }])).toStrictEqual([
        { index: 0, code: ErrorCode.CATEGORY_INACTIVE },
      ]);
    } finally {
      await prisma.service_categories.update({ where: { id: category }, data: { status: 1 } });
    }
  });

  it('Scenario: the same loads whatever the number of items', async () => {
    const one = await statementsOf(() => quotes.checkItems(prisma, B3, [{ service_id: HAIRCUT }]));
    const two = await statementsOf(() =>
      quotes.checkItems(prisma, B3, [
        { service_id: HAIRCUT },
        { service_id: SHAVE },
        { service_id: HAIR_COLOUR },
      ]),
    );
    expect(two).toHaveLength(one.length);
    expect(one.length).toBeLessThanOrEqual(3);
  });
});
