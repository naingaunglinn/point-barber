import { businessDateOf } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { buildAssignment, buildCommissionPlan } from './builders/commission.js';
import { grantCommissionRole } from './helpers/commission-roles.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-commission-plans task 2.1 — spec "Commission data is private — company scope only" (D-ROLE-07 · ADR-012 ·
// P5-RULE-01 · API-PERM-03 · API-PERM-07): the table-driven access matrix. One row per endpoint, added by the
// task that builds it (A2: list and create; A3: edit, new version, archive and restore; task 6.2 checks that all twelve rows exist). The actors: U Kyaw Zin
// (Admin, company), Ma Hnin (Manager B3), Ko Aung (Barber B3), Ko Zaw with "Commission editor" at B1, a
// "Commission viewer" at company scope (Ko Min) and a role holding only `commission.assign` (Ko Naing).
// Monday 05/Oct/2026, 10:00 AM MMT.
type Caller = { readonly cookie: string };
type Actor = 'kyawZin' | 'hnin' | 'aung' | 'zawB1' | 'viewer' | 'assignOnly';
let t: SeededApp;
const actors = {} as Record<Actor, Caller>;
// A fixed list: `it.each` reads it when the file is collected, before `beforeAll` fills `actors`.
const ACTORS: readonly Actor[] = ['kyawZin', 'hnin', 'aung', 'zawB1', 'viewer', 'assignOnly'];

const POINT = 'Point ပုံမှန်';

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T10:00:00+06:30') });
  const [kyawZin, hnin, aung, zawB1, viewer, assignOnly] = await Promise.all([
    t.signIn('E001'),
    t.signIn('E002'),
    t.signIn('E004'),
    t.signIn('E003'),
    t.signIn('E005'),
    t.signIn('E006'),
  ]);
  Object.assign(actors, { kyawZin, hnin, aung, zawB1, viewer, assignOnly });
  await grantCommissionRole(t.prisma, 'E003', 'editor', 'B1');
  await grantCommissionRole(t.prisma, 'E005', 'viewer', 'company');
  await grantCommissionRole(t.prisma, 'E006', 'assign', 'company');
});
afterAll(async () => {
  await t.close();
});
afterEach(async () => {
  // hard-delete: CG-TEST-09 — test rows only; audit_events is append-only and is not touched
  await t.prisma.employee_commission_plans.deleteMany({});
  // hard-delete: CG-TEST-09 — removes the plans this test made (audit_events is append-only and is not touched)
  await t.prisma.commission_plan_tiers.deleteMany({
    where: { commission_plans: { name_mm: { not: POINT } } },
  });
  // hard-delete: CG-TEST-09 — test rows only; audit_events is append-only and is not touched
  await t.prisma.commission_plans.deleteMany({ where: { name_mm: { not: POINT } } });
});

type Expect = { status: number; code?: string; required?: string };
const OK = (status: number): Expect => ({ status });
const FORBIDDEN = (required: string): Expect => ({ status: 403, code: 'forbidden', required });
const COMPANY_ONLY: Expect = { status: 403, code: 'company_scope_required' };

interface Row {
  readonly name: string;
  readonly call: (
    caller: Caller,
    run: number,
  ) => Promise<{ status: number; body: { code?: string; context?: object } }>;
  readonly expected: Record<Actor, Expect>;
}

const TIERS = [{ from_amount: 0, to_amount: null, rate_percent: 10 }];
const WROTE_WIRE = '2026-10-05T10:00:00.123+06:30';
/** A plan of its own for one call, so no call depends on the one before it. */
const target = async (run: number, archived = false): Promise<string> =>
  (
    await buildCommissionPlan(t.prisma, {
      name: `Target ${run}`,
      at: new Date(WROTE_WIRE),
      ...(archived ? { archivedAt: new Date('2026-10-01T09:00:00+06:30') } : {}),
    })
  ).planId;
