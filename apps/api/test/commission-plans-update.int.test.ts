import { type Mmk, moneyToWire } from '@point/shared';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { buildAssignment, buildCommissionPlan, FLAT_TIERS } from './builders/commission.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';
import { FixedClock } from './helpers/test-app.js';

// add-commission-plans tasks 2.7 – 2.10 — spec "Edit a plan", "A plan is in use once any assignment references
// it" and "Replace the tiers of a never-assigned plan" (P5.COM.04 · API-IDEM-04 · D-DAT-05 · D7 · owner CP1 =
// A · AD-PAY-04 = A), written before the route. Monday 05/Oct/2026: the plan is written at 10:00:00.123 and
// patched at 10:05:00.456. The base seed holds "Point ပုံမှန်"; each scenario removes the plans it made.
type Caller = { readonly cookie: string };
const WROTE = new Date('2026-10-05T10:00:00.123+06:30');
const PATCHED = new Date('2026-10-05T10:05:00.456+06:30');
const WROTE_WIRE = '2026-10-05T10:00:00.123+06:30';
const PATCHED_WIRE = '2026-10-05T10:05:00.456+06:30';
const POINT = 'Point ပုံမှန်';

let t: SeededApp;
let clock: FixedClock;
let kyawZin: Caller;
const tier = (from: number, to: number | null, rate = 15) => ({
  from_amount: from,
  to_amount: to,
  rate_percent: rate,
});

beforeAll(async () => {
  clock = new FixedClock(WROTE);
  t = await startSeededApp({ clock });
  kyawZin = await t.signIn('E001');
});
afterAll(async () => {
  await t.close();
});
afterEach(async () => {
  clock.set(WROTE);
  // hard-delete: CG-TEST-09 — test rows only; audit_events is append-only and is not touched
  await t.prisma.employee_commission_plans.deleteMany({});
  // hard-delete: CG-TEST-09 — test rows only; audit_events is append-only and is not touched
  await t.prisma.commission_plan_tiers.deleteMany({
    where: { commission_plans: { name_mm: { not: POINT } } },
  });
  // hard-delete: CG-TEST-09 — test rows only; audit_events is append-only and is not touched
  await t.prisma.commission_plans.deleteMany({ where: { name_mm: { not: POINT } } });
});

const patch = (id: string, body: object) =>
  t.http.patch(`/api/v1/commission-plans/${id}`).set('Cookie', kyawZin.cookie).send(body);
const auditOf = (res: { headers: Record<string, unknown> }) =>
  t.prisma.audit_events.findMany({ where: { request_id: res.headers['x-request-id'] as string } });
const tiersOf = async (planId: string) =>
  (
    await t.prisma.commission_plan_tiers.findMany({
      where: { commission_plan_id: planId },
      orderBy: { tier_order: 'asc' },
    })
  ).map((row) => [
    row.tier_order,
    moneyToWire(row.from_amount as Mmk),
    row.to_amount === null ? null : moneyToWire(row.to_amount as Mmk),
    Number(row.rate_percent),
  ]);
const planV2 = () => buildCommissionPlan(t.prisma, { name: 'Point v2', at: WROTE });
const flat = () =>
  buildCommissionPlan(t.prisma, { name: 'Flat 12.5', tiers: FLAT_TIERS, at: WROTE });

