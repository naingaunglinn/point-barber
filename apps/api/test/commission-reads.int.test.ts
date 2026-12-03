import { CommissionPlanStatus } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { CommissionPlanReads } from '../src/modules/commission/index.js';
import { buildAssignment, buildCommissionPlan } from './builders/commission.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-commission-plans task 4.6 — the interface of design D3 that rows 50 and 53 call: `assignmentOn` and
// `assignmentsInPeriod` (spec "An INACTIVE or archived plan…", "Withdrawn rows leave every read"). Integration
// test on PostgreSQL 16; the reads take the caller's transaction, here the Prisma client itself.
const { branches, employees } = FIXTURE_IDS;
const POINT = 'Point ပုံမှန်';
let t: SeededApp;
let reads: CommissionPlanReads;

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T10:00:00+06:30') });
  reads = t.app.get(CommissionPlanReads);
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
const on = (employee: keyof typeof employees, branch: string, date: string) =>
  reads.assignmentOn(t.prisma, { employee_id: employees[employee], branch_id: branch, date });

describe('add-commission-plans · CommissionPlanReads.assignmentOn', () => {
  it('Scenario: Ko Aung on 2026-09-21 at B3 — the all-branch row, with the plan and its tiers', async () => {
    const plan = await pointId();
    const id = await buildAssignment(t.prisma, { employee: 'E004', plan, from: '2026-09-01' });
    const found = await on('E004', branches.B3, '2026-09-21');
    expect(found).toMatchObject({
      assignment_id: id,
      employee_id: employees.E004,
      branch_id: null,
      effective_from: '2026-09-01',
      effective_to: null,
      plan: { id: plan, name_mm: POINT, name_en: null },
    });
    expect(found?.tiers).toStrictEqual([
      { tier_order: 1, from_amount: 0n, to_amount: 2_250_000n, rate_percent: '15' },
      { tier_order: 2, from_amount: 2_250_000n, to_amount: null, rate_percent: '20' },
    ]);
  });

  it('Scenario: a branch row answers for its branch only, and no row answers for another branch', async () => {
    const plan = await pointId();
    const id = await buildAssignment(t.prisma, {
      employee: 'E004',
      plan,
      from: '2026-09-01',
      branch: branches.B3,
    });
    expect((await on('E004', branches.B3, '2026-09-21'))?.assignment_id).toBe(id);
    expect(await on('E004', branches.B1, '2026-09-21')).toBeNull();
  });

  it('Scenario: the branch row is preferred when both scopes cover the day', async () => {
    // The two scopes never overlap through the service (D5); the read still names its preference.
    const plan = await pointId();
    await buildAssignment(t.prisma, { employee: 'E004', plan, from: '2026-09-01' });
    const branch = await buildAssignment(t.prisma, {
      employee: 'E004',
      plan,
      from: '2026-09-01',
      branch: branches.B3,
    });
    expect((await on('E004', branches.B3, '2026-09-21'))?.assignment_id).toBe(branch);
  });

  it('Scenario: An INACTIVE plan is still returned', async () => {
    const { planId } = await buildCommissionPlan(t.prisma, {
      status: CommissionPlanStatus.INACTIVE,
    });
    const id = await buildAssignment(t.prisma, {
      employee: 'E004',
      plan: planId,
      from: '2026-09-01',
    });
    expect((await on('E004', branches.B3, '2026-09-21'))?.assignment_id).toBe(id);
  });

  it('Scenario: a withdrawn row and an ended row are null; the last day of a row still counts', async () => {
    const plan = await pointId();
    await buildAssignment(t.prisma, {
      employee: 'E004',
      plan,
      from: '2026-09-01',
      archive: { reason: 'Wrong plan' },
    });
    expect(await on('E004', branches.B3, '2026-09-21')).toBeNull();
    const ended = await buildAssignment(t.prisma, {
      employee: 'E005',
      plan,
      from: '2026-09-01',
      to: '2026-09-20',
    });
    expect((await on('E005', branches.B3, '2026-09-20'))?.assignment_id).toBe(ended);
    expect(await on('E005', branches.B3, '2026-09-21')).toBeNull();
    expect(await on('E005', branches.B3, '2026-08-31')).toBeNull();
  });
});

describe('add-commission-plans · CommissionPlanReads.assignmentsInPeriod', () => {
  it('Scenario: September — ordered by employee, start and id, bounded by the period, withdrawn rows out', async () => {
    const plan = await pointId();
    const { planId: second } = await buildCommissionPlan(t.prisma);
    const aungEarly = await buildAssignment(t.prisma, {
      employee: 'E004',
      plan,
      from: '2026-09-01',
      to: '2026-09-20',
    });
    const aungLate = await buildAssignment(t.prisma, {
      employee: 'E004',
      plan: second,
      from: '2026-09-21',
    });
    const min = await buildAssignment(t.prisma, { employee: 'E005', plan, from: '2026-08-15' });
    await buildAssignment(t.prisma, {
      employee: 'E005',
      plan,
      from: '2026-10-01',
      branch: branches.B3,
    });
    await buildAssignment(t.prisma, {
      employee: 'E006',
      plan,
      from: '2026-01-01',
      to: '2026-08-31',
    });
    await buildAssignment(t.prisma, {
      employee: 'E007',
      plan,
      from: '2026-09-05',
      archive: { reason: 'Wrong plan' },
    });
    const rows = await reads.assignmentsInPeriod(t.prisma, {
      from: '2026-09-01',
      to: '2026-09-30',
    });
    // Fixture employee ids ascend with their number, so Ko Aung (E004) comes before Ko Min (E005).
    expect(rows.map((row) => [row.employee_id, row.assignment_id])).toStrictEqual([
      [employees.E004, aungEarly],
      [employees.E004, aungLate],
      [employees.E005, min],
    ]);
    expect(rows[0]?.tiers).toHaveLength(2);
  });

  it('Scenario: employee_ids restricts the rows; an empty list gives none', async () => {
    const plan = await pointId();
    const aung = await buildAssignment(t.prisma, { employee: 'E004', plan, from: '2026-09-01' });
    await buildAssignment(t.prisma, { employee: 'E005', plan, from: '2026-09-01' });
    const period = { from: '2026-09-01', to: '2026-09-30' };
    const one = await reads.assignmentsInPeriod(t.prisma, {
      ...period,
      employee_ids: [employees.E004],
    });
    expect(one.map((row) => row.assignment_id)).toStrictEqual([aung]);
    expect(
      await reads.assignmentsInPeriod(t.prisma, { ...period, employee_ids: [] }),
    ).toStrictEqual([]);
  });
});
