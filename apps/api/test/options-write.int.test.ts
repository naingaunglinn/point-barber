import { ErrorCode, businessDateOf } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { ServiceOptions } from '../src/modules/catalog/index.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';
import {
  addVariantPrice,
  createPerm,
  type PermService,
  removeService,
  resetHairColour,
  restoreSimple,
  setOf,
} from './helpers/options.js';

// add-option-services tasks 2.2 – 2.8 — PUT /v1/services/{id}/options (P2.OPT.02 · P2-RULE-02 · P2-RULE-04 #5
// · OS-3 · OS-4 · API-PERM-07 · API-AUD-01): the limits and names, the regeneration of the variants, the
// price check, SIMPLE → OPTIONS, the permission and the audit row. Monday 05/Oct/2026 at 10:00 AM MMT on the
// fixture catalogue with Hair colour (module 110): Colour (Black, Brown) × Length (Short, Medium, Long).
const { services, branches, hairColour: hc } = FIXTURE_IDS;
const NOW = '2026-10-05T10:00:00+06:30';
const ADMIN = 'E001'; // U Kyaw Zin — Admin, company scope
const HNIN = 'E002'; // Ma Hnin — Manager B3: service.update at branch scope
const AUNG = 'E004'; // Ko Aung — Barber B3: no service.* code

let t: SeededApp;
const cookies: Record<string, string> = {};
let perm: PermService | undefined;
const created: string[] = [];

beforeAll(async () => {
  t = await startSeededApp({ now: new Date(NOW) });
  for (const who of [ADMIN, HNIN, AUNG] as const) cookies[who] = (await t.signIn(who)).cookie;
});
afterAll(() => t.close());
// audit_events is append-only: a test sees only the rows written since it started.
let known = new Set<string>();
beforeEach(async () => {
  known = new Set(
    (await t.prisma.audit_events.findMany({ select: { id: true } })).map((r) => r.id),
  );
});
afterEach(async () => {
  t.clock?.set(new Date(NOW));
  await resetHairColour(t.prisma);
  for (const id of created.splice(0)) await removeService(t.prisma, id);
  for (const id of [services.HAIR_WASH, services.HAIRCUT]) await restoreSimple(t.prisma, id);
  perm = undefined;
});

const put = (who: string, id: string, body: object) =>
  t.http
    .put(`/api/v1/services/${id}/options`)
    .set('Cookie', cookies[who] ?? '')
    .send(body);
// The stored view, read through the module's own interface (the reads P2.OPT.01 / 03 come with the next part).
const view = (id: string) => t.app.get(ServiceOptions).view(t.prisma, id);
const newPerm = async () => {
  perm = await createPerm(t.prisma);
  created.push(perm.id);
  return perm;
};
const audits = async () =>
  (
    await t.prisma.audit_events.findMany({
      where: { action: 'service.options_set' },
      orderBy: { id: 'asc' },
    })
  ).filter((row) => !known.has(row.id));
const hairColourBody = async () => setOf(await view(services.HAIR_COLOUR));
const activeVariants = (service: string) =>
  t.prisma.service_variants.count({ where: { service_id: service, archived_at: null } });
const dayOf = (date: Date | null) => (date === null ? null : businessDateOf(date));
const problem = (res: { status: number; body: { code?: string } }) => [res.status, res.body.code];

