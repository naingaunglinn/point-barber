import { randomUUID } from 'node:crypto';

import { businessDateOf } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { buildAssignment, buildCommissionPlan, FLAT_TIERS } from './builders/commission.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-commission-plans tasks 3.13 and 3.14 — spec "Concurrent assignment writes for one employee are
// serialised" (P5-RULE-03 · P5-RULE-10 · API-IDEM-05 · API-IDEM-06 · CG-DB-07): two connections at once, and
// a lock held open by the test. Monday 05/Oct/2026, 10:00 AM MMT.
type Caller = { readonly cookie: string };
let t: SeededApp;
let kyawZin: Caller;
const POINT = 'Point ပုံမှန်';
const NOW = '2026-10-05T10:00:00+06:30';
const { branches, employees, users } = FIXTURE_IDS;
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

beforeAll(async () => {
  t = await startSeededApp({ now: new Date(NOW) });
  kyawZin = await t.signIn('E001');
});
afterAll(async () => {
  await t.close();
});
afterEach(async () => {
  // hard-delete: CG-TEST-09 — test rows only; child rows go first
  await t.prisma.payroll_runs.deleteMany({});
  // hard-delete: CG-TEST-09 — test rows only; audit_events is append-only and is not touched
  await t.prisma.employee_commission_plans.deleteMany({});
  // hard-delete: CG-TEST-09 — test rows only; audit_events is append-only and is not touched
  await t.prisma.commission_plan_tiers.deleteMany({
    where: { commission_plans: { name_mm: { not: POINT } } },
  });
  // hard-delete: CG-TEST-09 — test rows only; audit_events is append-only and is not touched
  await t.prisma.commission_plans.deleteMany({ where: { name_mm: { not: POINT } } });
});

type Body = Record<string, unknown>;
const set = (body: Body) =>
  t.http.post('/api/v1/employee-commission-plans').set('Cookie', kyawZin.cookie).send(body);
const pointId = async () =>
  (await t.prisma.commission_plans.findFirstOrThrow({ where: { name_mm: POINT } })).id;
const rowsOf = (employee: string) =>
  t.prisma.employee_commission_plans.findMany({
    where: { employee_id: employee, archived_at: null },
    orderBy: { effective_from: 'asc' },
  });

describe('add-commission-plans · commission · Concurrent assignment writes (part 1)', () => {
  it('Scenario: Two assignments at once — both accepted with the earlier row closed, or the second is 409; never an overlap', async () => {
    const plan = await pointId();
    const results = await Promise.all([
      set({ employee_id: employees.E005, commission_plan_id: plan, effective_from: '2026-10-01' }),
      set({ employee_id: employees.E005, commission_plan_id: plan, effective_from: '2026-10-10' }),
    ]);
    for (const res of results) expect([201, 409]).toContain(res.status);
    expect(results.some((res) => res.status === 201)).toBe(true);
    const rows = await rowsOf(employees.E005);
    rows.forEach((row, index) => {
      const next = rows[index + 1];
      if (next === undefined) return;
      expect(row.effective_to).not.toBeNull();
      expect(businessDateOf(row.effective_to as Date) < businessDateOf(next.effective_from)).toBe(
        true,
      );
    });
  });

  it('Scenario: All branches against one branch at once — exactly one 201 and one 409 assignment_scope_conflict', async () => {
    const plan = await pointId();
    const results = await Promise.all([
      set({ employee_id: employees.E004, commission_plan_id: plan, effective_from: '2026-10-01' }),
      set({
        employee_id: employees.E004,
        commission_plan_id: plan,
        branch_id: branches.B3,
        effective_from: '2026-10-01',
      }),
    ]);
    expect(results.map((res) => res.status).sort()).toStrictEqual([201, 409]);
    expect(results.find((res) => res.status === 409)?.body.code).toBe('assignment_scope_conflict');
    expect(await rowsOf(employees.E004)).toHaveLength(1);
  });

  it('Scenario: A PATCH and a withdraw of one row at once — the row ends archived, the PATCH is 200 or 404', async () => {
    const id = await buildAssignment(t.prisma, {
      employee: 'E005',
      plan: await pointId(),
      from: '2026-10-01',
    });
    const stamp = (
      await t.prisma.employee_commission_plans.findUniqueOrThrow({ where: { id } })
    ).updated_at.toISOString();
    const [patched, withdrawn] = await Promise.all([
      t.http
        .patch(`/api/v1/employee-commission-plans/${id}`)
        .set('Cookie', kyawZin.cookie)
        .send({ expected_updated_at: stamp, effective_to: '2026-10-31' }),
      t.http
        .post(`/api/v1/employee-commission-plans/${id}/withdraw`)
        .set('Cookie', kyawZin.cookie)
        .send({ reason: 'Wrong start date' }),
    ]);
    expect(withdrawn.status).toBe(200);
    expect([200, 404]).toContain(patched.status);
    expect(
      (await t.prisma.employee_commission_plans.findUniqueOrThrow({ where: { id } })).archived_at,
    ).not.toBeNull();
    expect(await rowsOf(employees.E005)).toHaveLength(0);
  });
});

