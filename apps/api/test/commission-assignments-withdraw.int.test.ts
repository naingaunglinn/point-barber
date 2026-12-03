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

// add-commission-plans tasks 3.8 and 3.9 — spec "Withdraw a wrong assignment = archive, never delete" and
// "Archived assignments leave every list and calculation" (P5.CPA.04 · P5-RULE-03 · OPEN-40 (b) · D-DAT-05),
// written before the route. Rows that must carry a `commission.assign` audit row (the `closed_previous` the
// withdraw reads) are made through the endpoint; the others are built. Monday 05/Oct/2026, 10:00 AM MMT.
type Caller = { readonly cookie: string };
let t: SeededApp;
let kyawZin: Caller;
const POINT = 'Point ပုံမှန်';
const { employees, users } = FIXTURE_IDS;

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
const set = (body: Body) =>
  t.http.post('/api/v1/employee-commission-plans').set('Cookie', kyawZin.cookie).send(body);
const withdraw = (id: string, body: Body = { reason: 'Wrong start date' }) =>
  t.http
    .post(`/api/v1/employee-commission-plans/${id}/withdraw`)
    .set('Cookie', kyawZin.cookie)
    .send(body);
const pointId = async () =>
  (await t.prisma.commission_plans.findFirstOrThrow({ where: { name_mm: POINT } })).id;
const row = (id: string) => t.prisma.employee_commission_plans.findUniqueOrThrow({ where: { id } });
const endOf = async (id: string) => {
  const { effective_to: end } = await row(id);
  return end === null ? null : businessDateOf(end);
};
/** Ko Min's "Point v2" row of `from`, set through the endpoint so that its audit row exists. */
const setMin = async (plan: string, from: string) => {
  const res = await set({
    employee_id: employees.E005,
    commission_plan_id: plan,
    effective_from: from,
  });
  expect(res.status).toBe(201);
  return res.body.id as string;
};

