import { ScopeType } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildPayrollRun } from './builders/payroll-calc.js';
import { seedPayrollScenario } from './builders/report-ops-payroll.js';
import { seedSalesScenario } from './builders/report-scenario.js';
import { type FixturePerson, type SeededApp, seededApp } from './helpers/seeded.js';
import { assignRole } from './helpers/roles.js';
import { statementsOf } from './helpers/statements.js';

// add-reports-operations tasks 5.1 and 5.3 (group 5 — report ⑦ final months · P8.RPT.08 · P8-RULE-15 ⑦ · D-COM-01 – 04 ·
// D-PAYR-06 / 08 · P5-RULE-05 / 09 · OP3 ★ · owner OP-M2 = A, OP-M3 = A · risk R2): money and permission rules, so the
// exact amounts of the scenario rows. RUN-SEP is FINALIZED, 100 % B3; Ko Aung (E004) 400,000 → 60,000 → gross
// 360,000, deduction 20,000 (R1 instalment); Ko Min (E005) 250,000. Monday 05/Oct/2026 6:00 PM MMT; U Kyaw Zin is
// Admin, Ma Hnin Manager (B3), Ko Zaw (E003) holds the private code at B3 only.
const { B1, B3 } = FIXTURE_IDS.branches;
const { E004: AUNG, E005: MIN } = FIXTURE_IDS.employees;
const CODE = 'report_commission_payroll.view';
let t: SeededApp;

beforeAll(async () => {
  t = await seededApp(new Date('2026-10-05T18:00:00+06:30'));
  await seedSalesScenario(t.prisma);
  await seedPayrollScenario(t.prisma);
  // A CANCELLED run of September and a CALCULATED run of August never count as final (risk R2).
  await buildPayrollRun(t.prisma, { start: '2026-09-01', end: '2026-09-30', status: 0 });
  await buildPayrollRun(t.prisma, { start: '2026-08-01', end: '2026-08-31', status: 2 });
  await assignRole(t.prisma, {
    name: 'Private viewer at B3',
    employeeId: FIXTURE_IDS.employees.E003,
    codes: [CODE],
    scope: ScopeType.BRANCHES,
    branchIds: [B3],
  });
}, 90_000);
afterAll(() => t.close());

const get = async (person: FixturePerson, query = '') => {
  const { cookie } = await t.signIn(person);
  return t.http.get(`/api/v1/reports/commission-payroll${query}`).set('Cookie', cookie);
};

const SEPTEMBER = 'from=2026-09-01&to=2026-09-30';
type Row = Record<string, unknown>;
const rowOf = (rows: Row[], employee: string): Row | undefined =>
  rows.find((row) => (row.employee as { id: string }).id === employee);
const metric = (body: { summary: { key: string; value: number | null }[] }, key: string) =>
  body.summary.find((entry) => entry.key === key)?.value;

describe('add-reports-operations · reports-dashboards · Report ⑦ shows each employee’s finalized months', () => {
  it('Scenario: September, finalized — Ko Aung and Ko Min', async () => {
    const res = await get('E001', `?${SEPTEMBER}&detail=by_employee_month`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      report_key: 'commission_payroll',
      period: { from: '2026-09-01', to: '2026-09-30' },
      scope: { level: 'company', branch_ids: [B1, FIXTURE_IDS.branches.B2, B3] },
    });
    const rows: Row[] = res.body.detail.rows;
    expect(rows).toHaveLength(2);
    expect(rowOf(rows, AUNG)).toMatchObject({
      month: '2026-09',
      run_status: 3,
      provisional: false,
      commissionable: 400_000,
      tier_reached: 1,
      commission: 60_000,
      reversal: 0,
      basic: 300_000,
      gross: 360_000,
      deduction: 20_000,
      net: 340_000,
      paid_at: null,
    });
    expect(rowOf(rows, MIN)).toMatchObject({
      run_status: 3,
      provisional: false,
      commissionable: 0,
      tier_reached: null,
      commission: 0,
      reversal: 0,
      basic: 250_000,
      gross: 250_000,
      deduction: 0,
      net: 250_000,
    });
    expect(res.body.flags).toStrictEqual([]);
  });

  it('the summary holds the six members of the final months, final months only', async () => {
    const res = await get('E001', `?${SEPTEMBER}`);
    expect(res.status).toBe(200);
    expect(res.body.summary.map((entry: { key: string }) => entry.key)).toStrictEqual([
      'commissionable_amount',
      'commission_amount',
      'reversal_amount',
      'gross_amount',
      'deduction_amount',
      'net_amount',
    ]);
    expect(metric(res.body, 'commissionable_amount')).toBe(400_000);
    expect(metric(res.body, 'commission_amount')).toBe(60_000);
    expect(metric(res.body, 'reversal_amount')).toBe(0);
    expect(metric(res.body, 'gross_amount')).toBe(610_000);
    expect(metric(res.body, 'deduction_amount')).toBe(20_000);
    expect(metric(res.body, 'net_amount')).toBe(590_000);
  });

  it('Scenario: Employee filter — Ko Min’s row only', async () => {
    const res = await get('E001', `?${SEPTEMBER}&employee_id=${MIN}&detail=by_employee_month`);
    expect(res.status).toBe(200);
    const rows: Row[] = res.body.detail.rows;
    expect(rows.map((row) => (row.employee as { id: string }).id)).toStrictEqual([MIN]);
    expect(metric(res.body, 'gross_amount')).toBe(250_000);
  });

  it('a CANCELLED run is ignored and a CALCULATED run is not final (risk R2)', async () => {
    const res = await get('E001', '?from=2026-08-01&to=2026-09-30&detail=by_employee_month');
    expect(res.status).toBe(200);
    const rows: Row[] = res.body.detail.rows;
    expect(rows.every((row) => row.month === '2026-09')).toBe(true);
    expect(metric(res.body, 'gross_amount')).toBe(610_000);
  });
});