describe('add-commission-plans · commission · Edit a plan — names, description, status; stale check', () => {
  it('Scenario: Rename and switch off — new updated_at with milliseconds, one audit row', async () => {
    const { planId } = await planV2();
    clock.set(PATCHED);
    const res = await patch(planId, {
      name_mm: 'Point v2.1',
      status: 0,
      expected_updated_at: WROTE_WIRE,
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ name_mm: 'Point v2.1', status: 0, updated_at: PATCHED_WIRE });
    const audit = await auditOf(res);
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      action: 'commission.plan_update',
      entity_type: 'commission_plans',
      entity_id: planId,
      branch_id: null,
      before_data: { name_mm: 'Point v2', status: 1 },
      after_data: { name_mm: 'Point v2.1', status: 0 },
    });
  });

  it('Scenario: Stale tab — 409 conflict and nothing changes', async () => {
    const { planId } = await planV2();
    clock.set(PATCHED);
    expect(
      (await patch(planId, { name_en: 'First', expected_updated_at: WROTE_WIRE })).status,
    ).toBe(200);
    const stale = await patch(planId, { name_en: 'Second', expected_updated_at: WROTE_WIRE });
    expect(stale.status).toBe(409);
    expect(stale.body.code).toBe('conflict');
    expect(await auditOf(stale)).toStrictEqual([]);
    expect(
      (await t.prisma.commission_plans.findUniqueOrThrow({ where: { id: planId } })).name_en,
    ).toBe('First');
  });

  it('Scenario: expected_updated_at is required — 400 validation', async () => {
    const { planId } = await planV2();
    const res = await patch(planId, { name_en: 'x' });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('validation');
  });

  it('Scenario: No change — 200, updated_at kept, no audit row', async () => {
    const { planId } = await planV2();
    clock.set(PATCHED);
    const res = await patch(planId, {
      name_mm: 'Point v2',
      status: 1,
      expected_updated_at: WROTE_WIRE,
    });
    expect(res.status).toBe(200);
    expect(res.body.updated_at).toBe(WROTE_WIRE);
    expect(await auditOf(res)).toStrictEqual([]);
  });

  it('Scenario: Name clash — rename onto another non-archived plan is 409 already_exists', async () => {
    await flat();
    const { planId } = await planV2();
    const res = await patch(planId, { name_mm: 'Flat 12.5', expected_updated_at: WROTE_WIRE });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('already_exists');
    const seeded = await patch(planId, { name_mm: POINT, expected_updated_at: WROTE_WIRE });
    expect(seeded.status).toBe(409);
  });

  it('Scenario: An archived plan is 404; so is an unknown id', async () => {
    const { planId } = await buildCommissionPlan(t.prisma, {
      name: 'Old',
      at: WROTE,
      archivedAt: new Date('2026-10-01T09:00:00+06:30'),
    });
    expect((await patch(planId, { name_en: 'x', expected_updated_at: WROTE_WIRE })).status).toBe(
      404,
    );
    const unknown = await patch('0199a3f2-0000-7000-8000-00000000ffff', {
      name_en: 'x',
      expected_updated_at: WROTE_WIRE,
    });
    expect(unknown.status).toBe(404);
    expect(unknown.body.code).toBe('not_found');
  });

  it('Scenario: Zawgyi text is 400 zawgyi_text', async () => {
    const { planId } = await planV2();
    const res = await patch(planId, {
      name_mm: 'အမွတ္ ၃၊ စမ္းသပ္လမ္း',
      expected_updated_at: WROTE_WIRE,
    });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('zawgyi_text');
  });
});

describe('add-commission-plans · commission · A plan is in use once any assignment references it', () => {
  it('Scenario: Tiers of an assigned plan — 409 plan_in_use with the count; name_en alone is 200', async () => {
    const { planId } = await planV2();
    await buildAssignment(t.prisma, { employee: 'E004', plan: planId, from: '2026-09-01' });
    const refused = await patch(planId, {
      tiers: [tier(0, null)],
      expected_updated_at: WROTE_WIRE,
    });
    expect(refused.status).toBe(409);
    expect(refused.body).toMatchObject({
      code: 'plan_in_use',
      context: { active_assignment_count: 1 },
    });
    expect(await tiersOf(planId)).toStrictEqual([
      [1, 0, 2_000_000, 15],
      [2, 2_000_000, null, 22],
    ]);
    clock.set(PATCHED);
    const named = await patch(planId, {
      name_en: 'Point standard',
      expected_updated_at: WROTE_WIRE,
    });
    expect(named.status).toBe(200);
    expect(named.body).toMatchObject({ name_en: 'Point standard', in_use: true });
  });

  it('Scenario: Only a withdrawn assignment — tiers 409 with count 0', async () => {
    const { planId } = await planV2();
    await buildAssignment(t.prisma, {
      employee: 'E004',
      plan: planId,
      from: '2026-09-01',
      archive: { reason: 'Wrong start date' },
    });
    const res = await patch(planId, { tiers: [tier(0, null)], expected_updated_at: WROTE_WIRE });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      code: 'plan_in_use',
      context: { active_assignment_count: 0 },
    });
  });

  it('Scenario: An ended assignment still freezes the tiers', async () => {
    const { planId } = await planV2();
    await buildAssignment(t.prisma, {
      employee: 'E005',
      plan: planId,
      from: '2026-08-01',
      to: '2026-09-30',
    });
    const res = await patch(planId, { tiers: [tier(0, null)], expected_updated_at: WROTE_WIRE });
    expect(res.status).toBe(409);
    expect(res.body.context).toMatchObject({ active_assignment_count: 0 });
  });

  it('Scenario: Description and status stay editable on an assigned plan', async () => {
    const { planId } = await planV2();
    await buildAssignment(t.prisma, { employee: 'E004', plan: planId, from: '2026-09-01' });
    clock.set(PATCHED);
    const described = await patch(planId, {
      description_mm: 'Standard',
      expected_updated_at: WROTE_WIRE,
    });
    expect(described.status).toBe(200);
    const off = await patch(planId, { status: 0, expected_updated_at: described.body.updated_at });
    expect(off.status).toBe(200);
    expect(off.body.status).toBe(0);
    expect(await tiersOf(planId)).toStrictEqual([
      [1, 0, 2_000_000, 15],
      [2, 2_000_000, null, 22],
    ]);
  });
});