describe('add-commission-plans · commission · Withdraw a wrong assignment', () => {
  it('Scenario: The wrong date is withdrawn — B archived not deleted, A open again, one audit row', async () => {
    const point = await pointId();
    const { planId: v2 } = await buildCommissionPlan(t.prisma, { name: 'Point v2' });
    const a = await buildAssignment(t.prisma, {
      employee: 'E005',
      plan: point,
      from: '2026-09-01',
    });
    const b = await setMin(v2, '2026-10-01');
    expect(await endOf(a)).toBe('2026-09-30');
    const res = await withdraw(b);
    expect(res.status).toBe(200);
    expect(res.body.withdrawn_id).toBe(b);
    expect(res.body.previous).toMatchObject({ id: a, effective_to: null });
    expect(await endOf(a)).toBeNull();
    expect(await row(b)).toMatchObject({
      archived_by_user_id: users.E001,
      archive_reason: 'Wrong start date',
      archived_at: new Date('2026-10-05T10:00:00+06:30'),
    });
    const audits = await t.prisma.audit_events.findMany({
      where: { entity_id: b, action: 'commission.assignment_withdraw' },
    });
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ reason: 'Wrong start date', branch_id: null });
    expect(audits[0]?.before_data).toMatchObject({
      effective_from: '2026-10-01',
      effective_to: null,
    });
  });

  it('Scenario: The previous row had its own end date — it gets 31/Dec back, not null', async () => {
    const point = await pointId();
    const { planId: v2 } = await buildCommissionPlan(t.prisma, { name: 'Point v2' });
    const a = await buildAssignment(t.prisma, {
      employee: 'E005',
      plan: point,
      from: '2026-09-01',
      to: '2026-12-31',
    });
    const b = await setMin(v2, '2026-10-01');
    expect(await endOf(a)).toBe('2026-09-30');
    const res = await withdraw(b);
    expect(res.status).toBe(200);
    expect(await endOf(a)).toBe('2026-12-31');
  });

  it('Scenario: A later row limits the restored end — A stops the day before C', async () => {
    const point = await pointId();
    const { planId: v2 } = await buildCommissionPlan(t.prisma, { name: 'Point v2' });
    const a = await buildAssignment(t.prisma, {
      employee: 'E005',
      plan: point,
      from: '2026-09-01',
    });
    const b = await setMin(v2, '2026-10-01');
    await setMin(v2, '2027-01-01');
    expect(await endOf(b)).toBe('2026-12-31');
    const res = await withdraw(b);
    expect(res.status).toBe(200);
    expect(res.body.previous).toMatchObject({ id: a, effective_to: '2026-12-31' });
  });

  it('Scenario: A gap before the withdrawn row — nothing is re-linked, previous is null', async () => {
    const point = await pointId();
    const a = await buildAssignment(t.prisma, {
      employee: 'E005',
      plan: point,
      from: '2026-09-01',
      to: '2026-10-31',
    });
    const d = await setMin(point, '2027-01-01');
    const res = await withdraw(d);
    expect(res.status).toBe(200);
    expect(res.body).toStrictEqual({ withdrawn_id: d, previous: null });
    expect(await endOf(a)).toBe('2026-10-31');
  });

  it('Scenario: A withdrawn row that closed no earlier row leaves the previous row as it is', async () => {
    const point = await pointId();
    const a = await buildAssignment(t.prisma, {
      employee: 'E005',
      plan: point,
      from: '2026-09-01',
      to: '2026-09-30',
    });
    const b = await setMin(point, '2026-10-01');
    const res = await withdraw(b);
    expect(res.status).toBe(200);
    expect(res.body.previous).toBeNull();
    expect(await endOf(a)).toBe('2026-09-30');
  });

  it('Scenario: The audit row is missing — 500 internal_error, B is not archived and A is unchanged', async () => {
    const point = await pointId();
    const a = await buildAssignment(t.prisma, {
      employee: 'E005',
      plan: point,
      from: '2026-09-01',
      to: '2026-09-30',
    });
    const b = await buildAssignment(t.prisma, {
      employee: 'E005',
      plan: point,
      from: '2026-10-01',
    });
    const res = await withdraw(b);
    expect(res.status).toBe(500);
    expect(res.body.code).toBe('internal_error');
    expect((await row(b)).archived_at).toBeNull();
    expect(await endOf(a)).toBe('2026-09-30');
  });

  it('Scenario: The corrected row — after the withdraw a row from 1/Nov is 201 and A ends 31/Oct', async () => {
    const point = await pointId();
    const { planId: v2 } = await buildCommissionPlan(t.prisma, { name: 'Point v2' });
    const a = await buildAssignment(t.prisma, {
      employee: 'E005',
      plan: point,
      from: '2026-09-01',
    });
    await withdraw(await setMin(v2, '2026-10-01'));
    await setMin(v2, '2026-11-01');
    expect(await endOf(a)).toBe('2026-10-31');
  });

  it('Scenario: Same days again — an archived row does not block a corrected row from the same day', async () => {
    const { planId: v2 } = await buildCommissionPlan(t.prisma, { name: 'Point v2' });
    const b = await setMin(v2, '2026-10-01');
    await withdraw(b);
    const again = await setMin(v2, '2026-10-01');
    expect(again).not.toBe(b);
    const list = await t.http
      .get(`/api/v1/employee-commission-plans?employee_id=${employees.E005}&include_ended=true`)
      .set('Cookie', kyawZin.cookie);
    expect(list.body.items.map((item: { id: string }) => item.id)).toStrictEqual([again]);
  });

  it('Scenario: Used rows stay — 409 assignment_in_use, B is not archived', async () => {
    const point = await pointId();
    const b = await buildAssignment(t.prisma, {
      employee: 'E005',
      plan: point,
      from: '2026-10-01',
    });
    const run = await buildFinalizedRun(t.prisma, { start: '2026-10-01', end: '2026-10-31' });
    await buildCommissionResult(t.prisma, { run, employee: 'E005', assignment: b });
    const res = await withdraw(b);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('assignment_in_use');
    expect((await row(b)).archived_at).toBeNull();
  });

  it('Scenario: Starts inside the frozen period — 423 payroll_finalized and the row is not archived', async () => {
    const point = await pointId();
    const frozen = await buildAssignment(t.prisma, {
      employee: 'E005',
      plan: point,
      from: '2026-09-10',
    });
    await buildFinalizedRun(t.prisma);
    const res = await withdraw(frozen);
    expect(res.status).toBe(423);
    expect(res.body.code).toBe('payroll_finalized');
    expect((await row(frozen)).archived_at).toBeNull();
  });

  it.each([{}, { reason: '   ' }])(
    'Scenario: Reason missing (%j) — 400 reason_required',
    async (body) => {
      const b = await buildAssignment(t.prisma, {
        employee: 'E005',
        plan: await pointId(),
        from: '2026-10-01',
      });
      const res = await withdraw(b, body);
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('reason_required');
      expect((await row(b)).archived_at).toBeNull();
    },
  );

  it('Scenario: Repeat — 200 with the same withdrawn_id and previous, one audit row', async () => {
    const point = await pointId();
    const { planId: v2 } = await buildCommissionPlan(t.prisma, { name: 'Point v2' });
    const a = await buildAssignment(t.prisma, {
      employee: 'E005',
      plan: point,
      from: '2026-09-01',
    });
    const b = await setMin(v2, '2026-10-01');
    const first = await withdraw(b);
    const second = await withdraw(b, { reason: 'Again' });
    expect(second.status).toBe(200);
    expect(second.body.withdrawn_id).toBe(b);
    expect(second.body.previous).toMatchObject({ id: a });
    expect(second.body.previous.id).toBe(first.body.previous.id);
    expect(
      await t.prisma.audit_events.count({
        where: { entity_id: b, action: 'commission.assignment_withdraw' },
      }),
    ).toBe(1);
    expect((await row(b)).archive_reason).toBe('Wrong start date');
  });

  it('Scenario: Unknown row — 404 not_found', async () => {
    const res = await withdraw('0199a3f2-0000-7000-8000-00000000dead');
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('not_found');
  });
});

