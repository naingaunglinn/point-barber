import { CommissionPlanStatus, businessDateOf } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import {
  buildAssignment,
  buildCommissionPlan,
  buildFinalizedRun,
  FLAT_TIERS,
} from './builders/commission.js';
import { grantCommissionRole } from './helpers/commission-roles.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-commission-plans tasks 3.5 – 3.7 — specs "Set an assignment", "Back-dating stops at the last finalized
// period", "Scope rules of an assignment" and "An INACTIVE or archived plan cannot be newly assigned"
// (P5.CPA.02 · P5-RULE-03 · P5-RULE-10 · P2-RULE-04), written before the route. Monday 05/Oct/2026, 10:00 AM
// MMT, on the base seed that holds "Point ပုံမှန်". Ko Aung (E004) and Ko Min (E005) work at B3, U Kyaw Zin
// (E001) at B1, B2 and B3, Ko Naing (E009) at B3 until 30/Sep.
type Caller = { readonly cookie: string };
let t: SeededApp;
let kyawZin: Caller;
// Ko Naing (E006) holds `commission.assign` at company scope for the scenarios whose target is U Kyaw Zin:
// he may not assign himself (P5-RULE-18 · C11).
let other: Caller;
const POINT = 'Point ပုံမှန်';
const { branches, employees, users } = FIXTURE_IDS;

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
  // hard-delete: CG-TEST-09 — test rows only
  await t.prisma.payroll_runs.deleteMany({});
  // hard-delete: CG-TEST-09 — test rows only; audit_events is append-only and is not touched
  await t.prisma.commission_plan_tiers.deleteMany({
    where: { commission_plans: { name_mm: { not: POINT } } },
  });
  // hard-delete: CG-TEST-09 — test rows only; audit_events is append-only and is not touched
  await t.prisma.commission_plans.deleteMany({ where: { name_mm: { not: POINT } } });
});

type Body = Record<string, unknown>;
const setAs = (caller: Caller, body: Body) =>
  t.http.post('/api/v1/employee-commission-plans').set('Cookie', caller.cookie).send(body);
const set = (body: Body) => setAs(kyawZin, body);
const auditOf = (res: { headers: Record<string, unknown> }) =>
  t.prisma.audit_events.findMany({ where: { request_id: res.headers['x-request-id'] as string } });
const pointId = async () =>
  (await t.prisma.commission_plans.findFirstOrThrow({ where: { name_mm: POINT } })).id;
const rowsOf = (employee: keyof typeof employees) =>
  t.prisma.employee_commission_plans.findMany({
    where: { employee_id: employees[employee] },
    orderBy: { effective_from: 'asc' },
  });
const day = (value: Date | null) => (value === null ? null : businessDateOf(value));

