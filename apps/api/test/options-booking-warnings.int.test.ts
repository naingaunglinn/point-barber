import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { ServiceOptions } from '../src/modules/catalog/index.js';
import { type ConfigRows, configRows, idsOf } from './builders/config-warnings.js';
import { resetHairColour, setOf } from './helpers/options.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-booking-config-warnings task 3.1 (tests first) — P2.OPT.02: an archived combination that has BOOKED bookings is
// listed in `variants_archived_with_prices` with its bookings, also when it has no price row (owner BW6 · reading 8 ·
// design D3). Monday 05/Oct/2026 at 10:00 AM MMT on the fixture Hair colour (Brown · Long is not sold).
const { services, hairColour: hc } = FIXTURE_IDS;
const NOW = '2026-10-05T10:00:00+06:30';

let t: SeededApp;
let rows: ConfigRows;
let cookie = '';
beforeAll(async () => {
  t = await startSeededApp({ now: new Date(NOW) });
  rows = await configRows(t.prisma);
  cookie = (await t.signIn('E001')).cookie;
}, 60_000);
afterAll(() => t.close());
// BW-COL holds Brown · Short, so the combinations stay and the seed re-opens them.
afterEach(() => resetHairColour(t.prisma, { keepVariants: true }));

/** The Hair colour body without the Brown value, as the screen sends it. */
async function withoutBrown() {
  const view = await t.app.get(ServiceOptions).view(t.prisma, services.HAIR_COLOUR);
  const body = setOf(view);
  body.groups[0]!.values = [body.groups[0]!.values[0]!];
  return body;
}
const put = async (body: object) =>
  t.http.put(`/api/v1/services/${services.HAIR_COLOUR}/options`).set('Cookie', cookie).send(body);

describe('add-booking-config-warnings · services-pricing · An archived option value keeps its bookings and says so', () => {
  it('Scenario: Brown archived — Brown · Short with its closed 28,000 row and BW-COL, Brown · Medium with none, Brown · Long absent', async () => {
    const res = await put(await withoutBrown());
    expect(res.status).toBe(200);
    const [warning] = res.body.warnings;
    expect(warning).toMatchObject({ code: 'variants_archived_with_prices', params: { count: 2 } });
    const byLabel = Object.fromEntries(
      warning.items.map((item: { label_en: string }) => [item.label_en, item]),
    );
    expect(Object.keys(byLabel).sort()).toStrictEqual(['Brown · Medium', 'Brown · Short']);
    expect(byLabel['Brown · Short'].service_variant_id).toBe(hc.variants.BROWN_SHORT);
    expect(byLabel['Brown · Short'].rows).toMatchObject([{ price_amount: 28_000 }]);
    expect(idsOf({ items: byLabel['Brown · Short'].bookings })).toStrictEqual([rows.COL]);
    expect(byLabel['Brown · Medium'].bookings).toStrictEqual([]);
    // The booking itself is untouched.
    expect((await t.prisma.bookings.findUniqueOrThrow({ where: { id: rows.COL } })).status).toBe(1);
  });

  it('Scenario: A combination with a booking and no price row — listed with rows []', async () => {
    await t.prisma.service_prices.updateMany({
      where: { service_variant_id: hc.variants.BROWN_SHORT },
      data: { archived_at: new Date(NOW) },
    });
    const res = await put(await withoutBrown());
    const [warning] = res.body.warnings;
    const short = warning.items.find(
      (item: { service_variant_id: string }) => item.service_variant_id === hc.variants.BROWN_SHORT,
    );
    expect(short.rows).toStrictEqual([]);
    expect(idsOf({ items: short.bookings })).toStrictEqual([rows.COL]);
  });
});