describe('add-commission-plans · commission · Archived assignments leave every list and calculation', () => {
  it('Scenario: The archive-first order works; the reversed order is refused by the exclusion constraint', async () => {
    const point = await pointId();
    const a = await buildAssignment(t.prisma, {
      employee: 'E005',
      plan: point,
      from: '2026-09-01',
      to: '2026-09-30',
    });
    const b = await buildAssignment(t.prisma, {
      employee: 'E005',
      plan: point,
      from: '2026-10-01',
    });
    // Test-only reversed order: A reopened while B is still non-archived.
    await expect(
      t.prisma.employee_commission_plans.update({ where: { id: a }, data: { effective_to: null } }),
    ).rejects.toThrow(/employee_commission_plans_no_overlap|exclusion|conflict/i);
    // The order of the code: B archived first, then A re-linked.
    await t.prisma.employee_commission_plans.update({
      where: { id: b },
      data: {
        archived_at: new Date('2026-10-05T09:30:00+06:30'),
        archived_by_user_id: users.E001,
        archive_reason: 'Wrong start date',
      },
    });
    await t.prisma.employee_commission_plans.update({
      where: { id: a },
      data: { effective_to: null },
    });
    expect(await endOf(a)).toBeNull();
  });

  it('Scenario: A withdrawn row is absent from the plan detail and the list', async () => {
    const point = await pointId();
    const b = await buildAssignment(t.prisma, {
      employee: 'E005',
      plan: point,
      from: '2026-10-01',
    });
    await buildAssignment(t.prisma, { employee: 'E004', plan: point, from: '2026-09-01' });
    await set({
      employee_id: employees.E007,
      commission_plan_id: point,
      effective_from: '2026-10-01',
    });
    await withdraw(b, { reason: 'Wrong start date' });
    const detail = await t.http
      .get(`/api/v1/commission-plans/${point}`)
      .set('Cookie', kyawZin.cookie);
    expect(detail.body.assignments.map((item: { id: string }) => item.id)).not.toContain(b);
    expect(detail.body.assignments).toHaveLength(2);
  });
});