describe('add-commission-plans · commission · Set an assignment', () => {
  it('Scenario: First assignment — 201, open, all branches, assigned_by the caller, audit commission.assign', async () => {
    const plan = await pointId();
    const res = await set({
      employee_id: employees.E004,
      commission_plan_id: plan,
      effective_from: '2026-09-01',
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      employee: { id: employees.E004, employee_code: 'E004' },
      commission_plan: { id: plan, name_mm: POINT },
      branch_id: null,
      effective_from: '2026-09-01',
      effective_to: null,
      assigned_by: { user_id: users.E001 },
      used: false,
    });
    const [audit, ...others] = await auditOf(res);
    expect(others).toStrictEqual([]);
    expect(audit).toMatchObject({
      action: 'commission.assign',
      entity_type: 'employee_commission_plans',
      entity_id: res.body.id,
      branch_id: null,
    });
    expect(audit?.after_data).toMatchObject({ closed_previous: null });
  });

  it('Scenario: A later plan closes the earlier row — closed_previous names it with a null end', async () => {
    const point = await pointId();
    const { planId: v2 } = await buildCommissionPlan(t.prisma, { name: 'Point v2' });
    const earlier = await buildAssignment(t.prisma, {
      employee: 'E004',
      plan: point,
      from: '2026-09-01',
    });
    const res = await set({
      employee_id: employees.E004,
      commission_plan_id: v2,
      effective_from: '2026-10-01',
    });
    expect(res.status).toBe(201);
    expect(res.body.effective_to).toBeNull();
    const rows = await rowsOf('E004');
    expect(rows.map((row) => [row.id, day(row.effective_to)])).toStrictEqual([
      [earlier, '2026-09-30'],
      [res.body.id, null],
    ]);
    const [audit] = await auditOf(res);
    expect(audit?.after_data).toMatchObject({
      closed_previous: { id: earlier, effective_to_before: null },
    });
  });

  it('Scenario: Same start date updates in place — 200, same id; a third identical call changes nothing', async () => {
    const point = await pointId();
    const { planId: v2 } = await buildCommissionPlan(t.prisma, { name: 'Point v2' });
    const first = await set({
      employee_id: employees.E004,
      commission_plan_id: point,
      effective_from: '2026-10-01',
    });
    expect(first.status).toBe(201);
    const second = await set({
      employee_id: employees.E004,
      commission_plan_id: v2,
      effective_from: '2026-10-01',
    });
    expect(second.status).toBe(200);
    expect(second.body.id).toBe(first.body.id);
    expect(second.body.commission_plan.id).toBe(v2);
    expect((await auditOf(second))[0]?.action).toBe('commission.assignment_update');
    const third = await set({
      employee_id: employees.E004,
      commission_plan_id: v2,
      effective_from: '2026-10-01',
    });
    expect(third.status).toBe(200);
    expect(third.body.updated_at).toBe(second.body.updated_at);
    expect(await auditOf(third)).toStrictEqual([]);
    expect(await rowsOf('E004')).toHaveLength(1);
  });

  it('Scenario: A row inserted before a later one ends the day before it', async () => {
    const point = await pointId();
    await buildAssignment(t.prisma, { employee: 'E005', plan: point, from: '2026-11-01' });
    const res = await set({
      employee_id: employees.E005,
      commission_plan_id: point,
      effective_from: '2026-10-10',
    });
    expect(res.status).toBe(201);
    expect(res.body.effective_to).toBe('2026-10-31');
  });

  it('Scenario: Explicit end — 201 when it stays before the later row, 409 assignment_overlap when it reaches it', async () => {
    const point = await pointId();
    await buildAssignment(t.prisma, { employee: 'E005', plan: point, from: '2026-11-01' });
    const ok = await set({
      employee_id: employees.E005,
      commission_plan_id: point,
      effective_from: '2026-10-10',
      effective_to: '2026-10-20',
    });
    expect(ok.status).toBe(201);
    expect(ok.body.effective_to).toBe('2026-10-20');
    const reaching = await set({
      employee_id: employees.E005,
      commission_plan_id: point,
      effective_from: '2026-10-25',
      effective_to: '2026-11-05',
    });
    expect(reaching.status).toBe(409);
    expect(reaching.body.code).toBe('assignment_overlap');
    expect(await rowsOf('E005')).toHaveLength(2);
  });

  it('Scenario: effective_to before effective_from — 400 validation, nothing written', async () => {
    const res = await set({
      employee_id: employees.E005,
      commission_plan_id: await pointId(),
      effective_from: '2026-10-10',
      effective_to: '2026-10-09',
    });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('validation');
    expect(await rowsOf('E005')).toStrictEqual([]);
  });

  it.each([
    [1000, 201],
    [1001, 400],
  ])('Scenario: Note limit — %i characters is %i', async (length, status) => {
    const res = await set({
      employee_id: employees.E005,
      commission_plan_id: await pointId(),
      effective_from: '2026-10-01',
      note: 'n'.repeat(length),
    });
    expect(res.status).toBe(status);
    if (status === 400) expect(res.body.code).toBe('validation');
  });
});

describe('add-commission-plans · commission · Back-dating stops at the last finalized period', () => {
  it.each([
    ['2026-09-30', 'inside the finalized September'],
    ['2026-08-15', 'before the finalized period'],
  ])(
    'Scenario: %s — 423 payroll_finalized with the September run, nothing written (%s)',
    async (from) => {
      const run = await buildFinalizedRun(t.prisma);
      const res = await set({
        employee_id: employees.E005,
        commission_plan_id: await pointId(),
        effective_from: from,
      });
      expect(res.status).toBe(423);
      expect(res.body.code).toBe('payroll_finalized');
      expect(res.body.context).toMatchObject({
        run_id: run,
        period: { start: '2026-09-01', end: '2026-09-30' },
        status: 3,
      });
      expect(await rowsOf('E005')).toStrictEqual([]);
      expect(await auditOf(res)).toStrictEqual([]);
    },
  );

  it('Scenario: First open day — 1/Oct is 201 with September FINALIZED', async () => {
    await buildFinalizedRun(t.prisma);
    const res = await set({
      employee_id: employees.E005,
      commission_plan_id: await pointId(),
      effective_from: '2026-10-01',
    });
    expect(res.status).toBe(201);
  });

  it('Scenario: A PAID run freezes too; a CANCELLED and a DRAFT run do not', async () => {
    await buildFinalizedRun(t.prisma, { start: '2026-08-01', end: '2026-08-31', status: 5 });
    await buildFinalizedRun(t.prisma, { status: 0 });
    await buildFinalizedRun(t.prisma, { start: '2026-10-01', end: '2026-10-31', status: 1 });
    const plan = await pointId();
    const frozen = await set({
      employee_id: employees.E005,
      commission_plan_id: plan,
      effective_from: '2026-08-31',
    });
    expect(frozen.status).toBe(423);
    const open = await set({
      employee_id: employees.E005,
      commission_plan_id: plan,
      effective_from: '2026-09-01',
    });
    expect(open.status).toBe(201);
  });

  it('Scenario: Back-dated with no finalized run — 14/Sep is 201 on 05/Oct', async () => {
    const res = await set({
      employee_id: employees.E005,
      commission_plan_id: await pointId(),
      effective_from: '2026-09-14',
    });
    expect(res.status).toBe(201);
    expect(res.body.effective_from).toBe('2026-09-14');
  });
});