describe('The limits and the names (task 2.2 · P2.OPT.02 · OS-3 · readings 2 – 4)', () => {
  it('Scenario: Two groups are saved — sort_order follows the position', async () => {
    const { id } = await newPerm();
    const res = await put(ADMIN, id, {
      groups: [
        {
          name_mm: 'အရောင်',
          name_en: 'Colour',
          values: [{ name_mm: 'အနက်' }, { name_mm: 'အညို' }],
        },
        {
          name_mm: 'အရှည်',
          name_en: 'Length',
          values: [{ name_mm: 'တို' }, { name_mm: 'အလယ်အလတ်' }, { name_mm: 'ရှည်' }],
        },
      ],
    });
    expect(res.status).toBe(200);
    expect(
      res.body.groups.map((g: { name_en: string; sort_order: number }) => [
        g.name_en,
        g.sort_order,
      ]),
    ).toStrictEqual([
      ['Colour', 0],
      ['Length', 1],
    ]);
    expect(
      res.body.groups[1].values.map((v: { name_mm: string; sort_order: number }) => [
        v.name_mm,
        v.sort_order,
      ]),
    ).toStrictEqual([
      ['တို', 0],
      ['အလယ်အလတ်', 1],
      ['ရှည်', 2],
    ]);
    expect(res.body.variants).toHaveLength(6);
  });

  it('Scenario: A third group and no group are refused — 400 option_groups_limit, nothing saved', async () => {
    const group = (name_mm: string) => ({ name_mm, values: [{ name_mm: 'a' }] });
    for (const groups of [[group('a'), group('b'), group('c')], []]) {
      const res = await put(ADMIN, services.HAIR_COLOUR, { groups });
      expect(problem(res)).toStrictEqual([400, ErrorCode.VALIDATION]);
      expect(res.body.errors).toStrictEqual([{ field: 'groups', code: 'option_groups_limit' }]);
    }
    expect((await view(services.HAIR_COLOUR)).groups).toHaveLength(2);
  });

  it('Scenario: A group without values — 400 too_small on groups[1].values', async () => {
    const body = await hairColourBody();
    body.groups[1] = { ...body.groups[1]!, values: [] };
    const res = await put(ADMIN, services.HAIR_COLOUR, body);
    expect(problem(res)).toStrictEqual([400, ErrorCode.VALIDATION]);
    expect(res.body.errors).toMatchObject([{ field: 'groups[1].values', code: 'too_small' }]);
  });

  it('Scenario: Two values with one name, two groups with one name — 409 already_exists, nothing saved', async () => {
    const twice = await hairColourBody();
    twice.groups[0]!.values = [
      { id: hc.values.BLACK, name_mm: 'အနက်', name_en: 'Black' },
      { name_mm: 'အနက်', name_en: 'Black' },
    ];
    expect(problem(await put(ADMIN, services.HAIR_COLOUR, twice))).toStrictEqual([
      409,
      ErrorCode.ALREADY_EXISTS,
    ]);
    const groups = await hairColourBody();
    groups.groups[1]!.name_mm = groups.groups[0]!.name_mm;
    expect(problem(await put(ADMIN, services.HAIR_COLOUR, groups))).toStrictEqual([
      409,
      ErrorCode.ALREADY_EXISTS,
    ]);
    const stored = await view(services.HAIR_COLOUR);
    expect(stored.groups[0]?.values.map((v) => v.name_en)).toStrictEqual(['Black', 'Brown']);
    expect(stored.variants).toHaveLength(6);
  });

  it('Scenario: A name held by an archived value is free again', async () => {
    const body = await hairColourBody();
    // Brown is left out (archived) and a new value takes its name in the same write.
    body.groups[0]!.values = [
      { id: hc.values.BLACK, name_mm: 'အနက်', name_en: 'Black' },
      { name_mm: 'အညို', name_en: 'Brown again' },
    ];
    const res = await put(ADMIN, services.HAIR_COLOUR, body);
    expect(res.status).toBe(200);
    expect(res.body.groups[0].values.map((v: { name_en: string }) => v.name_en)).toStrictEqual([
      'Black',
      'Brown again',
    ]);
  });

  it('Scenario: A swap of two names and a chain rename succeed — the names are unique in the end (review of #123)', async () => {
    const before = await view(services.HAIR_COLOUR);
    const swap = await hairColourBody();
    const [black, brown] = swap.groups[0]!.values;
    swap.groups[0]!.values = [
      { ...black!, name_mm: brown!.name_mm, name_en: 'Brown' },
      { ...brown!, name_mm: black!.name_mm, name_en: 'Black' },
    ];
    // Short → Medium's name, Medium → a new name: the first update alone would collide.
    const [short, medium, long] = swap.groups[1]!.values;
    swap.groups[1]!.values = [
      { ...short!, name_mm: medium!.name_mm },
      { ...medium!, name_mm: 'အလွန်ရှည်' },
      long!,
    ];
    const res = await put(ADMIN, services.HAIR_COLOUR, swap);
    expect(res.status).toBe(200);
    expect(
      res.body.groups[0].values.map((v: { id: string; name_en: string }) => [v.id, v.name_en]),
    ).toStrictEqual([
      [hc.values.BLACK, 'Brown'],
      [hc.values.BROWN, 'Black'],
    ]);
    expect(res.body.groups[1].values.map((v: { name_mm: string }) => v.name_mm)).toStrictEqual([
      medium!.name_mm,
      'အလွန်ရှည်',
      long!.name_mm,
    ]);
    // Names changed, ids and prices did not: the same six variants.
    expect(res.body.variants.map((v: { id: string }) => v.id)).toStrictEqual(
      before.variants.map((v) => v.id),
    );
    expect((await view(services.HAIR_COLOUR)).variants).toHaveLength(6);
  });

  it('Scenario: Two groups swap their names in one write', async () => {
    const body = await hairColourBody();
    const [colour, length] = body.groups;
    body.groups = [
      { ...colour!, name_mm: length!.name_mm },
      { ...length!, name_mm: colour!.name_mm },
    ];
    expect((await put(ADMIN, services.HAIR_COLOUR, body)).status).toBe(200);
  });

  it("Scenario: Perm's group id on Hair colour — 404 not_found, options unchanged", async () => {
    const { groupId, shortId } = await newPerm();
    const body = await hairColourBody();
    body.groups[0] = { ...body.groups[0]!, id: groupId };
    expect(problem(await put(ADMIN, services.HAIR_COLOUR, body))).toStrictEqual([
      404,
      ErrorCode.NOT_FOUND,
    ]);
    const other = await hairColourBody();
    other.groups[0]!.values[0] = { ...other.groups[0]!.values[0]!, id: shortId };
    expect(problem(await put(ADMIN, services.HAIR_COLOUR, other))).toStrictEqual([
      404,
      ErrorCode.NOT_FOUND,
    ]);
    expect(await put(ADMIN, '00000000-0000-4000-8000-000000000000', body)).toMatchObject({
      status: 404,
    });
    expect(await activeVariants(services.HAIR_COLOUR)).toBe(6);
  });
});

