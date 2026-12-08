import { ScopeType, businessDateOf } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildFinalizedRun } from './builders/commission.js';
import { assignRole } from './helpers/roles.js';
import { payrollRunsHttp, type PayrollRunsHttp } from './helpers/payroll-runs-http.js';
import { type FixturePerson, type SeededApp, seededApp } from './helpers/seeded.js';

// add-payroll-runs task 2.1 — "Payroll runs are private — company scope only" (P5-RULE-01 · P5-RULE-18 ·
// API-PERM-03 · API-PERM-07 · CG-TEST-05): the table of actors × endpoints. Monday 05/Oct/2026 10:00 AM.
// The table holds the five endpoints built so far (P5.RUN.01 – 04, 15); the entries and the review writes add
// their rows with their parts (A5 – A6), each in the same shape.
const { B1 } = FIXTURE_IDS.branches;
const { E003, E005, E006, E007 } = FIXTURE_IDS.employees;

let s: SeededApp;
let api: PayrollRunsHttp;

beforeAll(async () => {
  s = await seededApp(new Date('2026-10-05T10:00:00+06:30'));
  api = payrollRunsHttp(s);
  const roles: {
    name: string;
    employeeId: string;
    codes: string[];
    scope: ScopeType;
    branchIds?: string[];
  }[] = [
    {
      name: 'Payroll editor',
      employeeId: E003,
      codes: ['payroll.view', 'payroll.create', 'payroll.update', 'payroll.delete'],
      scope: ScopeType.BRANCHES,
      branchIds: [B1],
    },
    { name: 'Payroll viewer', employeeId: E006, codes: ['payroll.view'], scope: ScopeType.COMPANY },
    {
      name: 'Payroll updater',
      employeeId: E005,
      codes: ['payroll.view', 'payroll.update'],
      scope: ScopeType.COMPANY,
    },
    {
      name: 'Payroll deleter',
      employeeId: E007,
      codes: ['payroll.delete'],
      scope: ScopeType.COMPANY,
    },
  ];
  for (const role of roles) await assignRole(s.prisma, role);
});
afterAll(() => s.close());

let day = 0;
const dayOfMonth = (): string => {
  day += 1;
  return String(day).padStart(2, '0');
};

/** A fresh one-day DRAFT run (January 2027), for the calls that need an existing run. */
const freshRun = (): Promise<string> => {
  const at = `2027-01-${dayOfMonth()}`;
  return buildFinalizedRun(s.prisma, { start: at, end: at, status: 1 });
};

/** A fresh one-day DRAFT run in 2020, each earlier than the one before, so Calculate meets no earlier open run. */
let earlier = 0;
const earliestRun = (): Promise<string> => {
  earlier += 1;
  const at = businessDateOf(new Date(Date.UTC(2020, 11, 31 - earlier)));
  return buildFinalizedRun(s.prisma, { start: at, end: at, status: 1 });
};

type Call = (who: FixturePerson) => Promise<{ status: number; body: Record<string, unknown> }>;
const ENDPOINTS: Record<string, Call> = {
  'GET /payroll-runs': (who) => api.get(who),
  // a CUSTOM period of one day (January 2029) overlaps none of the others
  'POST /payroll-runs': (who) => {
    const at = `2029-01-${dayOfMonth()}`;
    return api.post(who, '', { period_type: 4, period_start: at, period_end: at });
  },
  'GET /payroll-runs/{id}': async (who) => api.get(who, `/${await freshRun()}`),
  'POST /payroll-runs/{id}/calculate': async (who) =>
    api.post(who, `/${await earliestRun()}/calculate`, {}),
  'POST /payroll-runs/{id}/cancel': async (who) =>
    api.post(who, `/${await freshRun()}/cancel`, { reason: 'Test' }),
};

// who → [list, create, detail, calculate, cancel]; a string is the 403 code, then the code required if any.
const FORBIDDEN = (required: string) => ({ status: 403, code: 'forbidden', required });
const SCOPE = { status: 403, code: 'company_scope_required' } as const;
const OK = (status: number) => ({ status });
const MATRIX: [string, FixturePerson, ...Expectation[]][] = [
  ['U Kyaw Zin (Admin, company)', 'E001', OK(200), OK(201), OK(200), OK(200), OK(200)],
  [
    'Ma Hnin (Manager B3, no payroll code)',
    'E002',
    FORBIDDEN('payroll.view'),
    FORBIDDEN('payroll.create'),
    FORBIDDEN('payroll.view'),
    FORBIDDEN('payroll.update'),
    FORBIDDEN('payroll.delete'),
  ],
  [
    'Ko Aung (Barber B3)',
    'E004',
    FORBIDDEN('payroll.view'),
    FORBIDDEN('payroll.create'),
    FORBIDDEN('payroll.view'),
    FORBIDDEN('payroll.update'),
    FORBIDDEN('payroll.delete'),
  ],
  ['Ko Zaw (Payroll editor at B1 only)', 'E003', SCOPE, SCOPE, SCOPE, SCOPE, SCOPE],
  [
    'company role with payroll.view only',
    'E006',
    OK(200),
    FORBIDDEN('payroll.create'),
    OK(200),
    FORBIDDEN('payroll.update'),
    FORBIDDEN('payroll.delete'),
  ],
  [
    'company role with payroll.view and payroll.update',
    'E005',
    OK(200),
    FORBIDDEN('payroll.create'),
    OK(200),
    OK(200),
    FORBIDDEN('payroll.delete'),
  ],
  [
    'company role with payroll.delete only',
    'E007',
    OK(200),
    FORBIDDEN('payroll.create'),
    OK(200),
    FORBIDDEN('payroll.update'),
    OK(200),
  ],
];
type Expectation = { status: number; code?: string; required?: string };

describe('the access matrix of the payroll run endpoints (spec "Payroll runs are private…")', () => {
  const endpoints = Object.keys(ENDPOINTS);
  for (const [actor, who, ...expected] of MATRIX) {
    it.each(endpoints.map((name, index) => [name, expected[index] as Expectation] as const))(
      `${actor}: %s`,
      async (name, want) => {
        const runsBefore = await s.prisma.payroll_runs.count();
        const res = await (ENDPOINTS[name] as Call)(who);
        expect(res.status).toBe(want.status);
        if (want.code !== undefined) expect(res.body.code).toBe(want.code);
        if (want.required !== undefined) {
          expect(res.body.context).toStrictEqual({ required: want.required });
        }
        if (
          want.status === 403 &&
          name.startsWith('POST /payroll-runs') &&
          !name.includes('{id}')
        ) {
          // a refused create writes nothing
          expect(await s.prisma.payroll_runs.count()).toBe(runsBefore);
        }
      },
    );
  }
});