describe('add-commission-plans · commission · Concurrent assignment writes (part 2)', () => {
  it('Scenario: Archive races assign — exactly one outcome pair, never both accepted', async () => {
    for (const round of [1, 2, 3]) {
      const { planId } = await buildCommissionPlan(t.prisma, {
        name: `Flat 12.5 r${round}`,
        tiers: FLAT_TIERS,
      });
      const [assigned, archived] = await Promise.all([
        set({
          employee_id: employees.E005,
          commission_plan_id: planId,
          effective_from: '2026-10-01',
        }),
        t.http.post(`/api/v1/commission-plans/${planId}/archive`).set('Cookie', kyawZin.cookie),
      ]);
      const outcome = [assigned.status, archived.status, assigned.body.code, archived.body.code];
      if (assigned.status === 201) {
        expect(outcome).toStrictEqual([201, 409, undefined, 'plan_in_use']);
      } else {
        expect(outcome).toStrictEqual([422, 200, 'plan_inactive', undefined]);
      }
      // hard-delete: CG-TEST-09 — test rows only; audit_events is append-only and is not touched
      await t.prisma.employee_commission_plans.deleteMany({});
    }
  });

  it('Scenario: An archive in flight — the assignment waits for the plan row, then is 422 plan_inactive', async () => {
    const { planId } = await buildCommissionPlan(t.prisma, {
      name: 'Flat 12.5',
      tiers: FLAT_TIERS,
    });
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const archiving = t.prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM commission_plans WHERE id = ${planId}::uuid FOR UPDATE`;
        await tx.commission_plans.update({
          where: { id: planId },
          data: { archived_at: new Date(NOW) },
        });
        await gate;
      },
      { timeout: 15_000 },
    );
    await pause(300);
    let settled = false;
    const assigning = set({
      employee_id: employees.E005,
      commission_plan_id: planId,
      effective_from: '2026-10-01',
    }).then((res) => {
      settled = true;
      return res;
    });
    await pause(700);
    expect(settled).toBe(false);
    release();
    await archiving;
    const res = await assigning;
    expect([res.status, res.body.code]).toStrictEqual([422, 'plan_inactive']);
    expect(await rowsOf(employees.E005)).toHaveLength(0);
  });

  it('Scenario: A finalize-style payroll lock held by the test — the assignment waits, then meets 423 payroll_finalized', async () => {
    const company = await t.prisma.companies.findFirstOrThrow({ select: { id: true } });
    const plan = await pointId();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const finalizing = t.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`payroll:${company.id}`}, 0))`;
        const at = new Date(NOW);
        await tx.payroll_runs.create({
          data: {
            id: randomUUID(),
            company_id: company.id,
            period_start: new Date('2026-09-01T00:00:00Z'),
            period_end: new Date('2026-09-30T00:00:00Z'),
            status: 3,
            created_by_user_id: users.E001,
            rules_snapshot: {},
            calculated_at: at,
            calculated_by_user_id: users.E001,
            finalized_at: at,
            finalized_by_user_id: users.E001,
          },
        });
        await gate;
      },
      { timeout: 15_000 },
    );
    await pause(300);
    let settled = false;
    const assigning = set({
      employee_id: employees.E005,
      commission_plan_id: plan,
      effective_from: '2026-09-15',
    }).then((res) => {
      settled = true;
      return res;
    });
    await pause(700);
    expect(settled).toBe(false);
    release();
    await finalizing;
    const res = await assigning;
    expect([res.status, res.body.code]).toStrictEqual([423, 'payroll_finalized']);
    expect(await rowsOf(employees.E005)).toHaveLength(0);
  });
});