describe('The variants are regenerated and keep what is unchanged (task 2.3 · P2-RULE-02 · P2-RULE-04 #5 · D-SVC-08)', () => {
  const b3Price = (variant: string) =>
    t.prisma.service_prices.findFirstOrThrow({
      where: { service_variant_id: variant, branch_id: branches.B3 },
    });

  it('Scenario: A new colour adds three combinations — the six earlier keep their ids and prices', async () => {
    const before = await view(services.HAIR_COLOUR);
    const body = await hairColourBody();
    body.groups[0]!.values.push({ name_mm: 'အနီ', name_en: 'Red' });
    const res = await put(ADMIN, services.HAIR_COLOUR, body);
    expect(res.status).toBe(200);
    expect(res.body.variants).toHaveLength(9);
    const ids = res.body.variants.map((v: { id: string }) => v.id);
    for (const variant of before.variants) expect(ids).toContain(variant.id);
    expect((await b3Price(hc.variants.BLACK_SHORT)).price_amount).toBe(25000n);
    const red = res.body.groups[0].values[2].id;
    const redVariants = res.body.variants.filter(
      (v: { value_ids: string[] }) => v.value_ids[0] === red,
    );
    expect(redVariants).toHaveLength(3);
    for (const variant of redVariants) expect(variant.sold_at_branch_ids).toStrictEqual([]);
    expect(
      await t.prisma.service_prices.count({
        where: { service_variant_id: { in: redVariants.map((v: { id: string }) => v.id) } },
      }),
    ).toBe(0);
    expect(res.body.warnings).toStrictEqual([]);
  });

  it('Scenario: A renamed value keeps its combinations — ids and prices', async () => {
    const before = await view(services.HAIR_COLOUR);
    const body = await hairColourBody();
    body.groups[0]!.values[0]!.name_en = 'Natural black';
    const res = await put(ADMIN, services.HAIR_COLOUR, body);
    expect(res.status).toBe(200);
    expect(res.body.groups[0].values[0]).toMatchObject({
      id: hc.values.BLACK,
      name_en: 'Natural black',
    });
    expect(res.body.variants.map((v: { id: string }) => v.id)).toStrictEqual(
      before.variants.map((v: { id: string }) => v.id),
    );
    expect(
      await Promise.all(
        [hc.variants.BLACK_SHORT, hc.variants.BLACK_MEDIUM, hc.variants.BLACK_LONG].map(
          async (id) => (await b3Price(id)).price_amount,
        ),
      ),
    ).toStrictEqual([25000n, 30000n, 35000n]);
  });

  it('Scenario: A reorder changes no variant', async () => {
    const before = await view(services.HAIR_COLOUR);
    const body = await hairColourBody();
    body.groups.reverse();
    body.groups[1]!.values.reverse();
    const res = await put(ADMIN, services.HAIR_COLOUR, body);
    expect(res.status).toBe(200);
    expect(
      res.body.groups.map((g: { sort_order: number; name_en: string }) => [
        g.sort_order,
        g.name_en,
      ]),
    ).toStrictEqual([
      [0, 'Length'],
      [1, 'Colour'],
    ]);
    expect(new Set(res.body.variants.map((v: { id: string }) => v.id))).toStrictEqual(
      new Set(before.variants.map((v: { id: string }) => v.id)),
    );
  });

  it('Scenario: Brown is archived on 05/Oct/2026 — three variants archived, two priced rows end today', async () => {
    const body = await hairColourBody();
    body.groups[0]!.values = [body.groups[0]!.values[0]!];
    const res = await put(ADMIN, services.HAIR_COLOUR, body);
    expect(res.status).toBe(200);
    expect(res.body.variants).toHaveLength(3);
    expect(
      await t.prisma.service_variants.count({
        where: { service_id: services.HAIR_COLOUR, archived_at: { not: null } },
      }),
    ).toBe(3);
    const brown = await t.prisma.service_option_values.findUniqueOrThrow({
      where: { id: hc.values.BROWN },
    });
    expect(brown.archived_at).not.toBeNull();
    for (const variant of [hc.variants.BROWN_SHORT, hc.variants.BROWN_MEDIUM]) {
      const row = await b3Price(variant);
      expect(dayOf(row.effective_to)).toBe('2026-10-05');
      expect(row.archived_at).toBeNull();
    }
    expect((await b3Price(hc.variants.BLACK_SHORT)).price_amount).toBe(25000n);
    expect((await b3Price(hc.variants.BLACK_SHORT)).effective_to).toBeNull();
    expect(res.body.warnings).toHaveLength(1);
    expect(res.body.warnings[0]).toMatchObject({
      code: 'variants_archived_with_prices',
      params: { count: 2 },
    });
    expect(
      res.body.warnings[0].items.map((i: { label_en: string }) => i.label_en).sort(),
    ).toStrictEqual(['Brown · Medium', 'Brown · Short']);
    expect(res.body.warnings[0].items[0].rows[0]).toMatchObject({
      branch_id: branches.B3,
      location_type: 1,
    });
  });

  it('Scenario: A price row starting today is archived instead of closed, a future one too', async () => {
    const today = await addVariantPrice(t.prisma, {
      service_id: services.HAIR_COLOUR,
      service_variant_id: hc.variants.BROWN_LONG,
      branch_id: branches.B3,
      amount: 40000n,
      from: '2026-10-05',
      to: '2026-10-10',
    });
    // Brown · Long had no row: the two rows must not overlap each other (the DB's EXCLUDE on service_prices).
    const future = await addVariantPrice(t.prisma, {
      service_id: services.HAIR_COLOUR,
      service_variant_id: hc.variants.BROWN_LONG,
      branch_id: branches.B3,
      amount: 29000n,
      from: '2026-10-20',
    });
    const body = await hairColourBody();
    body.groups[0]!.values = [body.groups[0]!.values[0]!];
    const res = await put(ADMIN, services.HAIR_COLOUR, body);
    expect(res.status).toBe(200);
    const row = await t.prisma.service_prices.findUniqueOrThrow({ where: { id: today } });
    expect([row.archived_at !== null, dayOf(row.effective_to)]).toStrictEqual([true, '2026-10-10']);
    const later = await t.prisma.service_prices.findUniqueOrThrow({ where: { id: future } });
    expect(later.archived_at).not.toBeNull();
    // Brown · Short and Brown · Medium end today; Brown · Long's two rows are archived: one item each.
    expect(res.body.warnings[0].params.count).toBe(3);
    const longItem = res.body.warnings[0].items.find(
      (item: { label_en: string }) => item.label_en === 'Brown · Long',
    );
    expect(longItem.rows).toHaveLength(2);
  });

  it('Scenario: A closed row that ended before today is left alone and does not make a warning', async () => {
    const old = await addVariantPrice(t.prisma, {
      service_id: services.HAIR_COLOUR,
      service_variant_id: hc.variants.BROWN_LONG,
      branch_id: branches.B3,
      amount: 40000n,
      from: '2026-08-01',
      to: '2026-08-31',
    });
    const body = await hairColourBody();
    body.groups[0]!.values = [body.groups[0]!.values[0]!];
    const res = await put(ADMIN, services.HAIR_COLOUR, body);
    expect(res.body.warnings[0].params.count).toBe(2);
    const row = await t.prisma.service_prices.findUniqueOrThrow({ where: { id: old } });
    expect([row.archived_at, dayOf(row.effective_to)]).toStrictEqual([null, '2026-08-31']);
  });
});

