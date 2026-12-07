import { ErrorCode } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { addVariantPrice, createPerm, removeService, resetHairColour } from './helpers/options.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-option-services tasks 4.1 and 4.2 — the pricing mode on the service endpoints of add-service-catalogue
// (services-pricing spec "A service created with option pricing brings its options", "An option service returns
// to simple pricing only while no combination is priced", "A simple service becomes an option service only
// through the options write" · P2.SVC.02 / 04 · P2-RULE-02 · design D5). Monday 05/Oct/2026 at 10:00 AM MMT.
const { serviceCategories, services, branches } = FIXTURE_IDS;
const NOW = '2026-10-05T10:00:00+06:30';
const ADMIN = 'E001'; // U Kyaw Zin — company scope

let t: SeededApp;
let cookie = '';
const created: string[] = [];

beforeAll(async () => {
  t = await startSeededApp({ now: new Date(NOW) });
  cookie = (await t.signIn(ADMIN)).cookie;
});
afterAll(() => t.close());
// audit_events is append-only: a test sees only the rows written since it started.
let known = new Set<string>();
beforeEach(async () => {
  known = new Set(
    (await t.prisma.audit_events.findMany({ select: { id: true } })).map((row) => row.id),
  );
});
afterEach(async () => {
  t.clock?.set(new Date(NOW));
  await resetHairColour(t.prisma);
  for (const id of created.splice(0)) await removeService(t.prisma, id);
});

const call = (method: 'post' | 'patch' | 'get', path: string, body?: object) => {
  const request = t.http[method](`/api/v1${path}`).set('Cookie', cookie);
  return method === 'get' ? request : request.send(body ?? {});
};
const detail = async (id: string) => (await call('get', `/services/${id}`)).body;
const edit = async (id: string, body: object) =>
  call('patch', `/services/${id}`, { ...body, expected_updated_at: (await detail(id)).updated_at });
const audits = async (action: string) =>
  (await t.prisma.audit_events.findMany({ where: { action }, orderBy: { id: 'asc' } })).filter(
    (row) => !known.has(row.id),
  );
const permCount = () => t.prisma.services.count({ where: { name_mm: 'ဆံပင်ကောက်' } });

const LENGTH = {
  name_mm: 'အရှည်',
  name_en: 'Length',
  values: [
    { name_mm: 'တို', name_en: 'Short' },
    { name_mm: 'ရှည်', name_en: 'Long' },
  ],
};
const PERM = (extra: object = {}) => ({
  category_id: serviceCategories.SERVICES,
  name_mm: 'ဆံပင်ကောက်',
  name_en: 'Perm',
  pricing_mode: 2,
  branches: [{ branch_id: branches.B3, sold: true, duration_minutes: 120 }],
  ...extra,
});

describe('POST /v1/services with pricing_mode 2 (task 4.1 · P2.SVC.02 · P2-RULE-02)', () => {
  it('Scenario: Perm is created with its options — 201, pricing_mode 2, two variants', async () => {
    const res = await call('post', '/services', PERM({ options: { groups: [LENGTH] } }));
    expect(res.status).toBe(201);
    created.push(res.body.id);
    expect(res.body.pricing_mode).toBe(2);
    expect(res.body.options.groups).toHaveLength(1);
    expect(res.body.options.variants).toHaveLength(2);
    expect(
      res.body.options.groups[0].values.map((v: { name_en: string }) => v.name_en),
    ).toStrictEqual(['Short', 'Long']);
    // One audit row for the create, with the options inside; the options write adds none of its own.
    const [row] = await audits('service.create');
    expect(row?.entity_id).toBe(res.body.id);
    expect(await audits('service.options_set')).toHaveLength(0);
  });

  it('Scenario: Option pricing without options — 422 options_required and no Perm', async () => {
    const res = await call('post', '/services', PERM());
    expect([res.status, res.body.code]).toStrictEqual([422, ErrorCode.OPTIONS_REQUIRED]);
    expect(await permCount()).toBe(0);
    expect(await audits('service.create')).toHaveLength(0);
  });

  it('the rules of the options write apply: two groups limit, a repeated name — nothing is created', async () => {
    const three = await call(
      'post',
      '/services',
      PERM({
        options: {
          groups: [LENGTH, { ...LENGTH, name_mm: 'အရောင်' }, { ...LENGTH, name_mm: 'ပုံစံ' }],
        },
      }),
    );
    expect([three.status, three.body.errors?.[0]?.code]).toStrictEqual([
      400,
      ErrorCode.OPTION_GROUPS_LIMIT,
    ]);
    const twice = await call(
      'post',
      '/services',
      PERM({
        options: {
          groups: [{ ...LENGTH, values: [LENGTH.values[0], LENGTH.values[0]] }],
        },
      }),
    );
    expect([twice.status, twice.body.code]).toStrictEqual([409, ErrorCode.ALREADY_EXISTS]);
    expect(await permCount()).toBe(0);
  });

  it('a SIMPLE service ignores an options member — no groups are written', async () => {
    const res = await call(
      'post',
      '/services',
      PERM({ pricing_mode: 1, options: { groups: [LENGTH] } }),
    );
    expect(res.status).toBe(201);
    created.push(res.body.id);
    expect(res.body.options).toStrictEqual({ groups: [], variants: [] });
  });
});