describe('add-commission-plans · commission · Replace the tiers of a never-assigned plan', () => {
  it('Scenario: A new tier list — the single tier is updated, then tier 2 inserted; before-image in the audit row', async () => {
    const { planId } = await flat();
    clock.set(PATCHED);
    const res = await patch(planId, {
      tiers: [tier(0, 1_000_000, 10), tier(1_000_000, null, 12.5)],
      expected_updated_at: WROTE_WIRE,
    });
    expect(res.status).toBe(200);
    expect(await tiersOf(planId)).toStrictEqual([
      [1, 0, 1_000_000, 10],
      [2, 1_000_000, null, 12.5],
    ]);
    const [audit] = await auditOf(res);
    expect(audit?.action).toBe('commission.plan_update');
    expect(audit?.before_data).toMatchObject({
      tiers: [{ tier_order: 1, from_amount: 0, to_amount: null, rate_percent: 12.5 }],
    });
    expect(audit?.after_data).toMatchObject({ tiers: [{ tier_order: 1 }, { tier_order: 2 }] });
  });

  it('Scenario: Fewer tiers — tier 2 is deleted, tier 1 becomes open; both old tiers are in the audit row', async () => {
    const { planId } = await planV2();
    clock.set(PATCHED);
    const res = await patch(planId, {
      tiers: [tier(0, null, 15)],
      expected_updated_at: WROTE_WIRE,
    });
    expect(res.status).toBe(200);
    expect(await tiersOf(planId)).toStrictEqual([[1, 0, null, 15]]);
    const [audit] = await auditOf(res);
    expect((audit?.before_data as { tiers: unknown[] }).tiers).toHaveLength(2);
  });

  it('Scenario: The reverse order is refused by the exclusion constraint (a test-only run)', async () => {
    const { planId } = await planV2();
    await expect(
      t.prisma.commission_plan_tiers.updateMany({
        where: { commission_plan_id: planId, tier_order: 1 },
        data: { to_amount: null },
      }),
    ).rejects.toThrow();
  });

  it('Scenario: The first boundary moves up, then down', async () => {
    const { planId } = await planV2();
    clock.set(PATCHED);
    const up = await patch(planId, {
      tiers: [tier(0, 2_500_000, 15), tier(2_500_000, null, 22)],
      expected_updated_at: WROTE_WIRE,
    });
    expect(up.status).toBe(200);
    expect(await tiersOf(planId)).toStrictEqual([
      [1, 0, 2_500_000, 15],
      [2, 2_500_000, null, 22],
    ]);
    const down = await patch(planId, {
      tiers: [tier(0, 1_500_000, 15), tier(1_500_000, null, 22)],
      expected_updated_at: PATCHED_WIRE,
    });
    expect(down.status).toBe(200);
    expect(await tiersOf(planId)).toStrictEqual([
      [1, 0, 1_500_000, 15],
      [2, 1_500_000, null, 22],
    ]);
  });

  it('Scenario: One boundary up and one down — three tiers, no statement overlaps', async () => {
    const { planId } = await buildCommissionPlan(t.prisma, {
      name: 'Three',
      at: WROTE,
      tiers: [
        { from: 0, to: 1_000_000, rate: 10 },
        { from: 1_000_000, to: 2_000_000, rate: 15 },
        { from: 2_000_000, to: null, rate: 20 },
      ],
    });
    clock.set(PATCHED);
    const res = await patch(planId, {
      tiers: [tier(0, 1_500_000, 10), tier(1_500_000, 1_800_000, 15), tier(1_800_000, null, 20)],
      expected_updated_at: WROTE_WIRE,
    });
    expect(res.status).toBe(200);
    expect(await tiersOf(planId)).toStrictEqual([
      [1, 0, 1_500_000, 10],
      [2, 1_500_000, 1_800_000, 15],
      [3, 1_800_000, null, 20],
    ]);
  });

  it('Scenario: A broken new list is 422 tiers_invalid and the tiers stay', async () => {
    const { planId } = await planV2();
    const res = await patch(planId, {
      tiers: [tier(0, 2_000_000), tier(2_100_000, null)],
      expected_updated_at: WROTE_WIRE,
    });
    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({ code: 'tiers_invalid', context: { reason: 'gap' } });
    expect(await tiersOf(planId)).toStrictEqual([
      [1, 0, 2_000_000, 15],
      [2, 2_000_000, null, 22],
    ]);
  });
});