describe('The number of groups cannot change while a combination is priced (task 2.4 · P2-RULE-02)', () => {
  it('Scenario: Removing Length from a priced grid — 422 has_variant_prices, nothing changed', async () => {
    const body = await hairColourBody();
    body.groups.pop();
    const res = await put(ADMIN, services.HAIR_COLOUR, body);
    expect(problem(res)).toStrictEqual([422, ErrorCode.HAS_VARIANT_PRICES]);
    const stored = await view(services.HAIR_COLOUR);
    expect([stored.groups.length, stored.variants.length]).toStrictEqual([2, 6]);
    expect(
      await t.prisma.service_option_groups.count({
        where: { service_id: services.HAIR_COLOUR, archived_at: { not: null } },
      }),
    ).toBe(0);
  });

  it('Scenario: A second group on an unpriced service — the earlier variants are archived, two new ones made', async () => {
    const { id, groupId, shortId, longId } = await newPerm();
    const earlier = (await view(id)).variants.map((v: { id: string }) => v.id);
    const res = await put(ADMIN, id, {
      groups: [
        {
          id: groupId,
          name_mm: 'အရှည်',
          name_en: 'Length',
          values: [
            { id: shortId, name_mm: 'တို' },
            { id: longId, name_mm: 'ရှည်' },
          ],
        },
        { name_mm: 'အမျိုးအစား', name_en: 'Type', values: [{ name_mm: 'ပျော့', name_en: 'Soft' }] },
      ],
    });
    expect(res.status).toBe(200);
    expect(res.body.variants).toHaveLength(2);
    expect(
      res.body.variants.map((v: { id: string }) => v.id).filter((v: string) => earlier.includes(v)),
    ).toStrictEqual([]);
    expect(
      await t.prisma.service_variants.count({
        where: { id: { in: earlier }, archived_at: { not: null } },
      }),
    ).toBe(2);
    expect(res.body.warnings).toStrictEqual([]);
  });

  it('Scenario: A price row that starts in the future blocks the change alone', async () => {
    const { id, groupId, shortId, longId, variantIds } = await newPerm();
    await addVariantPrice(t.prisma, {
      service_id: id,
      service_variant_id: variantIds[0] ?? '',
      branch_id: branches.B3,
      amount: 90000n,
      from: '2026-10-20',
    });
    const body = {
      groups: [
        {
          id: groupId,
          name_mm: 'အရှည်',
          values: [
            { id: shortId, name_mm: 'တို' },
            { id: longId, name_mm: 'ရှည်' },
          ],
        },
        { name_mm: 'အမျိုးအစား', values: [{ name_mm: 'ပျော့' }] },
      ],
    };
    expect(problem(await put(ADMIN, id, body))).toStrictEqual([422, ErrorCode.HAS_VARIANT_PRICES]);
    expect(await activeVariants(id)).toBe(2);
  });

  it('Scenario: A row that ended yesterday does not block', async () => {
    const { id, groupId, shortId, longId, variantIds } = await newPerm();
    await addVariantPrice(t.prisma, {
      service_id: id,
      service_variant_id: variantIds[0] ?? '',
      branch_id: branches.B3,
      amount: 90000n,
      from: '2026-08-01',
      to: '2026-10-04',
    });
    const body = {
      groups: [
        {
          id: groupId,
          name_mm: 'အရှည်',
          values: [
            { id: shortId, name_mm: 'တို' },
            { id: longId, name_mm: 'ရှည်' },
          ],
        },
        { name_mm: 'အမျိုးအစား', values: [{ name_mm: 'ပျော့' }] },
      ],
    };
    expect((await put(ADMIN, id, body)).status).toBe(200);
  });
});

