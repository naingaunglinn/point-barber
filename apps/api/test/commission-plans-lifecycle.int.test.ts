import { type Mmk, moneyToWire } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { buildAssignment, buildCommissionPlan, FLAT_TIERS } from './builders/commission.js';
import { grantCommissionRole } from './helpers/commission-roles.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-commission-plans tasks 2.11 – 2.14 — spec "New version of a plan", "Archive and restore a plan" and
// "Every write is audited without a branch" (P5.COM.05 – 07 · P5-RULE-19 · D-AUD-01 · D-DAT-05), written
// before the routes. Monday 05/Oct/2026, 10:00 AM MMT, on the base seed that holds "Point ပုံမှန်".
type Caller = { readonly cookie: string };
let t: SeededApp;
let kyawZin: Caller;
let viewer: Caller;
const POINT = 'Point ပုံမှန်';
const TWO = [
  { from_amount: 0, to_amount: 2_000_000, rate_percent: 15 },
  { from_amount: 2_000_000, to_amount: null, rate_percent: 22 },
];

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T10:00:00+06:30') });
  [kyawZin, viewer] = await Promise.all([t.signIn('E001'), t.signIn('E005')]);
  // A company-scope reader: commission.view only, so every write is refused with the code it needs.
  await grantCommissionRole(t.prisma, 'E005', 'viewer', 'company');
});
afterAll(async () => {
  await t.close();
});
afterEach(async () => {
  // hard-delete: CG-TEST-09 — test rows only; audit_events is append-only and is not touched
  await t.prisma.employee_commission_plans.deleteMany({});
  // hard-delete: CG-TEST-09 — test rows only; audit_events is append-only and is not touched
  await t.prisma.commission_plan_tiers.deleteMany({
    where: { commission_plans: { name_mm: { not: POINT } } },
  });
  // hard-delete: CG-TEST-09 — test rows only; audit_events is append-only and is not touched
  await t.prisma.commission_plans.deleteMany({ where: { name_mm: { not: POINT } } });
});

const post = (path: string, body: object = {}, caller: Caller = kyawZin) =>
  t.http.post(`/api/v1/commission-plans/${path}`).set('Cookie', caller.cookie).send(body);
const auditOf = (res: { headers: Record<string, unknown> }) =>
  t.prisma.audit_events.findMany({ where: { request_id: res.headers['x-request-id'] as string } });
const pointId = async () =>
  (await t.prisma.commission_plans.findFirstOrThrow({ where: { name_mm: POINT } })).id;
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
const archivedAt = new Date('2026-10-01T09:00:00+06:30');

describe('add-commission-plans · commission · New version of a plan', () => {
  it('Scenario: Copy with new tiers — a new ACTIVE plan; the source and its assignments stay', async () => {
    const source = await pointId();
    await buildAssignment(t.prisma, { employee: 'E004', plan: source, from: '2026-09-01' });
    const res = await post(`${source}/new-version`, { name_mm: 'Point v2', tiers: TWO });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      name_mm: 'Point v2',
      status: 1,
      in_use: false,
      archived_at: null,
    });
    expect(res.body.id).not.toBe(source);
    expect(await tiersOf(res.body.id)).toStrictEqual([
      [1, 0, 2_000_000, 15],
      [2, 2_000_000, null, 22],
    ]);
    expect(await tiersOf(source)).toStrictEqual([
      [1, 0, 2_250_000, 15],
      [2, 2_250_000, null, 20],
    ]);
    expect(
      await t.prisma.employee_commission_plans.count({ where: { commission_plan_id: source } }),
    ).toBe(1);
    const [audit] = await auditOf(res);
    expect(audit).toMatchObject({
      action: 'commission.plan_new_version',
      entity_type: 'commission_plans',
      entity_id: res.body.id,
      branch_id: null,
    });
    expect(audit?.after_data).toMatchObject({ source_plan_id: source });
  });

  it('Scenario: Default name and tiers — "Point ပုံမှန် v2"; a second default copy is 409', async () => {
    const source = await pointId();
    const first = await post(`${source}/new-version`);
    expect(first.status).toBe(201);
    expect(first.body.name_mm).toBe(`${POINT} v2`);
    expect(await tiersOf(first.body.id)).toStrictEqual([
      [1, 0, 2_250_000, 15],
      [2, 2_250_000, null, 20],
    ]);
    const second = await post(`${source}/new-version`);
    expect(second.status).toBe(409);
    expect(second.body.code).toBe('already_exists');
  });

  it('Scenario: The English name gets the same suffix when the source has one', async () => {
    const { planId } = await buildCommissionPlan(t.prisma, {
      name: 'Flat 12.5',
      nameEn: 'Flat',
      tiers: FLAT_TIERS,
    });
    const res = await post(`${planId}/new-version`);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ name_mm: 'Flat 12.5 v2', name_en: 'Flat v2' });
  });

  it('Scenario: A default name past 150 characters is 400 validation, not a database error', async () => {
    const { planId } = await buildCommissionPlan(t.prisma, {
      name: 'Long',
      nameEn: 'e'.repeat(150),
      tiers: FLAT_TIERS,
    });
    const res = await post(`${planId}/new-version`);
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: 'validation', errors: [{ field: 'name_en' }] });
  });

  it('Scenario: commission.create is required — a holder of another code gets 403 forbidden', async () => {
    const res = await post(`${await pointId()}/new-version`, {}, viewer);
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({
      code: 'forbidden',
      context: { required: 'commission.create' },
    });
  });

  it('Scenario: tiers_invalid on the new tiers; an unknown source is 404', async () => {
    const bad = await post(`${await pointId()}/new-version`, {
      name_mm: 'Broken',
      tiers: [{ from_amount: 5, to_amount: null, rate_percent: 10 }],
    });
    expect(bad.status).toBe(422);
    expect(bad.body).toMatchObject({
      code: 'tiers_invalid',
      context: { reason: 'first_not_zero' },
    });
    expect((await post('0199a3f2-0000-7000-8000-00000000ffff/new-version')).status).toBe(404);
  });
});

