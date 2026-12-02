import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { buildCommissionPlan, FLAT_TIERS } from './builders/commission.js';
import { grantCommissionRole } from './helpers/commission-roles.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-commission-plans tasks 2.5 and 2.6 — spec "Create a plan" and "Tier rules" (P5.COM.02 · P5-RULE-19 ·
// D-COM-01 · D-DAT-05 · API-SHAPE-05), written before the route. Monday 05/Oct/2026, 10:00 AM MMT, on the base
// seed that holds "Point ပုံမှန်". Each scenario removes the plans it made.
type Caller = { readonly cookie: string };
let t: SeededApp;
let kyawZin: Caller;
let zaw: Caller;

const POINT = 'Point ပုံမှန်';
const TWO = [
  { from_amount: 0, to_amount: 2_000_000, rate_percent: 15 },
  { from_amount: 2_000_000, to_amount: null, rate_percent: 22 },
];
// "Myanmar" typed with a Zawgyi keyboard.
const ZAWGYI = 'အမွတ္ ၃၊ စမ္းသပ္လမ္း';

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T10:00:00+06:30') });
  [kyawZin, zaw] = await Promise.all([t.signIn('E001'), t.signIn('E003')]);
  await grantCommissionRole(t.prisma, 'E003', 'editor', 'B1');
});
afterAll(async () => {
  await t.close();
});
afterEach(async () => {
  // hard-delete: CG-TEST-09 — removes the plans this test made (audit_events is append-only and is not touched)
  await t.prisma.commission_plan_tiers.deleteMany({
    where: { commission_plans: { name_mm: { not: POINT } } },
  });
  // hard-delete: CG-TEST-09 — test rows only; audit_events is append-only and is not touched
  await t.prisma.commission_plans.deleteMany({ where: { name_mm: { not: POINT } } });
});

const create = (body: object, caller: Caller = kyawZin) =>
  t.http.post('/api/v1/commission-plans').set('Cookie', caller.cookie).send(body);
const plans = () => t.prisma.commission_plans.count();
const auditOf = (res: { headers: Record<string, unknown> }) =>
  t.prisma.audit_events.findMany({ where: { request_id: res.headers['x-request-id'] as string } });
const V2 = { name_mm: 'Point v2', tiers: TWO };

describe('add-commission-plans · commission · Create a plan', () => {
  it('Scenario: Create "Point v2" — 201 with two tiers and one audit row', async () => {
    const res = await create({ ...V2, name_en: '  ', description_mm: 'Two tiers' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      name_mm: 'Point v2',
      name_en: null,
      description_mm: 'Two tiers',
      status: 1,
      archived_at: null,
      in_use: false,
      active_assignment_count: 0,
      tiers: [
        { tier_order: 1, from_amount: 0, to_amount: 2_000_000, rate_percent: 15 },
        { tier_order: 2, from_amount: 2_000_000, to_amount: null, rate_percent: 22 },
      ],
    });
    expect(res.body.updated_at).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}\+06:30$/);
    const audit = await auditOf(res);
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      action: 'commission.plan_create',
      entity_type: 'commission_plans',
      entity_id: res.body.id,
      branch_id: null,
    });
    expect(audit[0]?.before_data).toBeNull();
    expect(audit[0]?.after_data).toMatchObject({
      name_mm: 'Point v2',
      tiers: [{ tier_order: 1 }, {}],
    });
  });

  it('Scenario: Name limits — 150 passes, 151 and blank are 400 validation', async () => {
    expect((await create({ ...V2, name_mm: 'a'.repeat(150) })).status).toBe(201);
    for (const name of ['a'.repeat(151), '   ']) {
      const res = await create({ ...V2, name_mm: name });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('validation');
    }
  });

  it('Scenario: Same name twice is 409; an archived name is free again', async () => {
    expect((await create(V2)).status).toBe(201);
    const again = await create(V2);
    expect(again.status).toBe(409);
    expect(again.body.code).toBe('already_exists');
    expect(await auditOf(again)).toStrictEqual([]);

    await buildCommissionPlan(t.prisma, {
      name: 'Flat 12.5',
      tiers: FLAT_TIERS,
      archivedAt: new Date('2026-10-01T09:00:00+06:30'),
    });
    expect((await create({ name_mm: 'Flat 12.5', tiers: TWO })).status).toBe(201);
  });

  it('Scenario: The seeded name is taken', async () => {
    const res = await create({ name_mm: POINT, tiers: TWO });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('already_exists');
  });

  it('Scenario: Zawgyi text is 400 zawgyi_text and nothing is written', async () => {
    const before = await plans();
    const res = await create({ ...V2, name_mm: ZAWGYI });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('zawgyi_text');
    expect(await plans()).toBe(before);
    expect(await auditOf(res)).toStrictEqual([]);
  });

  it('Scenario: A branch-scope holder — 403 company_scope_required, nothing written', async () => {
    const before = await plans();
    const res = await create(V2, zaw);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('company_scope_required');
    expect(await plans()).toBe(before);
    expect(await auditOf(res)).toStrictEqual([]);
  });
});

describe('add-commission-plans · commission · Tier rules — contiguous, progressive, whole kyat', () => {
  const tier = (from: number, to: number | null, rate = 15) => ({
    from_amount: from,
    to_amount: to,
    rate_percent: rate,
  });

  it.each([
    ['first_not_zero', [tier(1_000, null)]],
    ['gap', [tier(0, 2_250_000), tier(2_300_000, null)]],
    ['overlap', [tier(0, 2_250_000), tier(2_000_000, null)]],
    ['last_not_open', [tier(0, 2_250_000), tier(2_250_000, 5_000_000)]],
    ['middle_open', [tier(0, null), tier(2_250_000, null)]],
    ['range_empty', [tier(0, 2_250_000), tier(2_250_000, 2_250_000), tier(2_250_000, null)]],
    ['rate_out_of_range', [tier(0, null, 100.01)]],
    ['rate_decimals', [tier(0, null, 12.505)]],
  ])('Scenario: %s is 422 tiers_invalid and nothing is written', async (reason, tiers) => {
    const before = await plans();
    const res = await create({ name_mm: `Broken ${reason}`, tiers });
    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({ code: 'tiers_invalid', context: { reason } });
    expect(await plans()).toBe(before);
    expect(await auditOf(res)).toStrictEqual([]);
  });

  it('Scenario: Boundaries that pass — 0 %, 100 % and 12.50', async () => {
    for (const [name, rate] of [
      ['Zero', 0],
      ['Hundred', 100],
      ['Half', 12.5],
    ] as const) {
      const res = await create({ name_mm: name, tiers: [tier(0, null, rate)] });
      expect(res.status, name).toBe(201);
      expect(res.body.tiers[0].rate_percent).toBe(rate);
    }
  });

  it('Scenario: Shape errors are 400 — no tiers, 11 tiers, 1500.5 and -1', async () => {
    const eleven = Array.from({ length: 11 }, (_, index) =>
      tier(index * 1_000, index === 10 ? null : (index + 1) * 1_000),
    );
    for (const tiers of [[], eleven, [tier(1500.5, null)], [tier(-1, null)]]) {
      const res = await create({ name_mm: 'Shape', tiers });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('validation');
    }
    expect(await t.prisma.commission_plans.count({ where: { name_mm: 'Shape' } })).toBe(0);
  });
});