describe('A simple service becomes an option service through the options write (task 2.5 · OS-4 · D-SVC-03)', () => {
  const length = {
    name_mm: 'အရှည်',
    name_en: 'Length',
    values: [
      { name_mm: 'တို', name_en: 'Short' },
      { name_mm: 'ရှည်', name_en: 'Long' },
    ],
  };

  it('Scenario: Hair wash gets a length option — mode 2, 2 variants, the three simple prices end today', async () => {
    const res = await put(ADMIN, services.HAIR_WASH, { groups: [length] });
    expect(res.status).toBe(200);
    expect(res.body.variants).toHaveLength(2);
    expect(
      (await t.prisma.services.findUniqueOrThrow({ where: { id: services.HAIR_WASH } }))
        .pricing_mode,
    ).toBe(2);
    const rows = await t.prisma.service_prices.findMany({
      where: { service_id: services.HAIR_WASH },
      orderBy: { branch_id: 'asc' },
    });
    expect(rows.map((r) => [dayOf(r.effective_to), r.archived_at])).toStrictEqual([
      ['2026-10-05', null],
      ['2026-10-05', null],
      ['2026-10-05', null],
    ]);
    expect(res.body.warnings).toHaveLength(1);
    expect(res.body.warnings[0]).toMatchObject({
      code: 'simple_prices_closed',
      params: { count: 3 },
    });
    expect(
      res.body.warnings[0].items.map((i: { branch_id: string }) => i.branch_id).sort(),
    ).toStrictEqual([branches.B1, branches.B2, branches.B3].sort());
    for (const item of res.body.warnings[0].items)
      expect(item).toStrictEqual({
        branch_id: item.branch_id,
        location_type: 1,
        employee_id: null,
        price_amount: 2000,
      });
  });

  it("Scenario: A barber's own row is closed too — Haircut has Ko Aung's 10,000 at B3", async () => {
    const res = await put(ADMIN, services.HAIRCUT, { groups: [length] });
    expect(res.status).toBe(200);
    expect(res.body.warnings[0]).toMatchObject({
      code: 'simple_prices_closed',
      params: { count: 4 },
    });
    const barber = res.body.warnings[0].items.filter(
      (i: { employee_id: string | null }) => i.employee_id !== null,
    );
    expect(barber).toStrictEqual([
      {
        branch_id: branches.B3,
        location_type: 1,
        employee_id: FIXTURE_IDS.employees.E004,
        price_amount: 10000,
      },
    ]);
    expect(
      await t.prisma.service_prices.count({
        where: { service_id: services.HAIRCUT, effective_to: null, archived_at: null },
      }),
    ).toBe(0);
  });

  it('Scenario: A simple service with no price row switches without a warning', async () => {
    // hard-delete: CG-TEST-09 — test cleanup of the price rows the scenario made
    await t.prisma.service_prices.deleteMany({ where: { service_id: services.HAIR_WASH } });
    const res = await put(ADMIN, services.HAIR_WASH, { groups: [length] });
    expect([res.status, res.body.warnings]).toStrictEqual([200, []]);
    // hard-delete: CG-TEST-09 — test cleanup of the price rows the scenario made
    await t.prisma.service_prices.deleteMany({ where: { service_id: services.HAIR_WASH } });
  });
});

