import { ScopeType } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { buildSalary } from './builders/salaries.js';
import { assignRole } from './helpers/roles.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-salaries-pay-tab task 2.2 — spec "Pay data is private — salary, share and category endpoints need a
// company-scope grant" for P5.EPY.02 / 03 / 04 (P5-RULE-01 · P5-RULE-18 · API-PERM-07), one row per
// endpoint and one column per caller. U Kyaw Zin is the Admin; Ma Hnin the Manager of B3 (no private code);
// Ko Min a Barber on his own id; Ko Zaw holds "Payroll viewer" and "Payroll editor" at B1 only; Ko Htet
// "Payroll editor" (`payroll.update` only) and Ko Thura "Payroll viewer" (`payroll.view` only), both at
// company scope. Monday 05/Oct/2026, 10:00 AM MMT.
type Actor = 'kyawZin' | 'hnin' | 'min' | 'zawB1' | 'editor' | 'viewer';
const ACTORS: readonly Actor[] = ['kyawZin', 'hnin', 'min', 'zawB1', 'editor', 'viewer'];
const PERSON = {
  kyawZin: 'E001',
  hnin: 'E002',
  min: 'E005',
  zawB1: 'E003',
  editor: 'E006',
  viewer: 'E007',
} as const;
let t: SeededApp;
const cookies = {} as Record<Actor, string>;
const { employees, branches } = FIXTURE_IDS;

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T10:00:00+06:30') });
  for (const actor of ACTORS) cookies[actor] = (await t.signIn(PERSON[actor])).cookie;
  const grant = (name: string, person: keyof typeof employees, codes: string[], scope: ScopeType) =>
    assignRole(t.prisma, {
      name,
      employeeId: employees[person],
      codes,
      scope,
      ...(scope === ScopeType.BRANCHES ? { branchIds: [branches.B1] } : {}),
    });
  await grant('Payroll viewer', 'E003', ['payroll.view', 'payroll.update'], ScopeType.BRANCHES);
  await grant('Payroll editor', 'E006', ['payroll.update'], ScopeType.COMPANY);
  await grant('Payroll viewer', 'E007', ['payroll.view'], ScopeType.COMPANY);
});
afterAll(async () => {
  await t.close();
});
afterEach(async () => {
  // hard-delete: CG-TEST-09 — test rows only; audit_events is append-only and is not touched
  await t.prisma.employee_salaries.deleteMany({});
});

type Expect = { status: number; code?: string; required?: string };
const OK = (status: number): Expect => ({ status });
const FORBIDDEN = (required: string): Expect => ({ status: 403, code: 'forbidden', required });
const COMPANY_ONLY: Expect = { status: 403, code: 'company_scope_required' };
type Res = { status: number; body: { code?: string; context?: { required?: string } } };

interface Row {
  readonly name: string;
  readonly call: (cookie: string, run: number) => Promise<Res>;
  readonly expected: Record<Actor, Expect>;
}

const API = `/api/v1/employees/${employees.E008}/salaries`;
const MATRIX: readonly Row[] = [
  {
    name: 'GET …/salaries (payroll.view+)',
    call: (cookie) => t.http.get(API).set('Cookie', cookie),
    expected: {
      kyawZin: OK(200),
      hnin: FORBIDDEN('payroll.view'),
      min: FORBIDDEN('payroll.view'),
      zawB1: COMPANY_ONLY,
      editor: OK(200),
      viewer: OK(200),
    },
  },
  {
    name: 'POST …/salaries (payroll.update)',
    call: (cookie, run) =>
      t.http
        .post(API)
        .set('Cookie', cookie)
        .send({
          basic_salary_amount: 100_000,
          effective_from: `2026-11-${String(run + 1).padStart(2, '0')}`,
        }),
    expected: {
      kyawZin: OK(201),
      hnin: FORBIDDEN('payroll.update'),
      min: FORBIDDEN('payroll.update'),
      zawB1: COMPANY_ONLY,
      editor: OK(201),
      viewer: FORBIDDEN('payroll.update'),
    },
  },
  {
    name: 'POST …/salaries/{id}/withdraw (payroll.update)',
    call: async (cookie) => {
      const id = await buildSalary(t.prisma, {
        employee: 'E008',
        amount: 100_000,
        from: '2026-12-01',
      });
      return t.http
        .post(`${API}/${id}/withdraw`)
        .set('Cookie', cookie)
        .send({ reason: 'Entered by mistake' });
    },
    expected: {
      kyawZin: OK(200),
      hnin: FORBIDDEN('payroll.update'),
      min: FORBIDDEN('payroll.update'),
      zawB1: COMPANY_ONLY,
      editor: OK(200),
      viewer: FORBIDDEN('payroll.update'),
    },
  },
];

describe('add-salaries-pay-tab · Pay data is private (P5.EPY.02 / 03 / 04)', () => {
  for (const row of MATRIX) {
    it.each(ACTORS)(`${row.name} — %s`, async (actor) => {
      const want = row.expected[actor];
      const res = await row.call(cookies[actor], ACTORS.indexOf(actor));
      expect(res.status).toBe(want.status);
      if (want.code !== undefined) expect(res.body.code).toBe(want.code);
      if (want.required !== undefined) expect(res.body.context?.required).toBe(want.required);
    });
  }

  it('Scenario: Ko Min reads nothing of his own pay — 403 forbidden on his own id', async () => {
    const res = await t.http
      .get(`/api/v1/employees/${employees.E005}/salaries`)
      .set('Cookie', cookies.min);
    expect([res.status, res.body.code]).toStrictEqual([403, 'forbidden']);
  });

  it('Scenario: The Admin reads his own history (reading is not refused)', async () => {
    const res = await t.http
      .get(`/api/v1/employees/${employees.E001}/salaries`)
      .set('Cookie', cookies.kyawZin);
    expect(res.status).toBe(200);
  });
});