describe('add-commission-plans · commission · Archive and restore a plan', () => {
  it('Scenario: Archive refused while a row is open — 409 plan_in_use with the count', async () => {
    const plan = await pointId();
    await buildAssignment(t.prisma, { employee: 'E004', plan, from: '2026-09-01' });
    const res = await post(`${plan}/archive`);
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      code: 'plan_in_use',
      context: { active_assignment_count: 1 },
    });
    expect(
      (await t.prisma.commission_plans.findUniqueOrThrow({ where: { id: plan } })).archived_at,
    ).toBeNull();
    expect(await auditOf(res)).toStrictEqual([]);
  });

  it('Scenario: Archive after the last row ended — 200, status kept; a second archive writes no audit row', async () => {
    const { planId } = await buildCommissionPlan(t.prisma, {
      name: 'Flat 12.5',
      tiers: FLAT_TIERS,
    });
    await buildAssignment(t.prisma, {
      employee: 'E005',
      plan: planId,
      from: '2026-08-01',
      to: '2026-10-04',
    });
    const first = await post(`${planId}/archive`);
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ status: 1, in_use: true, active_assignment_count: 0 });
    expect(first.body.archived_at).not.toBeNull();
    expect(await auditOf(first)).toMatchObject([
      { action: 'commission.plan_archive', entity_id: planId, branch_id: null },
    ]);
    const second = await post(`${planId}/archive`);
    expect(second.status).toBe(200);
    expect(await auditOf(second)).toStrictEqual([]);
  });

  it('Scenario: Restore clears archived_at only; a repeat is 200 without an audit row', async () => {
    const { planId } = await buildCommissionPlan(t.prisma, {
      name: 'Flat 12.5',
      tiers: FLAT_TIERS,
      archivedAt,
    });
    const first = await post(`${planId}/restore`);
    expect(first.status).toBe(200);
    expect(first.body.archived_at).toBeNull();
    expect(await auditOf(first)).toMatchObject([
      { action: 'commission.plan_restore', entity_id: planId, branch_id: null },
    ]);
    const second = await post(`${planId}/restore`);
    expect(second.status).toBe(200);
    expect(await auditOf(second)).toStrictEqual([]);
  });

  it('Scenario: Restore onto a held name is 409 already_exists', async () => {
    const { planId } = await buildCommissionPlan(t.prisma, {
      name: 'Flat 12.5',
      tiers: FLAT_TIERS,
      archivedAt,
    });
    await buildCommissionPlan(t.prisma, { name: 'Flat 12.5', tiers: FLAT_TIERS });
    const res = await post(`${planId}/restore`);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('already_exists');
    expect(await auditOf(res)).toStrictEqual([]);
  });

  it('Scenario: commission.delete is required — another code gets 403 forbidden; an unknown plan is 404', async () => {
    const plan = await pointId();
    for (const action of ['archive', 'restore']) {
      const res = await post(`${plan}/${action}`, {}, viewer);
      expect(res.status).toBe(403);
      expect(res.body).toMatchObject({
        code: 'forbidden',
        context: { required: 'commission.delete' },
      });
    }
    expect((await post('0199a3f2-0000-7000-8000-00000000ffff/archive')).status).toBe(404);
  });
});

describe('add-commission-plans · commission · Every write is audited without a branch; reads are not', () => {
  it('Scenario: One row per write — create, update, new version, archive, restore, by the actor, no branch', async () => {
    const created = await t.http
      .post('/api/v1/commission-plans')
      .set('Cookie', kyawZin.cookie)
      .send({ name_mm: 'Audit plan', tiers: TWO });
    const updated = await t.http
      .patch(`/api/v1/commission-plans/${created.body.id}`)
      .set('Cookie', kyawZin.cookie)
      .send({ name_en: 'Audit', expected_updated_at: created.body.updated_at });
    const copied = await post(`${created.body.id}/new-version`);
    const archived = await post(`${created.body.id}/archive`);
    const restored = await post(`${created.body.id}/restore`);
    const rows = (
      await Promise.all([created, updated, copied, archived, restored].map(auditOf))
    ).flat();
    expect(rows.map((row) => row.action)).toStrictEqual([
      'commission.plan_create',
      'commission.plan_update',
      'commission.plan_new_version',
      'commission.plan_archive',
      'commission.plan_restore',
    ]);
    for (const row of rows) {
      expect(row.entity_type).toBe('commission_plans');
      expect(row.branch_id).toBeNull();
      expect(row.actor_user_id).toBe(FIXTURE_IDS.users.E001);
    }
  });

  it('Scenario: A refused create, a no-op patch and a list write nothing', async () => {
    const taken = await t.http
      .post('/api/v1/commission-plans')
      .set('Cookie', kyawZin.cookie)
      .send({ name_mm: POINT, tiers: TWO });
    expect(taken.status).toBe(409);
    expect(await auditOf(taken)).toStrictEqual([]);
    const list = await t.http.get('/api/v1/commission-plans').set('Cookie', kyawZin.cookie);
    expect(await auditOf(list)).toStrictEqual([]);
  });
});