describe('Permission and audit (task 2.8 · ADR-012 · API-PERM-07 · P2-RULE-12 · API-AUD-01)', () => {
  it('Scenario: The admin saves — 200 and one audit row with branch_id NULL', async () => {
    const body = await hairColourBody();
    body.groups[0]!.values.push({ name_mm: 'အနီ', name_en: 'Red' });
    const res = await put(ADMIN, services.HAIR_COLOUR, body);
    expect(res.status).toBe(200);
    const rows = await audits();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      action: 'service.options_set',
      entity_id: services.HAIR_COLOUR,
      branch_id: null,
      actor_user_id: FIXTURE_IDS.users.E001,
    });
  });

  it('Scenario: The B3 manager reads only — 403 company_scope_required, nothing changes', async () => {
    const body = await hairColourBody();
    body.groups[0]!.values.push({ name_mm: 'အနီ', name_en: 'Red' });
    const res = await put(HNIN, services.HAIR_COLOUR, body);
    expect(problem(res)).toStrictEqual([403, ErrorCode.COMPANY_SCOPE_REQUIRED]);
    expect(await activeVariants(services.HAIR_COLOUR)).toBe(6);
    expect(await audits()).toHaveLength(0);
  });

  it('Scenario: A barber has no code — 403 forbidden, context.required service.update', async () => {
    const res = await put(AUNG, services.HAIR_COLOUR, await hairColourBody());
    expect(problem(res)).toStrictEqual([403, ErrorCode.FORBIDDEN]);
    expect(res.body.context).toStrictEqual({ required: 'service.update' });
  });

  it('Scenario: The same body again — 200, the same variant ids, no audit row, no write', async () => {
    const before = await view(services.HAIR_COLOUR);
    const stamp = await t.prisma.service_option_groups.findUniqueOrThrow({
      where: { id: hc.groups.COLOUR },
    });
    const res = await put(ADMIN, services.HAIR_COLOUR, setOf(before));
    expect(res.status).toBe(200);
    expect(res.body.variants.map((v: { id: string }) => v.id)).toStrictEqual(
      before.variants.map((v: { id: string }) => v.id),
    );
    expect(res.body.warnings).toStrictEqual([]);
    expect(await audits()).toHaveLength(0);
    const after = await t.prisma.service_option_groups.findUniqueOrThrow({
      where: { id: hc.groups.COLOUR },
    });
    expect(after.updated_at).toStrictEqual(stamp.updated_at);
  });

  it('Scenario: A refused write leaves no audit row', async () => {
    const body = await hairColourBody();
    body.groups.pop();
    expect((await put(ADMIN, services.HAIR_COLOUR, body)).status).toBe(422);
    expect(await audits()).toHaveLength(0);
  });
});