describe('PATCH /v1/services/{id} pricing_mode (task 4.2 · P2.SVC.04 · P2-RULE-02 · reading 8)', () => {
  it('Scenario: The mode is not switched by the service update — Shave 2 is 422 use_options_endpoint', async () => {
    const res = await edit(services.SHAVE, { pricing_mode: 2 });
    expect([res.status, res.body.code]).toStrictEqual([422, ErrorCode.USE_OPTIONS_ENDPOINT]);
    expect((await detail(services.SHAVE)).pricing_mode).toBe(1);
  });

  it('Scenario: Hair colour is priced — 422 has_variant_prices, mode 2 and 6 variants stay', async () => {
    const res = await edit(services.HAIR_COLOUR, { pricing_mode: 1 });
    expect([res.status, res.body.code]).toStrictEqual([422, ErrorCode.HAS_VARIANT_PRICES]);
    const after = await detail(services.HAIR_COLOUR);
    expect([after.pricing_mode, after.options.variants.length]).toStrictEqual([2, 6]);
    expect(await audits('service.update')).toHaveLength(0);
  });

  it('Scenario: Perm has no price yet — 200 with mode 1 and the options empty', async () => {
    const perm = await createPerm(t.prisma);
    created.push(perm.id);
    const res = await edit(perm.id, { pricing_mode: 1 });
    expect(res.status).toBe(200);
    expect(res.body.pricing_mode).toBe(1);
    const options = (await call('get', `/services/${perm.id}/options`)).body;
    expect(options).toStrictEqual({ groups: [], variants: [] });
    // The rows are archived, not deleted (D-DAT-05).
    expect(await t.prisma.service_variants.count({ where: { service_id: perm.id } })).toBe(2);
    expect(
      await t.prisma.service_variants.count({ where: { service_id: perm.id, archived_at: null } }),
    ).toBe(0);
    const [row] = await audits('service.update');
    expect(row?.entity_id).toBe(perm.id);
    expect(row?.after_data).toMatchObject({ pricing_mode: 1 });
  });

  it('a price row that starts later blocks the switch; a row that ended yesterday does not', async () => {
    const perm = await createPerm(t.prisma);
    created.push(perm.id);
    const [variant] = perm.variantIds;
    if (variant === undefined) throw new Error('Perm has no variant');
    const price = {
      service_id: perm.id,
      service_variant_id: variant,
      branch_id: branches.B3,
      amount: 40_000n,
    };
    await addVariantPrice(t.prisma, { ...price, from: '2026-11-01' });
    const blocked = await edit(perm.id, { pricing_mode: 1 });
    expect([blocked.status, blocked.body.code]).toStrictEqual([422, ErrorCode.HAS_VARIANT_PRICES]);
    expect((await detail(perm.id)).pricing_mode).toBe(2);
    // hard-delete: CG-TEST-09 — test cleanup of the row the test created
    await t.prisma.service_prices.deleteMany({ where: { service_id: perm.id } });
    await addVariantPrice(t.prisma, { ...price, from: '2026-09-01', to: '2026-10-04' });
    const free = await edit(perm.id, { pricing_mode: 1 });
    expect(free.status).toBe(200);
  });

  it('2 on a service that is already OPTIONS changes nothing — 200, no audit row', async () => {
    const res = await edit(services.HAIR_COLOUR, { pricing_mode: 2 });
    expect([res.status, res.body.pricing_mode]).toStrictEqual([200, 2]);
    expect(res.body.options.variants).toHaveLength(6);
    expect(await audits('service.update')).toHaveLength(0);
  });
});
