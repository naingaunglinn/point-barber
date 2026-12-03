import { businessDateOf } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import {
  buildAssignment,
  buildCommissionPlan,
  buildCommissionResult,
  buildFinalizedRun,
} from './builders/commission.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-commission-plans task 3.11 — specs "End an assignment" and "Plan or branch of an assignment changes only
// while unused" (P5.CPA.03 · P5-RULE-03 · P5-RULE-10), written before the route. Monday 05/Oct/2026, 10:00 AM
// MMT. Ko Aung (E004) and Ko Min (E005) work at B3; U Kyaw Zin (E001) calls.
type Caller = { readonly cookie: string };
let t: SeededApp;
let kyawZin: Caller;
const POINT = 'Point ပုံမှန်';
const { branches } = FIXTURE_IDS;

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T10:00:00+06:30') });
  kyawZin = await t.signIn('E001');
});
afterAll(async () => {
  await t.close();
});
afterEach(async () => {
  // hard-delete: CG-TEST-09 — test rows only; child rows go first
  await t.prisma.commission_results.deleteMany({});
  // hard-delete: CG-TEST-09 — test rows only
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
const stampOf = async (id: string): Promise<string> =>
  (
    await t.prisma.employee_commission_plans.findUniqueOrThrow({ where: { id } })
  ).updated_at.toISOString();
/** PATCH with the stored `updated_at` unless the body carries its own. */
const patch = async (id: string, body: Body, stamp?: string) =>
  t.http
    .patch(`/api/v1/employee-commission-plans/${id}`)
    .set('Cookie', kyawZin.cookie)
    .send({ expected_updated_at: stamp ?? (await stampOf(id)), ...body });
const pointId = async () =>
  (await t.prisma.commission_plans.findFirstOrThrow({ where: { name_mm: POINT } })).id;
const row = (id: string) => t.prisma.employee_commission_plans.findUniqueOrThrow({ where: { id } });
const endOf = async (id: string) => {
  const { effective_to: end } = await row(id);
  return end === null ? null : businessDateOf(end);
};
const auditsOf = (id: string) =>
  t.prisma.audit_events.findMany({
    where: { entity_id: id, action: 'commission.assignment_update' },
  });

describe('add-commission-plans · commission · End an assignment', () => {
  it('Scenario: End on the last day, then reopen with null — 200 each, one audit row each with before and after', async () => {
    const id = await buildAssignment(t.prisma, {
      employee: 'E005',
      plan: await pointId(),
      from: '2026-09-01',
    });
    const ended = await patch(id, { effective_to: '2026-10-31' });
    expect(ended.status).toBe(200);
    expect(ended.body.effective_to).toBe('2026-10-31');
    expect(await endOf(id)).toBe('2026-10-31');
    const reopened = await patch(id, { effective_to: null });
    expect(reopened.status).toBe(200);
    expect(await endOf(id)).toBeNull();
    const audits = await auditsOf(id);
    expect(audits).toHaveLength(2);
    expect(audits.map((audit) => audit.after_data)).toContainEqual(
      expect.objectContaining({ effective_to: '2026-10-31' }),
    );
    expect(audits.map((audit) => audit.before_data)).toContainEqual(
      expect.objectContaining({ effective_to: '2026-10-31' }),
    );
  });

  it('Scenario: Ending inside the finalized period — 29/Sep is 423, 30/Sep is 200 with September FINALIZED', async () => {
    const id = await buildAssignment(t.prisma, {
      employee: 'E005',
      plan: await pointId(),
      from: '2026-09-01',
    });
    const run = await buildFinalizedRun(t.prisma);
    const refused = await patch(id, { effective_to: '2026-09-29' });
    expect(refused.status).toBe(423);
    expect(refused.body.code).toBe('payroll_finalized');
    expect(refused.body.context).toMatchObject({ run_id: run });
    expect(await endOf(id)).toBeNull();
    const allowed = await patch(id, { effective_to: '2026-09-30' });
    expect(allowed.status).toBe(200);
    expect(await endOf(id)).toBe('2026-09-30');
  });

  it('Scenario: effective_to before effective_from — 400 validation', async () => {
    const id = await buildAssignment(t.prisma, {
      employee: 'E005',
      plan: await pointId(),
      from: '2026-10-01',
    });
    const res = await patch(id, { effective_to: '2026-09-30' });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('validation');
  });

  it('Scenario: Reaching the later row — ending or reopening into row C is 409 assignment_overlap', async () => {
    const plan = await pointId();
    const a = await buildAssignment(t.prisma, {
      employee: 'E005',
      plan,
      from: '2026-09-01',
      to: '2026-09-30',
    });
    await buildAssignment(t.prisma, { employee: 'E005', plan, from: '2026-10-01' });
    const reach = await patch(a, { effective_to: '2026-10-05' });
    expect(reach.status).toBe(409);
    expect(reach.body.code).toBe('assignment_overlap');
    const reopen = await patch(a, { effective_to: null });
    expect(reopen.status).toBe(409);
    expect(reopen.body.code).toBe('assignment_overlap');
    expect(await endOf(a)).toBe('2026-09-30');
  });

  it('Scenario: Stale — an older expected_updated_at is 409 conflict and nothing changes', async () => {
    const id = await buildAssignment(t.prisma, {
      employee: 'E005',
      plan: await pointId(),
      from: '2026-09-01',
    });
    const stale = new Date((await row(id)).updated_at.getTime() - 1).toISOString();
    const res = await patch(id, { effective_to: '2026-10-31' }, stale);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('conflict');
    expect(await endOf(id)).toBeNull();
  });

  it('Scenario: Missing expected_updated_at — 400', async () => {
    const id = await buildAssignment(t.prisma, {
      employee: 'E005',
      plan: await pointId(),
      from: '2026-09-01',
    });
    const res = await t.http
      .patch(`/api/v1/employee-commission-plans/${id}`)
      .set('Cookie', kyawZin.cookie)
      .send({ effective_to: '2026-10-31' });
    expect(res.status).toBe(400);
  });

  it('Scenario: A withdrawn row — 404, and an unknown id — 404', async () => {
    const id = await buildAssignment(t.prisma, {
      employee: 'E005',
      plan: await pointId(),
      from: '2026-10-01',
      archive: { reason: 'Wrong start date' },
    });
    const archived = await patch(id, { note: 'x' });
    expect(archived.status).toBe(404);
    const unknown = await patch(
      '01900000-0000-7000-8000-000000000000',
      { note: 'x' },
      '2026-10-05T10:00:00.000+06:30',
    );
    expect(unknown.status).toBe(404);
  });

  it('Scenario: A no-op keeps updated_at and writes no audit row', async () => {
    const id = await buildAssignment(t.prisma, {
      employee: 'E005',
      plan: await pointId(),
      from: '2026-10-01',
      note: 'Same',
    });
    const before = await stampOf(id);
    const res = await patch(id, { note: 'Same', effective_to: null });
    expect(res.status).toBe(200);
    expect(await stampOf(id)).toBe(before);
    expect(await auditsOf(id)).toHaveLength(0);
  });
});

describe('add-commission-plans · commission · Plan or branch of an assignment changes only while unused', () => {
  it('Scenario: Change the plan of an unused row — a DRAFT run result only, 200 with the new plan', async () => {
    const { planId: v2 } = await buildCommissionPlan(t.prisma, { name: 'Point v2' });
    const id = await buildAssignment(t.prisma, {
      employee: 'E005',
      plan: await pointId(),
      from: '2026-10-01',
    });
    const draft = await buildFinalizedRun(t.prisma, {
      start: '2026-10-01',
      end: '2026-10-31',
      status: 1,
    });
    await buildCommissionResult(t.prisma, { run: draft, employee: 'E005', assignment: id });
    const res = await patch(id, { commission_plan_id: v2 });
    expect(res.status).toBe(200);
    expect((await row(id)).commission_plan_id).toBe(v2);
  });

  it('Scenario: Change the plan or branch of a used row — 409 assignment_in_use and the row is unchanged', async () => {
    const { planId: v2 } = await buildCommissionPlan(t.prisma, { name: 'Point v2' });
    const point = await pointId();
    const id = await buildAssignment(t.prisma, {
      employee: 'E004',
      plan: point,
      from: '2026-10-01',
    });
    const run = await buildFinalizedRun(t.prisma, { start: '2026-10-01', end: '2026-10-31' });
    await buildCommissionResult(t.prisma, { run, employee: 'E004', assignment: id });
    for (const body of [{ commission_plan_id: v2 }, { branch_id: branches.B3 }]) {
      const res = await patch(id, body);
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('assignment_in_use');
    }
    expect(await row(id)).toMatchObject({ commission_plan_id: point, branch_id: null });
  });

  it('Scenario: A note-only change of a row inside the frozen period is 200, a plan or branch change is 423', async () => {
    const { planId: v2 } = await buildCommissionPlan(t.prisma, { name: 'Point v2' });
    const id = await buildAssignment(t.prisma, {
      employee: 'E004',
      plan: await pointId(),
      from: '2026-09-01',
    });
    await buildFinalizedRun(t.prisma);
    const note = await patch(id, { note: 'Typo fixed' });
    expect(note.status).toBe(200);
    expect(note.body.note).toBe('Typo fixed');
    for (const body of [{ commission_plan_id: v2 }, { branch_id: branches.B3 }]) {
      const res = await patch(id, body);
      expect(res.status).toBe(423);
      expect(res.body.code).toBe('payroll_finalized');
    }
  });

  it('Scenario: The new plan and branch pass the checks of a new assignment', async () => {
    const point = await pointId();
    const { planId: inactive } = await buildCommissionPlan(t.prisma, { name: 'Off', status: 0 });
    const id = await buildAssignment(t.prisma, {
      employee: 'E004',
      plan: point,
      from: '2026-10-01',
    });
    const toInactive = await patch(id, { commission_plan_id: inactive });
    expect([toInactive.status, toInactive.body.code]).toStrictEqual([422, 'plan_inactive']);
    const wrongBranch = await patch(id, { branch_id: branches.B1 });
    expect([wrongBranch.status, wrongBranch.body.code]).toStrictEqual([
      422,
      'not_assigned_to_branch',
    ]);
    const unknownPlan = await patch(id, {
      commission_plan_id: '01900000-0000-7000-8000-000000000000',
    });
    expect(unknownPlan.status).toBe(404);
    // Reopening an all-branch row into a later branch row of the same employee.
    await buildAssignment(t.prisma, {
      employee: 'E005',
      plan: point,
      from: '2027-01-01',
      branch: branches.B1,
    });
    const clash = await buildAssignment(t.prisma, {
      employee: 'E005',
      plan: point,
      from: '2026-12-01',
      to: '2026-12-31',
    });
    const conflict = await patch(clash, { effective_to: null });
    expect([conflict.status, conflict.body.code]).toStrictEqual([409, 'assignment_scope_conflict']);
    expect(await endOf(clash)).toBe('2026-12-31');
  });
});
