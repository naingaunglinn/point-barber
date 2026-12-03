import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import {
  buildAssignment,
  buildCommissionPlan,
  buildCommissionResult,
  buildFinalizedRun,
} from './builders/commission.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-commission-plans tasks 3.2 and 3.4 — spec "Assignment list — current and future by default" (P5.CPA.01 ·
// P5-RULE-03 · CG-PERF-02) and the `used` flag the payroll port answers, written before the route. Monday
// 05/Oct/2026, 10:00 AM MMT; the base seed holds "Point ပုံမှန်".
type Caller = { readonly cookie: string };
let t: SeededApp;
let kyawZin: Caller;
const POINT = 'Point ပုံမှန်';
const { branches, employees } = FIXTURE_IDS;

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

type Item = { id: string; used: boolean };
const list = (query = '') =>
  t.http.get(`/api/v1/employee-commission-plans${query}`).set('Cookie', kyawZin.cookie);
const ids = (body: { items: Item[] }) => body.items.map((item) => item.id);
const pointId = async () =>
  (await t.prisma.commission_plans.findFirstOrThrow({ where: { name_mm: POINT } })).id;

describe('add-commission-plans · commission · Assignment list', () => {
  it('Scenario: Default — current and future rows; include_ended adds the ended one, newest first', async () => {
    const plan = await pointId();
    const ended = await buildAssignment(t.prisma, {
      employee: 'E005',
      plan,
      from: '2026-09-01',
      to: '2026-09-30',
    });
    const november = await buildAssignment(t.prisma, {
      employee: 'E005',
      plan,
      from: '2026-11-01',
    });
    const query = `?employee_id=${employees.E005}`;
    expect(ids((await list(query)).body)).toStrictEqual([november]);
    const all = await list(`${query}&include_ended=true`);
    expect(ids(all.body)).toStrictEqual([november, ended]);
    expect(all.body.items[0]).toMatchObject({
      employee: { id: employees.E005, employee_code: 'E005' },
      commission_plan: { id: plan, name_mm: POINT },
      branch_id: null,
      effective_from: '2026-11-01',
      effective_to: null,
      note: null,
      used: false,
    });
  });

  it('Scenario: active_on — 30/Sep is the last day of the September row, 1/Oct returns nothing', async () => {
    const plan = await pointId();
    const september = await buildAssignment(t.prisma, {
      employee: 'E005',
      plan,
      from: '2026-09-01',
      to: '2026-09-30',
    });
    await buildAssignment(t.prisma, { employee: 'E005', plan, from: '2026-11-01' });
    const query = `?employee_id=${employees.E005}`;
    expect(ids((await list(`${query}&active_on=2026-09-30`)).body)).toStrictEqual([september]);
    expect((await list(`${query}&active_on=2026-10-01`)).body.items).toStrictEqual([]);
  });

  it('Scenario: Withdrawn rows are hidden, also with include_ended', async () => {
    const plan = await pointId();
    await buildAssignment(t.prisma, {
      employee: 'E005',
      plan,
      from: '2026-10-01',
      archive: { reason: 'Wrong start date' },
    });
    expect((await list('?include_ended=true')).body.items).toStrictEqual([]);
  });

  it('Scenario: Filters — branch_id, commission_plan_id and employee_id; order effective_from descending', async () => {
    const point = await pointId();
    const { planId: flat } = await buildCommissionPlan(t.prisma, { name: 'Flat 12.5' });
    const b3 = await buildAssignment(t.prisma, {
      employee: 'E004',
      plan: point,
      from: '2026-09-01',
      branch: branches.B3,
    });
    const everywhere = await buildAssignment(t.prisma, {
      employee: 'E007',
      plan: flat,
      from: '2026-10-01',
    });
    expect(ids((await list(`?branch_id=${branches.B3}`)).body)).toStrictEqual([b3]);
    expect(ids((await list(`?commission_plan_id=${flat}`)).body)).toStrictEqual([everywhere]);
    expect(ids((await list(`?employee_id=${employees.E004}`)).body)).toStrictEqual([b3]);
    expect(ids((await list()).body)).toStrictEqual([everywhere, b3]);
  });

  it("Scenario: used flag — a FINALIZED run uses Ko Aung's row, a DRAFT run does not use Ko Min's", async () => {
    const plan = await pointId();
    const aung = await buildAssignment(t.prisma, { employee: 'E004', plan, from: '2026-09-01' });
    const min = await buildAssignment(t.prisma, { employee: 'E005', plan, from: '2026-09-01' });
    const september = await buildFinalizedRun(t.prisma);
    const october = await buildFinalizedRun(t.prisma, {
      start: '2026-10-01',
      end: '2026-10-31',
      status: 1,
    });
    await buildCommissionResult(t.prisma, { run: september, employee: 'E004', assignment: aung });
    await buildCommissionResult(t.prisma, { run: october, employee: 'E005', assignment: min });
    const used = new Map(((await list()).body.items as Item[]).map((item) => [item.id, item.used]));
    expect(used.get(aung)).toBe(true);
    expect(used.get(min)).toBe(false);
  });

  it('Scenario: used by status — PUBLISHED and PAID count, CANCELLED and CALCULATED do not', async () => {
    const plan = await pointId();
    const specs = [
      { person: 'E004', status: 4, start: '2026-06-01', end: '2026-06-30', used: true },
      { person: 'E005', status: 5, start: '2026-07-01', end: '2026-07-31', used: true },
      { person: 'E006', status: 0, start: '2026-08-01', end: '2026-08-31', used: false },
      { person: 'E007', status: 2, start: '2026-09-01', end: '2026-09-30', used: false },
    ] as const;
    const rows: { id: string; used: boolean }[] = [];
    for (const spec of specs) {
      const assignment = await buildAssignment(t.prisma, {
        employee: spec.person,
        plan,
        from: '2026-06-01',
      });
      const run = await buildFinalizedRun(t.prisma, spec);
      await buildCommissionResult(t.prisma, { run, employee: spec.person, assignment });
      rows.push({ id: assignment, used: spec.used });
    }
    const items = (await list()).body.items as Item[];
    for (const row of rows) {
      expect(items.find((item) => item.id === row.id)?.used).toBe(row.used);
    }
  });
});