const WRITE_DENIED = (required: string): Record<Actor, Expect> => ({
  kyawZin: OK(200),
  hnin: FORBIDDEN(required),
  aung: FORBIDDEN(required),
  zawB1: COMPANY_ONLY,
  viewer: FORBIDDEN(required),
  assignOnly: FORBIDDEN(required),
});
const MATRIX: readonly Row[] = [
  {
    name: 'GET /v1/commission-plans (commission.view+)',
    call: (caller) => t.http.get('/api/v1/commission-plans').set('Cookie', caller.cookie),
    expected: {
      kyawZin: OK(200),
      hnin: FORBIDDEN('commission.view'),
      aung: FORBIDDEN('commission.view'),
      zawB1: COMPANY_ONLY,
      viewer: OK(200),
      assignOnly: OK(200),
    },
  },
  {
    name: 'POST /v1/commission-plans (commission.create)',
    call: (caller, run) =>
      t.http
        .post('/api/v1/commission-plans')
        .set('Cookie', caller.cookie)
        .send({ name_mm: `Matrix ${run}`, tiers: TIERS }),
    expected: {
      kyawZin: OK(201),
      hnin: FORBIDDEN('commission.create'),
      aung: FORBIDDEN('commission.create'),
      zawB1: COMPANY_ONLY,
      viewer: FORBIDDEN('commission.create'),
      assignOnly: FORBIDDEN('commission.create'),
    },
  },
  {
    name: 'PATCH /v1/commission-plans/{id} (commission.update)',
    call: async (caller, run) =>
      t.http
        .patch(`/api/v1/commission-plans/${await target(run)}`)
        .set('Cookie', caller.cookie)
        .send({ name_en: 'Matrix', expected_updated_at: WROTE_WIRE }),
    expected: WRITE_DENIED('commission.update'),
  },
  {
    name: 'POST /v1/commission-plans/{id}/new-version (commission.create)',
    call: async (caller, run) =>
      t.http
        .post(`/api/v1/commission-plans/${await target(run)}/new-version`)
        .set('Cookie', caller.cookie)
        .send({}),
    expected: { ...WRITE_DENIED('commission.create'), kyawZin: OK(201) },
  },
  {
    name: 'POST /v1/commission-plans/{id}/archive (commission.delete)',
    call: async (caller, run) =>
      t.http
        .post(`/api/v1/commission-plans/${await target(run)}/archive`)
        .set('Cookie', caller.cookie)
        .send({}),
    expected: WRITE_DENIED('commission.delete'),
  },
  {
    name: 'POST /v1/commission-plans/{id}/restore (commission.delete)',
    call: async (caller, run) =>
      t.http
        .post(`/api/v1/commission-plans/${await target(run, true)}/restore`)
        .set('Cookie', caller.cookie)
        .send({}),
    expected: WRITE_DENIED('commission.delete'),
  },
  {
    name: 'GET /v1/commission-plans/{id} (commission.view+)',
    call: async (caller, run) =>
      t.http.get(`/api/v1/commission-plans/${await target(run)}`).set('Cookie', caller.cookie),
    expected: {
      kyawZin: OK(200),
      hnin: FORBIDDEN('commission.view'),
      aung: FORBIDDEN('commission.view'),
      zawB1: COMPANY_ONLY,
      viewer: OK(200),
      assignOnly: OK(200),
    },
  },
  {
    name: 'GET /v1/employee-commission-plans (commission.view+)',
    call: (caller) => t.http.get('/api/v1/employee-commission-plans').set('Cookie', caller.cookie),
    expected: {
      kyawZin: OK(200),
      hnin: FORBIDDEN('commission.view'),
      aung: FORBIDDEN('commission.view'),
      zawB1: COMPANY_ONLY,
      viewer: OK(200),
      assignOnly: OK(200),
    },
  },
  {
    name: 'POST /v1/employee-commission-plans (commission.assign)',
    call: async (caller, run) =>
      t.http
        .post('/api/v1/employee-commission-plans')
        .set('Cookie', caller.cookie)
        .send({
          employee_id: FIXTURE_IDS.employees.E008,
          commission_plan_id: await target(run),
          // A start date of its own per call: the same date would update the row in place (200).
          effective_from: businessDateOf(new Date(Date.UTC(2027, 0, 1 + run))),
        }),
    expected: { ...WRITE_DENIED('commission.assign'), kyawZin: OK(201), assignOnly: OK(201) },
  },
  {
    name: 'POST /v1/employee-commission-plans/{id}/withdraw (commission.assign)',
    call: async (caller, run) =>
      t.http
        .post(
          `/api/v1/employee-commission-plans/${await buildAssignment(t.prisma, {
            employee: 'E008',
            plan: await target(run),
            from: '2026-10-01',
          })}/withdraw`,
        )
        .set('Cookie', caller.cookie)
        .send({ reason: 'Wrong start date' }),
    expected: { ...WRITE_DENIED('commission.assign'), assignOnly: OK(200) },
  },
  {
    name: 'PATCH /v1/employee-commission-plans/{id} (commission.assign)',
    call: async (caller, run) => {
      const id = await buildAssignment(t.prisma, {
        employee: 'E008',
        plan: await target(run),
        from: '2026-10-01',
      });
      const { updated_at: stamp } = await t.prisma.employee_commission_plans.findUniqueOrThrow({
        where: { id },
      });
      return t.http
        .patch(`/api/v1/employee-commission-plans/${id}`)
        .set('Cookie', caller.cookie)
        .send({ note: 'Matrix', expected_updated_at: stamp.toISOString() });
    },
    expected: { ...WRITE_DENIED('commission.assign'), assignOnly: OK(200) },
  },
  {
    name: 'GET /v1/commission/preview (commission.view+)',
    call: (caller) =>
      t.http.get('/api/v1/commission/preview?month=2026-09').set('Cookie', caller.cookie),
    expected: {
      kyawZin: OK(200),
      hnin: FORBIDDEN('commission.view'),
      aung: FORBIDDEN('commission.view'),
      zawB1: COMPANY_ONLY,
      viewer: OK(200),
      assignOnly: OK(200),
    },
  },
];

describe('add-commission-plans · commission · Commission data is private — company scope only', () => {
  for (const row of MATRIX) {
    describe(row.name, () => {
      it.each(ACTORS)('%s', async (actor) => {
        const res = await row.call(
          actors[actor],
          MATRIX.indexOf(row) * 100 + ACTORS.indexOf(actor),
        );
        const want = row.expected[actor];
        expect(res.status).toBe(want.status);
        if (want.code !== undefined) expect(res.body.code).toBe(want.code);
        if (want.required !== undefined)
          expect(res.body.context).toMatchObject({ required: want.required });
      });
    });
  }

  it('the matrix holds the rows of the twelve endpoints of the change', () => {
    expect(MATRIX.map((row) => row.name.split(' (')[0])).toStrictEqual([
      'GET /v1/commission-plans',
      'POST /v1/commission-plans',
      'PATCH /v1/commission-plans/{id}',
      'POST /v1/commission-plans/{id}/new-version',
      'POST /v1/commission-plans/{id}/archive',
      'POST /v1/commission-plans/{id}/restore',
      'GET /v1/commission-plans/{id}',
      'GET /v1/employee-commission-plans',
      'POST /v1/employee-commission-plans',
      'POST /v1/employee-commission-plans/{id}/withdraw',
      'PATCH /v1/employee-commission-plans/{id}',
      'GET /v1/commission/preview',
    ]);
  });
});