describe('add-commission-plans · commission · Scope rules of an assignment', () => {
  it('Scenario: Branch the employee does not work at — Ko Aung is B3 only, B1 is 422 not_assigned_to_branch', async () => {
    const res = await set({
      employee_id: employees.E004,
      commission_plan_id: await pointId(),
      branch_id: branches.B1,
      effective_from: '2026-10-01',
    });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('not_assigned_to_branch');
    expect(await rowsOf('E004')).toStrictEqual([]);
  });

  it('Scenario: Assignment already ended — Ko Naing left B3 on 30/Sep, a B3 row from 1/Oct is 422', async () => {
    const res = await set({
      employee_id: employees.E009,
      commission_plan_id: await pointId(),
      branch_id: branches.B3,
      effective_from: '2026-10-01',
    });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('not_assigned_to_branch');
  });

  it('Scenario: A branch row of an assigned branch — 201 with branch_id', async () => {
    const res = await set({
      employee_id: employees.E004,
      commission_plan_id: await pointId(),
      branch_id: branches.B3,
      effective_from: '2026-10-01',
    });
    expect(res.status).toBe(201);
    expect(res.body.branch_id).toBe(branches.B3);
  });

  it('Scenario: All-branch and branch on the same days — 409 assignment_scope_conflict, in both directions', async () => {
    const plan = await pointId();
    await buildAssignment(t.prisma, { employee: 'E004', plan, from: '2026-09-01' });
    const branchRow = await set({
      employee_id: employees.E004,
      commission_plan_id: plan,
      branch_id: branches.B3,
      effective_from: '2026-09-15',
    });
    expect(branchRow.status).toBe(409);
    expect(branchRow.body.code).toBe('assignment_scope_conflict');
    await buildAssignment(t.prisma, {
      employee: 'E001',
      plan,
      from: '2026-09-01',
      branch: branches.B1,
    });
    const allBranch = await setAs(other, {
      employee_id: employees.E001,
      commission_plan_id: plan,
      effective_from: '2026-10-01',
    });
    expect(allBranch.status).toBe(409);
    expect(allBranch.body.code).toBe('assignment_scope_conflict');
  });

  it('Scenario: Two branch rows for different branches — U Kyaw Zin holds B1 and B3, 201', async () => {
    const plan = await pointId();
    await buildAssignment(t.prisma, {
      employee: 'E001',
      plan,
      from: '2026-09-01',
      branch: branches.B1,
    });
    const res = await setAs(other, {
      employee_id: employees.E001,
      commission_plan_id: plan,
      branch_id: branches.B3,
      effective_from: '2026-09-01',
    });
    expect(res.status).toBe(201);
  });

  it('Scenario: Unknown employee, plan or branch — 404 not_found', async () => {
    const unknown = '0199a3f2-0000-7000-8000-00000000dead';
    const plan = await pointId();
    const base = {
      employee_id: employees.E004,
      commission_plan_id: plan,
      effective_from: '2026-10-01',
    };
    for (const body of [
      { ...base, employee_id: unknown },
      { ...base, commission_plan_id: unknown },
      { ...base, branch_id: unknown },
    ]) {
      const res = await set(body);
      expect(res.status).toBe(404);
      expect(res.body.code).toBe('not_found');
    }
    expect(await rowsOf('E004')).toStrictEqual([]);
  });
});

describe('add-commission-plans · commission · An INACTIVE or archived plan cannot be newly assigned', () => {
  it('Scenario: New assignment on an INACTIVE plan — 422 plan_inactive', async () => {
    const { planId } = await buildCommissionPlan(t.prisma, {
      name: 'Point v2',
      status: CommissionPlanStatus.INACTIVE,
    });
    const res = await set({
      employee_id: employees.E005,
      commission_plan_id: planId,
      effective_from: '2026-10-01',
    });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('plan_inactive');
  });

  it('Scenario: An archived plan — 422 plan_inactive; an existing row on a plan that went INACTIVE stays', async () => {
    const { planId } = await buildCommissionPlan(t.prisma, {
      name: 'Flat 12.5',
      tiers: FLAT_TIERS,
      archivedAt: new Date('2026-10-01T09:00:00+06:30'),
    });
    const res = await set({
      employee_id: employees.E005,
      commission_plan_id: planId,
      effective_from: '2026-10-01',
    });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('plan_inactive');
    const point = await pointId();
    const kept = await buildAssignment(t.prisma, {
      employee: 'E004',
      plan: point,
      from: '2026-09-01',
    });
    await t.prisma.commission_plans.update({ where: { id: point }, data: { status: 0 } });
    const list = await t.http
      .get(`/api/v1/employee-commission-plans?employee_id=${employees.E004}`)
      .set('Cookie', kyawZin.cookie);
    expect(list.body.items.map((item: { id: string }) => item.id)).toStrictEqual([kept]);
    await t.prisma.commission_plans.update({ where: { id: point }, data: { status: 1 } });
  });
});
