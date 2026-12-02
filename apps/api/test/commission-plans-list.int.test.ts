import { CommissionPlanStatus } from '@point/shared';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { buildAssignment, buildCommissionPlan, FLAT_TIERS } from './builders/commission.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-commission-plans task 2.2 — spec "Plan list is a bounded read with the in-use flags" (P5.COM.01 ·
// D-COM-01 · AD-PAY-04 · CG-PERF-02), written before the route. Monday 05/Oct/2026, 10:00 AM MMT, on the base
// seed that holds "Point ပုံမှန်" (task 1.10). Each scenario removes the plans it made.
type Caller = { readonly cookie: string };
let t: SeededApp;
let kyawZin: Caller;

const POINT = 'Point ပုံမှန်';

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T10:00:00+06:30') });
  kyawZin = await t.signIn('E001');
});
afterAll(async () => {
  await t.close();
});
afterEach(async () => {
  // hard-delete: CG-TEST-09 — removes the plans and assignments this test made (audit_events is not touched)
  await t.prisma.employee_commission_plans.deleteMany({});
  // hard-delete: CG-TEST-09 — test rows only; audit_events is append-only and is not touched
  await t.prisma.commission_plan_tiers.deleteMany({
    where: { commission_plans: { name_mm: { not: POINT } } },
  });
  // hard-delete: CG-TEST-09 — test rows only; audit_events is append-only and is not touched
  await t.prisma.commission_plans.deleteMany({ where: { name_mm: { not: POINT } } });
});

const list = (query = '') =>
  t.http.get(`/api/v1/commission-plans${query}`).set('Cookie', kyawZin.cookie);
const names = (body: { items: { name_mm: string }[] }) => body.items.map((item) => item.name_mm);
const pointId = async () =>
  (await t.prisma.commission_plans.findFirstOrThrow({ where: { name_mm: POINT } })).id;

/** The brief's three plans: Point (seed, ACTIVE), "Point v2" (INACTIVE), "Flat 12.5" (ACTIVE, archived). */
async function threePlans(): Promise<void> {
  await buildCommissionPlan(t.prisma, { name: 'Point v2', status: CommissionPlanStatus.INACTIVE });
  await buildCommissionPlan(t.prisma, {
    name: 'Flat 12.5',
    tiers: FLAT_TIERS,
    archivedAt: new Date('2026-10-01T09:00:00+06:30'),
  });
}

describe('add-commission-plans · commission · Plan list is a bounded read with the in-use flags', () => {
  it('Scenario: Default list — only the ACTIVE, not archived plan', async () => {
    await threePlans();
    const res = await list();
    expect(res.status).toBe(200);
    expect(names(res.body)).toStrictEqual([POINT]);
    expect(res.body.items[0]).toMatchObject({
      status: 1,
      archived_at: null,
      in_use: false,
      active_assignment_count: 0,
      tiers: [
        { tier_order: 1, from_amount: 0, to_amount: 2_250_000, rate_percent: 15 },
        { tier_order: 2, from_amount: 2_250_000, to_amount: null, rate_percent: 20 },
      ],
    });
  });

  it('Scenario: Status and archived filters — three plans in name_mm order; status 2 is 400', async () => {
    await threePlans();
    const all = await list('?status=0&status=1&include_archived=true');
    expect(all.status).toBe(200);
    // The order is the database's own (name_mm, then id): the same ORDER BY as the route.
    const stored = await t.prisma.commission_plans.findMany({
      orderBy: [{ name_mm: 'asc' }, { id: 'asc' }],
      select: { name_mm: true },
    });
    expect(names(all.body)).toStrictEqual(stored.map((plan) => plan.name_mm));
    expect([...names(all.body)].sort()).toStrictEqual(['Flat 12.5', POINT, 'Point v2'].sort());
    expect(names((await list('?status=0')).body)).toStrictEqual(['Point v2']);
    expect([...names((await list('?include_archived=true')).body)].sort()).toStrictEqual(
      ['Flat 12.5', POINT].sort(),
    );
    const bad = await list('?status=2');
    expect(bad.status).toBe(400);
    expect(bad.body.code).toBe('validation');
    expect((await list('?status=')).status).toBe(400);
  });

  it('Scenario: The flags — an open row counts, a row ended on 30/Sep does not', async () => {
    const plan = await pointId();
    await buildAssignment(t.prisma, { employee: 'E004', plan, from: '2026-09-01' });
    await buildAssignment(t.prisma, {
      employee: 'E005',
      plan,
      from: '2026-09-01',
      to: '2026-09-30',
    });
    const res = await list();
    expect(res.body.items[0]).toMatchObject({ in_use: true, active_assignment_count: 1 });
  });

  it('Scenario: Withdrawn and ended rows keep the plan in use with a count of 0', async () => {
    const { planId } = await buildCommissionPlan(t.prisma, {
      name: 'Flat 12.5',
      tiers: FLAT_TIERS,
    });
    await buildAssignment(t.prisma, {
      employee: 'E004',
      plan: planId,
      from: '2026-09-01',
      archive: { reason: 'Wrong start date' },
    });
    await buildAssignment(t.prisma, {
      employee: 'E005',
      plan: planId,
      from: '2026-08-01',
      to: '2026-09-30',
    });
    const res = await list();
    const flat = res.body.items.find((item: { name_mm: string }) => item.name_mm === 'Flat 12.5');
    expect(flat).toMatchObject({ in_use: true, active_assignment_count: 0 });
  });

  it('Scenario: The ceiling — 1,001 plans is 500 internal_error', async () => {
    const company = await t.prisma.companies.findFirstOrThrow({ select: { id: true } });
    const at = new Date('2026-10-05T10:00:00+06:30');
    await t.prisma.commission_plans.createMany({
      data: Array.from({ length: 1_000 }, (_, index) => ({
        id: `0199a3f2-0000-7000-8000-${String(index).padStart(12, '0')}`,
        company_id: company.id,
        name_mm: `Bulk ${index}`,
        created_at: at,
        updated_at: at,
      })),
    });
    // 1,000 bulk rows and the seeded plan are 1,001 non-archived ACTIVE rows: one past the ceiling.
    const res = await list();
    expect(res.status).toBe(500);
    expect(res.body.code).toBe('internal_error');
  });
});
