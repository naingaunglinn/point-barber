import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { buildAssignment, buildCommissionPlan } from './builders/commission.js';
import { grantCommissionRole } from './helpers/commission-roles.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-commission-plans task 3.15 — spec "Nobody changes their own commission assignment" (P5-RULE-18 · C11 ·
// owner CP2 = refuse), written before the guard. U Kyaw Zin is E001; Ko Naing (E006) holds a test role with
// `commission.assign` at company scope. Monday 05/Oct/2026, 10:00 AM MMT.
type Caller = { readonly cookie: string };
let t: SeededApp;
let kyawZin: Caller;
let other: Caller;
const POINT = 'Point ပုံမှန်';
const { employees } = FIXTURE_IDS;

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T10:00:00+06:30') });
  kyawZin = await t.signIn('E001');
  other = await t.signIn('E006');
  await grantCommissionRole(t.prisma, 'E006', 'assign', 'company');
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

const pointId = async () =>
  (await t.prisma.commission_plans.findFirstOrThrow({ where: { name_mm: POINT } })).id;
const rowsOf = (employee: string) =>
  t.prisma.employee_commission_plans.findMany({ where: { employee_id: employee } });
const auditsOf = (res: { headers: Record<string, unknown> }) =>
  t.prisma.audit_events.findMany({ where: { request_id: res.headers['x-request-id'] as string } });
const refused = async (res: {
  status: number;
  body: { code?: string };
  headers: Record<string, unknown>;
}) => {
  expect([res.status, res.body.code]).toStrictEqual([422, 'self_action']);
  expect(await auditsOf(res)).toHaveLength(0);
};

describe('add-commission-plans · commission · Nobody changes their own commission assignment', () => {
  it('Scenario: The Admin sets his own plan — 422 self_action and nothing is written', async () => {
    const res = await t.http
      .post('/api/v1/employee-commission-plans')
      .set('Cookie', kyawZin.cookie)
      .send({
        employee_id: employees.E001,
        commission_plan_id: await pointId(),
        effective_from: '2026-10-01',
      });
    await refused(res);
    expect(await rowsOf(employees.E001)).toHaveLength(0);
  });

  it('Scenario: End, change or withdraw one’s own row — each answer is 422 self_action and the row is unchanged', async () => {
    const point = await pointId();
    const { planId: v2 } = await buildCommissionPlan(t.prisma, { name: 'Point v2' });
    const id = await buildAssignment(t.prisma, {
      employee: 'E001',
      plan: point,
      from: '2026-10-01',
    });
    const stored = await t.prisma.employee_commission_plans.findUniqueOrThrow({ where: { id } });
    const stamp = stored.updated_at.toISOString();
    for (const body of [{ effective_to: '2026-10-31' }, { commission_plan_id: v2 }]) {
      await refused(
        await t.http
          .patch(`/api/v1/employee-commission-plans/${id}`)
          .set('Cookie', kyawZin.cookie)
          .send({ expected_updated_at: stamp, ...body }),
      );
    }
    await refused(
      await t.http
        .post(`/api/v1/employee-commission-plans/${id}/withdraw`)
        .set('Cookie', kyawZin.cookie)
        .send({ reason: 'Wrong start date' }),
    );
    expect(
      await t.prisma.employee_commission_plans.findUniqueOrThrow({ where: { id } }),
    ).toStrictEqual(stored);
  });

  it('Scenario: Another Admin does it — a second holder of commission.assign sets E001, U Kyaw Zin sets Ko Aung, both 201', async () => {
    const plan = await pointId();
    const forOwner = await t.http
      .post('/api/v1/employee-commission-plans')
      .set('Cookie', other.cookie)
      .send({
        employee_id: employees.E001,
        commission_plan_id: plan,
        effective_from: '2026-10-01',
      });
    expect(forOwner.status).toBe(201);
    const forAung = await t.http
      .post('/api/v1/employee-commission-plans')
      .set('Cookie', kyawZin.cookie)
      .send({
        employee_id: employees.E004,
        commission_plan_id: plan,
        effective_from: '2026-10-01',
      });
    expect(forAung.status).toBe(201);
  });

  it('Scenario: Reading one’s own assignment — GET with employee_id of E001 is 200', async () => {
    await buildAssignment(t.prisma, {
      employee: 'E001',
      plan: await pointId(),
      from: '2026-10-01',
    });
    const res = await t.http
      .get(`/api/v1/employee-commission-plans?employee_id=${employees.E001}`)
      .set('Cookie', kyawZin.cookie);
    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(1);
  });
});
