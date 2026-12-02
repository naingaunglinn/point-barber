import { ErrorCode, PriceSource } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/common/database/prisma.service.js';
import { PriceQuote, toQuoteDto } from '../src/modules/catalog/index.js';
import { createPerm, removeService, resetHairColour } from './helpers/options.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-option-services tasks 3.3 and 3.4 — the quote of an option cell (services-pricing spec "An option
// service is priced per combination, never per barber" · P2-RULE-03 / 05 · readings 9, 10). The quote
// code is the one built by add-walkin-visit-checkout; only its answers for Hair colour are new.
// Monday 05/Oct/2026 at 10:00 AM MMT; Hair colour at B3 (fixture module 110).
const { branches, employees, services, hairColour: hc } = FIXTURE_IDS;
const B3 = branches.B3;

let s: SeededApp;
let prisma: PrismaService;
let quotes: PriceQuote;
const made: string[] = [];

beforeAll(async () => {
  s = await seededApp(new Date('2026-10-05T10:00:00+06:30'));
  prisma = s.app.get(PrismaService);
  quotes = s.app.get(PriceQuote);
});
afterAll(() => s.close());
afterEach(async () => {
  await resetHairColour(prisma);
  for (const id of made.splice(0)) await removeService(prisma, id);
});

const quote = (
  items: { service_id: string; service_variant_id?: string | null }[],
  employee_id: string | null,
) =>
  quotes.quote(prisma, {
    branch_id: B3,
    location_type: 1,
    date: '2026-10-05',
    employee_id,
    items,
  });
const colour = (service_variant_id: string | null) => ({
  service_id: services.HAIR_COLOUR,
  service_variant_id,
});

describe('The quote prices an option cell from its variant row (task 3.3)', () => {
  it('Scenario: Ko Aung pays the grid price — Black · Short 25,000, 90 minutes, source 1', async () => {
    const result = await quote([colour(hc.variants.BLACK_SHORT)], employees.E004);
    const [item] = result.items;
    expect(item).toMatchObject({
      sold: true,
      reason: null,
      unit_price: 25000n,
      duration_minutes: 90,
      price_source: PriceSource.BRANCH,
    });
    expect(result.complete).toBe(true);
  });

  it('Scenario: Haircut and a colour in one quote — 8,000 + 33,000 = 41,000', async () => {
    const result = await quote(
      [{ service_id: services.HAIRCUT }, colour(hc.variants.BROWN_MEDIUM)],
      employees.E005,
    );
    expect(result.items.map((item) => item.unit_price)).toStrictEqual([8000n, 33000n]);
    expect([result.subtotal, result.complete]).toStrictEqual([41000n, true]);
  });

  it('Scenario: A combination not sold here — Brown · Long is not_sold_here and the quote incomplete', async () => {
    const result = await quote([colour(hc.variants.BROWN_LONG)], employees.E004);
    expect(result.items[0]).toMatchObject({ sold: false, reason: ErrorCode.NOT_SOLD_HERE });
    expect(result.complete).toBe(false);
  });

  it('Scenario: No combination chosen — variant_required', async () => {
    const result = await quote([colour(null)], employees.E004);
    expect(result.items[0]).toMatchObject({ sold: false, reason: ErrorCode.VARIANT_REQUIRED });
  });

  it("Scenario: A variant of another service — Perm's variant on Hair colour is not_sold_here", async () => {
    const perm = await createPerm(prisma);
    made.push(perm.id);
    const result = await quote([colour(perm.variantIds[0] ?? null)], employees.E004);
    expect(result.items[0]).toMatchObject({ sold: false, reason: ErrorCode.NOT_SOLD_HERE });
  });

  it('Reading 9: an archived variant keeps today’s price until the end of today', async () => {
    await prisma.service_variants.update({
      where: { id: hc.variants.BLACK_SHORT },
      data: { archived_at: new Date('2026-10-05T10:00:00+06:30') },
    });
    const result = await quote([colour(hc.variants.BLACK_SHORT)], employees.E004);
    expect(result.items[0]).toMatchObject({ sold: true, unit_price: 25000n });
  });
});

describe('The internal QuotedItem carries the option values; the Quote DTO is unchanged (task 3.4)', () => {
  it('Scenario: option_values in group order, archived values included', async () => {
    const before = await quote([colour(hc.variants.BLACK_SHORT)], employees.E004);
    expect(before.items[0]?.option_values).toStrictEqual([
      { name_mm: 'အနက်', name_en: 'Black' },
      { name_mm: 'တို', name_en: 'Short' },
    ]);
    await prisma.service_option_values.update({
      where: { id: hc.values.SHORT },
      data: { archived_at: new Date('2026-10-05T10:00:00+06:30') },
    });
    const after = await quote([colour(hc.variants.BLACK_SHORT)], employees.E004);
    expect(after.items[0]?.option_values?.map((value) => value.name_en)).toStrictEqual([
      'Black',
      'Short',
    ]);
  });

  it('a simple service and a refused item carry none', async () => {
    const result = await quote(
      [{ service_id: services.HAIRCUT }, colour(hc.variants.BROWN_LONG)],
      null,
    );
    expect(result.items.map((item) => item.option_values)).toStrictEqual([null, null]);
  });

  it('the DTO has no option_values member', async () => {
    const result = await quote([colour(hc.variants.BLACK_SHORT)], employees.E004);
    const [item] = toQuoteDto(result).items;
    expect(Object.keys(item ?? {}).sort()).toStrictEqual(
      [
        'buffer_minutes',
        'duration_minutes',
        'price_source',
        'reason',
        'service_id',
        'service_variant_id',
        'sold',
        'unit_price_amount',
      ].sort(),
    );
  });
});
