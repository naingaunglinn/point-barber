import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { buildAssignment, buildCommissionPlan } from './builders/commission.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-commission-plans task 2.4 — spec "Plan detail lists its assignments" (P5.COM.03 · P5-RULE-01), written
// before the route. Monday 05/Oct/2026, 10:00 AM MMT, on the base seed that holds "Point ပုံမှန်".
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
  // hard-delete: CG-TEST-09 — test rows only; audit_events is append-only and is not touched
  await t.prisma.employee_commission_plans.deleteMany({});
  // hard-delete: CG-TEST-09 — test rows only; audit_events is append-only and is not touched
  await t.prisma.commission_plan_tiers.deleteMany({
    where: { commission_plans: { name_mm: { not: POINT } } },
  });
  // hard-delete: CG-TEST-09 — test rows only; audit_events is append-only and is not touched
  await t.prisma.commission_plans.deleteMany({ where: { name_mm: { not: POINT } } });
});

const detail = (id: string) =>
  t.http.get(`/api/v1/commission-plans/${id}`).set('Cookie', kyawZin.cookie);
const pointId = async () =>
  (await t.prisma.commission_plans.findFirstOrThrow({ where: { name_mm: POINT } })).id;

describe('add-commission-plans · commission · Plan detail lists its assignments', () => {
  it('Scenario: Detail with assignments — the current row only, with the employee name and code', async () => {
    const plan = await pointId();
    const open = await buildAssignment(t.prisma, { employee: 'E004', plan, from: '2026-09-01' });
    await buildAssignment(t.prisma, {
      employee: 'E005',
      plan,
      from: '2026-09-01',
      to: '2026-09-30',
    });
    await buildAssignment(t.prisma, {
      employee: 'E007',
      plan,
      from: '2026-10-01',
      archive: { reason: 'Wrong start date' },
    });
    const res = await detail(plan);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: plan, name_mm: POINT, in_use: true });
    expect(res.body.assignments).toHaveLength(1);
    expect(res.body.assignments[0]).toMatchObject({
      id: open,
      employee: { id: expect.any(String), employee_code: 'E004' },
      commission_plan: { id: plan, name_mm: POINT },
      branch_id: null,
      effective_from: '2026-09-01',
      effective_to: null,
      used: false,
      assigned_by: { display_name: expect.any(String) },
    });
    expect(typeof res.body.assignments[0].employee.display_name).toBe('string');
  });

  it('Scenario: Order — effective_from, then id; a future row counts', async () => {
    const { planId } = await buildCommissionPlan(t.prisma, { name: 'Point v2' });
    const later = await buildAssignment(t.prisma, {
      employee: 'E004',
      plan: planId,
      from: '2026-11-01',
    });
    const earlier = await buildAssignment(t.prisma, {
      employee: 'E005',
      plan: planId,
      from: '2026-10-01',
    });
    const res = await detail(planId);
    expect(res.status).toBe(200);
    expect(res.body.assignments.map((row: { id: string }) => row.id)).toStrictEqual([
      earlier,
      later,
    ]);
  });

  it('Scenario: A plan without assignments has an empty list', async () => {
    const res = await detail(await pointId());
    expect(res.status).toBe(200);
    expect(res.body.assignments).toStrictEqual([]);
  });

  it('Scenario: Unknown plan — 404 not_found', async () => {
    const res = await detail('0199a3f2-0000-7000-8000-00000000dead');
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('not_found');
  });
});