describe('add-reports-operations · reports-dashboards · Report ⑦’s branch filter narrows the branch-split members', () => {
  it('Scenario: September at B3 — commission 60,000, gross 610,000, deduction and net null', async () => {
    const res = await get('E001', `?${SEPTEMBER}&branch_id=${B3}&detail=by_employee_month`);
    expect(res.status).toBe(200);
    expect(metric(res.body, 'commission_amount')).toBe(60_000);
    expect(metric(res.body, 'gross_amount')).toBe(610_000);
    expect(metric(res.body, 'deduction_amount')).toBeNull();
    expect(metric(res.body, 'net_amount')).toBeNull();
    const rows: Row[] = res.body.detail.rows;
    expect(rowOf(rows, AUNG)).toMatchObject({
      commission: 60_000,
      gross: 360_000,
      basic: null,
      deduction: null,
      net: null,
    });
  });

  it('Scenario: September at B1 — commission 0 and gross 0', async () => {
    const res = await get('E001', `?${SEPTEMBER}&branch_id=${B1}`);
    expect(res.status).toBe(200);
    expect(metric(res.body, 'commission_amount')).toBe(0);
    expect(metric(res.body, 'gross_amount')).toBe(0);
  });
});

describe('add-reports-operations · reports-dashboards · Report ⑦ answers only a company-scope holder', () => {
  it('Scenario: Manager without the code — 403 forbidden with the required code', async () => {
    const res = await get('E002', `?${SEPTEMBER}`);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('forbidden');
    expect(res.body.context).toMatchObject({ required: CODE });
  });

  it('Scenario: a branch-scope grant at B3 — 403 company_scope_required, with and without branch_id', async () => {
    const withBranch = await get('E003', `?${SEPTEMBER}&branch_id=${B3}`);
    expect(withBranch.status).toBe(403);
    expect(withBranch.body.code).toBe('company_scope_required');
    const without = await get('E003', `?${SEPTEMBER}`);
    expect(without.status).toBe(403);
    expect(without.body.code).toBe('company_scope_required');
  });

  it('Scenario: Admin — 200 with the company scope', async () => {
    const res = await get('E001', `?${SEPTEMBER}`);
    expect(res.status).toBe(200);
    expect(res.body.scope.level).toBe('company');
  });
});

describe('add-reports-operations · reports-dashboards · Report ⑦ paging and statements (CG-DB-09)', () => {
  it('the detail pages by a cursor over (month, employee, run), two rows in two pages', async () => {
    const first = await get('E001', `?${SEPTEMBER}&limit=1`);
    expect(first.body.detail.rows).toHaveLength(1);
    expect(first.body.detail.total_rows).toBe(2);
    expect(first.body.detail.next_cursor).not.toBeNull();
    const second = await get(
      'E001',
      `?${SEPTEMBER}&limit=1&cursor=${first.body.detail.next_cursor}`,
    );
    expect(second.body.detail.rows).toHaveLength(1);
    expect(second.body.detail.next_cursor).toBeNull();
    expect(second.body.detail.rows[0].employee.id).not.toBe(first.body.detail.rows[0].employee.id);
    const bad = await get('E001', `?${SEPTEMBER}&cursor=not-a-cursor`);
    expect(bad.status).toBe(400);
  });

  it('the number of statements does not grow with the months or the rows', async () => {
    await get('E001', `?${SEPTEMBER}`); // warms the session and the settings
    const one = await statementsOf(() => get('E001', `?${SEPTEMBER}`));
    const many = await statementsOf(() => get('E001', '?from=2026-01-01&to=2026-09-30'));
    expect(many.length).toBe(one.length);
  });
});
