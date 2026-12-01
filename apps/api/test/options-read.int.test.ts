import { ErrorCode } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resetHairColour, setOf } from './helpers/options.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-option-services tasks 3.1 – 3.2 — GET /v1/services/{id}/options and /variants (P2.OPT.01 · P2.OPT.03 ·
// P2-RULE-03 · P2-RULE-11 · API-PERM-03 · readings 5 – 7). Monday 05/Oct/2026 at 10:00 AM MMT on the fixture
// catalogue with Hair colour (module 110) at B3.
const { services, branches, hairColour: hc } = FIXTURE_IDS;
const NOW = '2026-10-05T10:00:00+06:30';
const ADMIN = 'E001';
const HNIN = 'E002';
const AUNG = 'E004';
const MIN = 'E005';
const HTET = 'E006'; // Ko Htet — Barber B1

let t: SeededApp;
const cookies: Record<string, string> = {};

beforeAll(async () => {
  t = await startSeededApp({ now: new Date(NOW) });
  for (const who of [ADMIN, HNIN, AUNG, MIN, HTET] as const)
    cookies[who] = (await t.signIn(who)).cookie;
});
afterAll(() => t.close());
afterEach(async () => {
  t.clock?.set(new Date(NOW));
  await t.prisma.services.updateMany({
    where: { id: services.HAIR_COLOUR },
    data: { archived_at: null },
  });
  await resetHairColour(t.prisma);
});

const get = (who: string, path: string) =>
  t.http.get(`/api/v1${path}`).set('Cookie', cookies[who] ?? '');
const cells = (who: string, query: string) =>
  get(who, `/services/${services.HAIR_COLOUR}/variants?${query}`);
const byLabel = (items: { label_en: string }[]) => new Map(items.map((i) => [i.label_en, i]));

describe('GET /v1/services/{id}/options (task 3.1 · P2.OPT.01 · reading 7)', () => {
  it('Scenario: Hair colour seen from B1 — groups, values in order, six variants, sold at B3 only', async () => {
    const res = await get(HTET, `/services/${services.HAIR_COLOUR}/options`);
    expect(res.status).toBe(200);
    expect(
      res.body.groups.map(
        (g: {
          name_en: string;
          sort_order: number;
          values: { name_en: string; name_mm: string; sort_order: number }[];
        }) => [g.name_en, g.sort_order, g.values.map((v) => [v.name_en, v.name_mm, v.sort_order])],
      ),
    ).toStrictEqual([
      [
        'Colour',
        0,
        [
          ['Black', 'အနက်', 0],
          ['Brown', 'အညို', 1],
        ],
      ],
      [
        'Length',
        1,
        [
          ['Short', 'တို', 0],
          ['Medium', 'အလယ်အလတ်', 1],
          ['Long', 'ရှည်', 2],
        ],
      ],
    ]);
    const variants: {
      id: string;
      value_ids: string[];
      variant_key: string;
      sold_at_branch_ids: string[];
    }[] = res.body.variants;
    expect(variants.map((v) => v.id)).toStrictEqual(Object.values(hc.variants));
    expect(variants[0]?.value_ids).toStrictEqual([hc.values.BLACK, hc.values.SHORT]);
    expect(variants[0]?.variant_key).toBe([hc.values.BLACK, hc.values.SHORT].sort().join('|'));
    expect(variants.map((v) => v.sold_at_branch_ids)).toStrictEqual([
      [branches.B3],
      [branches.B3],
      [branches.B3],
      [branches.B3],
      [branches.B3],
      [],
    ]);
  });

  it('Scenario: A simple service has no options — empty lists', async () => {
    const res = await get(MIN, `/services/${services.HAIRCUT}/options`);
    expect([res.status, res.body]).toStrictEqual([200, { groups: [], variants: [] }]);
  });

  it('is not sold where the branch does not sell it, nor where the row is switched off', async () => {
    await t.prisma.branch_services.updateMany({
      where: { service_id: services.HAIR_COLOUR, branch_id: branches.B3 },
      data: { status: 0 },
    });
    try {
      const res = await get(HTET, `/services/${services.HAIR_COLOUR}/options`);
      expect(
        res.body.variants.every(
          (v: { sold_at_branch_ids: string[] }) => v.sold_at_branch_ids.length === 0,
        ),
      ).toBe(true);
    } finally {
      await t.prisma.branch_services.updateMany({
        where: { service_id: services.HAIR_COLOUR, branch_id: branches.B3 },
        data: { status: 1 },
      });
    }
  });

  it('Scenario: GET /v1/services/{id} carries the same OptionsView as `options` (task 4.3 · P2.SVC.03)', async () => {
    const options = (await get(HTET, `/services/${services.HAIR_COLOUR}/options`)).body;
    const detail = await get(HTET, `/services/${services.HAIR_COLOUR}`);
    expect(detail.status).toBe(200);
    expect(detail.body.options).toStrictEqual(options);
    expect(detail.body.options.variants).toHaveLength(6);
    expect(detail.body.pricing_mode).toBe(2);
    // `branch_ids` are cut to the caller's read scope — Ko Htet (B1) sees none of B3 — so an admin reads them.
    const adminDetail = await get(ADMIN, `/services/${services.HAIR_COLOUR}`);
    expect(adminDetail.body).toMatchObject({ branch_ids: [branches.B3], unpriced_branch_ids: [] });
    const simple = await get(HTET, `/services/${services.HAIRCUT}`);
    expect(simple.body.options).toStrictEqual({ groups: [], variants: [] });
  });

  it('an unknown service is 404; an archived one is 404 for a barber and readable with service.view', async () => {
    expect((await get(MIN, '/services/00000000-0000-4000-8000-000000000000/options')).status).toBe(
      404,
    );
    expect((await get(MIN, '/services/not-a-uuid/options')).status).toBe(404);
    await t.prisma.services.update({
      where: { id: services.HAIR_COLOUR },
      data: { archived_at: new Date(NOW) },
    });
    const barber = await get(MIN, `/services/${services.HAIR_COLOUR}/options`);
    expect([barber.status, barber.body.code]).toStrictEqual([404, ErrorCode.NOT_FOUND]);
    expect((await get(HNIN, `/services/${services.HAIR_COLOUR}/options`)).status).toBe(200);
  });
});

describe('GET /v1/services/{id}/variants (task 3.2 · P2.OPT.03 · P2-RULE-03 · API-PERM-03 · readings 5, 6)', () => {
  it('Scenario: Hair colour cells at B3 — price, duration, both labels; Brown · Long is not sold', async () => {
    const res = await cells(AUNG, `branch_id=${branches.B3}`);
    expect(res.status).toBe(200);
    const items = byLabel(res.body.items);
    expect(items.get('Black · Short')).toStrictEqual({
      id: hc.variants.BLACK_SHORT,
      value_ids: [hc.values.BLACK, hc.values.SHORT],
      label_mm: 'အနက် · တို',
      label_en: 'Black · Short',
      price_amount: 25000,
      duration_minutes: 90,
      sold: true,
    });
    expect(items.get('Brown · Medium')).toMatchObject({ price_amount: 33000, sold: true });
    expect(items.get('Brown · Long')).toMatchObject({
      price_amount: null,
      duration_minutes: null,
      sold: false,
    });
    expect(res.body.items).toHaveLength(6);
  });

  it('Scenario: B1 does not sell Hair colour — every cell is not sold', async () => {
    const res = await cells(ADMIN, `branch_id=${branches.B1}`);
    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(6);
    expect(
      res.body.items.every(
        (i: { sold: boolean; price_amount: number | null }) => !i.sold && i.price_amount === null,
      ),
    ).toBe(true);
  });

  it('Scenario: Home falls back to the shop price; a HOME row wins', async () => {
    const home = await cells(AUNG, `branch_id=${branches.B3}&location_type=2`);
    expect(byLabel(home.body.items).get('Black · Short')).toMatchObject({
      price_amount: 25000,
      sold: true,
    });
    await t.prisma.service_prices.create({
      data: {
        id: '0199a3f2-0000-7000-8c0f-000000000001',
        branch_id: branches.B3,
        service_id: services.HAIR_COLOUR,
        service_variant_id: hc.variants.BLACK_SHORT,
        location_type: 2,
        price_amount: 31000n,
        duration_minutes: 100,
        effective_from: new Date('2026-09-01T00:00:00Z'),
      },
    });
    const own = await cells(AUNG, `branch_id=${branches.B3}&location_type=2`);
    expect(byLabel(own.body.items).get('Black · Short')).toMatchObject({
      price_amount: 31000,
      duration_minutes: 100,
    });
  });

  it('Scenario: Branch outside the read scope — 200 with items = []; an unknown service is still 404', async () => {
    const res = await cells(HTET, `branch_id=${branches.B3}`);
    expect([res.status, res.body]).toStrictEqual([200, { items: [] }]);
    expect(
      (
        await get(
          HTET,
          `/services/00000000-0000-4000-8000-000000000000/variants?branch_id=${branches.B3}`,
        )
      ).status,
    ).toBe(404);
  });

  it('branch_id is required; a bad location_type or date is a 400', async () => {
    for (const query of [
      '',
      `branch_id=${branches.B3}&location_type=3`,
      `branch_id=${branches.B3}&as_of=5-Oct`,
      'branch_id=x',
    ]) {
      const res = await cells(AUNG, query);
      expect([query, res.status, res.body.code]).toStrictEqual([query, 400, ErrorCode.VALIDATION]);
    }
  });

  it('as_of defaults to today and a date before the price starts is not sold', async () => {
    const early = await cells(AUNG, `branch_id=${branches.B3}&as_of=2026-08-31`);
    expect(early.body.items.every((i: { sold: boolean }) => !i.sold)).toBe(true);
    const later = await cells(AUNG, `branch_id=${branches.B3}&as_of=2026-12-01`);
    expect(byLabel(later.body.items).get('Black · Short')).toMatchObject({ price_amount: 25000 });
  });

  it('Scenario: A renamed value shows in the label — "Natural black · Short"', async () => {
    const body = setOf((await get(ADMIN, `/services/${services.HAIR_COLOUR}/options`)).body);
    body.groups[0]!.values[0]!.name_en = 'Natural black';
    const saved = await t.http
      .put(`/api/v1/services/${services.HAIR_COLOUR}/options`)
      .set('Cookie', cookies[ADMIN] ?? '')
      .send(body);
    expect(saved.status).toBe(200);
    const res = await cells(AUNG, `branch_id=${branches.B3}`);
    expect(byLabel(res.body.items).get('Natural black · Short')).toMatchObject({
      id: hc.variants.BLACK_SHORT,
      price_amount: 25000,
    });
  });

  it('an archived variant is not offered', async () => {
    const body = setOf((await get(ADMIN, `/services/${services.HAIR_COLOUR}/options`)).body);
    body.groups[0]!.values = [body.groups[0]!.values[0]!];
    expect(
      (
        await t.http
          .put(`/api/v1/services/${services.HAIR_COLOUR}/options`)
          .set('Cookie', cookies[ADMIN] ?? '')
          .send(body)
      ).status,
    ).toBe(200);
    const res = await cells(AUNG, `branch_id=${branches.B3}`);
    expect(res.body.items.map((i: { label_en: string }) => i.label_en)).toStrictEqual([
      'Black · Short',
      'Black · Medium',
      'Black · Long',
    ]);
  });
});
