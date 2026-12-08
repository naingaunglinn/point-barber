import { randomUUID } from 'node:crypto';

import {
  AuditSource,
  type Mmk,
  PayrollLineKind,
  PayrollLineSource,
  PayrollSystemCode,
  sumMoney,
} from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import {
  buildAssignment,
  buildCommissionPlan,
  buildSaleLine,
  POINT_TIERS,
} from './builders/commission.js';
import {
  buildEarnLine,
  buildPayrollRun,
  buildRefundItem,
  buildReversalLine,
} from './builders/payroll-calc.js';
import { buildSalary } from './builders/salaries.js';
import { payrollRunsHttp, type PayrollRunsHttp } from './helpers/payroll-runs-http.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';
import { storeSetting } from './helpers/settings.js';

// add-payroll-runs tasks 3.3, 3.9 – 3.14 (and the row writes of 3.8) — Calculate, part 1: the entries, BASIC, the
// commission results and their EARN lines, the REVERSAL and its carry, the kept MANUAL lines and overrides, the
// ordered rebuild, the lock order and the audit row. September 2026 as in the brief; Monday 05/Oct/2026 10:00 AM.
// U Kyaw Zin is the Admin (E001); Ko Min E005, Ko Aung E004, Ma Hnin E002, Ko Htet E006.
const { B3 } = FIXTURE_IDS.branches;
const { E002, E004, E005, E006 } = FIXTURE_IDS.employees;
const SEPTEMBER = { start: '2026-09-01', end: '2026-09-30' };
const OCTOBER = { start: '2026-10-01', end: '2026-10-31' };
const at = (iso: string): Date => new Date(`${iso}+06:30`);

let s: SeededApp;
let api: PayrollRunsHttp;
let assignments: { min: string; aung: string };
let aungHaircut: { saleId: string; itemId: string };
let pointPlan: string;

beforeAll(async () => {
  s = await seededApp(at('2026-10-05T10:00:00'));
  api = payrollRunsHttp(s);
  const { planId } = await buildCommissionPlan(s.prisma, { name: 'Point', tiers: POINT_TIERS });
  pointPlan = planId;
  assignments = {
    min: await buildAssignment(s.prisma, { employee: 'E005', plan: planId, from: '2026-09-01' }),
    aung: await buildAssignment(s.prisma, { employee: 'E004', plan: planId, from: '2026-09-01' }),
  };
  await buildSalary(s.prisma, { employee: 'E005', amount: 300_000, from: '2026-09-01' });
  await buildSalary(s.prisma, { employee: 'E004', amount: 250_000, from: '2026-09-01' });
  await buildSalary(s.prisma, { employee: 'E002', amount: 400_000, from: '2026-09-01' });
  const sale = (employee: 'E004' | 'E005', amount: number, day: string, refund?: number) =>
    buildSaleLine(s.prisma, {
      branch: B3,
      employee,
      amount,
      finishedAt: at(`2026-09-${day}T12:00:00`),
      ...(refund === undefined ? {} : { refund }),
    });
  for (const [amount, day] of [
    [8_000, '01'],
    [8_000, '14'],
    [3_000, '14'],
    [8_000, '25'],
  ] as const) {
    await sale('E005', amount, day);
  }
  await sale('E004', 10_000, '07');
  aungHaircut = await sale('E004', 10_000, '21');
  await sale('E004', 10_000, '28');
  await sale('E004', 3_000, '28', 3_000); // refunded on 29/Sep, before the Calculate
  await sale('E004', 2_000, '28');
});
afterAll(() => s.close());

beforeEach(async () => {
  s.clock?.set(at('2026-10-05T10:00:00'));
  // hard-delete: CG-TEST-09 — clears the payroll tables before each case, child rows first
  await s.prisma.payroll_lines.deleteMany();
  // hard-delete: CG-TEST-09 — clears the payroll tables before each case, child rows first
  await s.prisma.payroll_attendance_items.deleteMany();
  // hard-delete: CG-TEST-09 — clears the payroll tables before each case, child rows first
  await s.prisma.commission_result_lines.deleteMany();
  // hard-delete: CG-TEST-09 — clears the payroll tables before each case, child rows first
  await s.prisma.commission_results.deleteMany();
  // hard-delete: CG-TEST-09 — clears the payroll tables before each case, child rows first
  await s.prisma.payroll_entries.deleteMany();
  // hard-delete: CG-TEST-09 — clears the payroll tables before each case, child rows first
  await s.prisma.payroll_runs.deleteMany();
});

const calculate = (run: string, who: 'E001' | 'E006' = 'E001') =>
  api.post(who, `/${run}/calculate`, {});
const entryOf = (run: string, employee: string) =>
  s.prisma.payroll_entries.findFirstOrThrow({
    where: { payroll_run_id: run, employee_id: employee },
  });
const linesOf = async (run: string, employee: string) =>
  s.prisma.payroll_lines.findMany({
    where: { payroll_entries: { payroll_run_id: run, employee_id: employee } },
    include: { payroll_line_categories: { select: { system_code: true } } },
    orderBy: { sort_order: 'asc' },
  });
const septemberRun = () => buildPayrollRun(s.prisma, { ...SEPTEMBER, status: 1 });

describe('the first Calculate (spec "Calculate is one synchronous transaction…")', () => {
  it('200, status 2, the snapshot with the ten fingerprint groups, the entries and their totals', async () => {
    const run = await septemberRun();
    const res = await calculate(run);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      status: 2,
      calculated_at: '2026-10-05T10:00:00.000+06:30',
      calculated_by: { user_id: FIXTURE_IDS.users.E001 },
    });
    // jsonb keeps its keys in its own order, so the ten are compared as a set
    expect(Object.keys(res.body.rules_snapshot.inputs_fingerprint).sort()).toStrictEqual(
      [
        'sales',
        'refunds',
        'attendance',
        'leaves',
        'shifts',
        'salaries',
        'assignments',
        'receivables',
        'settings',
        'runs',
      ].sort(),
    );
    expect(res.body.rules_snapshot).toHaveProperty('late_grace_minutes');
    const entries = await s.prisma.payroll_entries.findMany({ where: { payroll_run_id: run } });
    expect(
      Object.fromEntries(entries.map((row) => [row.employee_id, String(row.gross_amount)])),
    ).toStrictEqual({ [E005]: '304050', [E004]: '254800', [E002]: '400000' });
    expect(sumMoney(entries.map((row) => row.net_amount as Mmk))).toBe(958_850n);
  });

  it('Ko Min: base 27,000, 4,050 shared 1,200 / 1,200 / 450 / 1,200, a COMMISSION line of 4,050', async () => {
    const run = await septemberRun();
    await calculate(run);
    const result = await s.prisma.commission_results.findFirstOrThrow({
      where: { payroll_run_id: run, employee_id: E005 },
      include: { commission_result_lines: true },
    });
    expect([result.commissionable_amount, result.commission_amount]).toStrictEqual([
      27_000n,
      4_050n,
    ]);
    expect(Number(result.effective_rate_percent)).toBe(15);
    expect(
      result.commission_result_lines
        .map((line) => line.commission_amount)
        .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
    ).toStrictEqual([450n, 1_200n, 1_200n, 1_200n]);
    const lines = await linesOf(run, E005);
    expect(
      lines.map((line) => [line.payroll_line_categories.system_code, line.amount, line.source]),
    ).toStrictEqual([
      [PayrollSystemCode.BASIC, 300_000n, PayrollLineSource.AUTO],
      [PayrollSystemCode.COMMISSION, 4_050n, PayrollLineSource.AUTO],
    ]);
    expect(lines[1]?.commission_result_id).toBe(result.id);
  });

  it('Ko Aung: the refunded 3,000 is out of the base (32,000), 4,800 commission; Ma Hnin has no COMMISSION line', async () => {
    const run = await septemberRun();
    await calculate(run);
    const result = await s.prisma.commission_results.findFirstOrThrow({
      where: { payroll_run_id: run, employee_id: E004 },
    });
    expect([result.commissionable_amount, result.commission_amount]).toStrictEqual([
      32_000n,
      4_800n,
    ]);
    expect(await linesOf(run, E002)).toHaveLength(1);
  });

  it('writes one payroll.calculate audit row with the before-image of the derived rows', async () => {
    const run = await septemberRun();
    await calculate(run);
    const rows = await s.prisma.audit_events.findMany({
      where: { action: 'payroll.calculate', entity_id: run, source: AuditSource.APP },
    });
    expect(rows).toHaveLength(1);
    expect(Object.keys(rows[0]?.before_data as object)).toEqual(
      expect.arrayContaining([
        'status',
        'entries',
        'lines',
        'attendance_items',
        'commission_results',
        'commission_result_lines',
      ]),
    );
  });

  it('a setting changed afterwards leaves the snapshot alone until the next Calculate', async () => {
    await storeSetting(s, 'payroll.late_grace_minutes', 10);
    const run = await septemberRun();
    expect((await calculate(run)).body.rules_snapshot.late_grace_minutes).toBe(10);
    await storeSetting(s, 'payroll.late_grace_minutes', 5);
    expect((await api.get('E001', `/${run}`)).body.rules_snapshot.late_grace_minutes).toBe(10);
    s.clock?.set(at('2026-10-05T11:00:00'));
    expect((await calculate(run)).body.rules_snapshot.late_grace_minutes).toBe(5);
  });
});

describe('the repeat, the guards and the lock (spec "Calculate is one synchronous transaction…")', () => {
  it('a repeat on status 2 recalculates: 200, a new calculated_at, the same rows (no duplicate)', async () => {
    const run = await septemberRun();
    await calculate(run);
    const before = await s.prisma.payroll_lines.count();
    s.clock?.set(at('2026-10-05T11:00:00'));
    const again = await calculate(run);
    expect([again.status, again.body.calculated_at]).toStrictEqual([
      200,
      '2026-10-05T11:00:00.000+06:30',
    ]);
    expect(await s.prisma.payroll_lines.count()).toBe(before);
    expect(await s.prisma.payroll_entries.count({ where: { payroll_run_id: run } })).toBe(3);
  });

  it('two Calculates together are both 200 and leave one set of entries', async () => {
    const run = await septemberRun();
    const both = await Promise.all([calculate(run), calculate(run)]);
    expect(both.map((res) => res.status)).toStrictEqual([200, 200]);
    expect(await s.prisma.payroll_entries.count({ where: { payroll_run_id: run } })).toBe(3);
    expect(await s.prisma.commission_results.count({ where: { payroll_run_id: run } })).toBe(2);
  });

  it('an earlier run still open: 409 earlier_run_open with its id and the later run unchanged', async () => {
    const september = await septemberRun();
    const october = await buildPayrollRun(s.prisma, { ...OCTOBER, status: 1 });
    const res = await calculate(october);
    expect([res.status, res.body.code, res.body.context]).toStrictEqual([
      409,
      'earlier_run_open',
      { run_id: september },
    ]);
    expect((await s.prisma.payroll_runs.findFirstOrThrow({ where: { id: october } })).status).toBe(
      1,
    );
    expect((await api.post('E001', `/${september}/cancel`, { reason: 'Test' })).status).toBe(200);
    expect((await calculate(october)).status).toBe(200);
  });

  it('a FINALIZED run is 423 locked, a CANCELLED run 409 invalid_transition', async () => {
    const finalized = await buildPayrollRun(s.prisma, { ...SEPTEMBER, status: 3 });
    const locked = await calculate(finalized);
    expect([locked.status, locked.body.code]).toStrictEqual([423, 'locked']);
    const cancelled = await buildPayrollRun(s.prisma, {
      start: '2026-08-01',
      end: '2026-08-31',
      status: 0,
    });
    const refused = await calculate(cancelled);
    expect([refused.status, refused.body.code]).toStrictEqual([409, 'invalid_transition']);
  });

  it('Ko Htet (no payroll code) is 403 forbidden and nothing changes; an unknown run is 404', async () => {
    const run = await septemberRun();
    const res = await calculate(run, 'E006');
    expect([res.status, res.body.code]).toStrictEqual([403, 'forbidden']);
    expect((await s.prisma.payroll_runs.findFirstOrThrow({ where: { id: run } })).status).toBe(1);
    expect((await calculate(randomUUID())).status).toBe(404);
  });
});

describe('MANUAL lines and overrides survive (spec "Calculate keeps the MANUAL lines…")', () => {
  it('a MANUAL earning stays with its id, and an override of BASIC is re-applied', async () => {
    const run = await septemberRun();
    await calculate(run);
    const company = await s.prisma.companies.findFirstOrThrow({ select: { id: true } });
    const meal = await s.prisma.payroll_line_categories.create({
      data: {
        id: randomUUID(),
        company_id: company.id,
        name_mm: 'Meal',
        name_en: 'Meal',
        kind: PayrollLineKind.EARNING,
        sort_order: 50,
      },
    });
    const hnin = await entryOf(run, E002);
    const manual = await s.prisma.payroll_lines.create({
      data: {
        id: randomUUID(),
        payroll_entry_id: hnin.id,
        category_id: meal.id,
        kind: PayrollLineKind.EARNING,
        source: PayrollLineSource.MANUAL,
        description_mm: 'Meal',
        amount: 20_000n,
        sort_order: 501,
      },
    });
    const min = await linesOf(run, E005);
    await s.prisma.payroll_lines.update({
      where: { id: min[0]?.id ?? '' },
      data: {
        amount: 280_000n,
        override_reason: 'Bus broke down',
        override_by_user_id: FIXTURE_IDS.users.E001,
      },
    });
    s.clock?.set(at('2026-10-05T11:00:00'));
    expect((await calculate(run)).status).toBe(200);
    const kept = await s.prisma.payroll_lines.findFirstOrThrow({ where: { id: manual.id } });
    expect([kept.amount, kept.source, kept.auto_amount]).toStrictEqual([20_000n, 2, null]);
    expect((await entryOf(run, E002)).gross_amount).toBe(420_000n);
    const basic = (await linesOf(run, E005))[0];
    expect([basic?.amount, basic?.auto_amount, basic?.override_reason]).toStrictEqual([
      280_000n,
      300_000n,
      'Bus broke down',
    ]);
    expect((await entryOf(run, E005)).gross_amount).toBe(284_050n);
    expect((await entryOf(run, E005)).basic_salary_amount).toBe(300_000n);
  });
});

describe('the REVERSAL and the carry (spec "A refund after finalize…", "The reversal carry…")', () => {
  it('a refund of 4,000 on 08/Oct becomes a REVERSAL of -600 and a COMMISSION_REVERSAL line of 600', async () => {
    const september = await buildPayrollRun(s.prisma, { ...SEPTEMBER, status: 3 });
    const earn = await buildEarnLine(s.prisma, {
      run: september,
      employee: 'E004',
      assignment: assignments.aung,
      saleItem: aungHaircut.itemId,
      branch: B3,
      base: 10_000,
      commission: 1_500,
    });
    const refund = await buildRefundItem(s.prisma, {
      ...aungHaircut,
      branch: B3,
      amount: 4_000,
      at: at('2026-10-08T10:00:00'),
    });
    const october = await buildPayrollRun(s.prisma, { ...OCTOBER, status: 1 });
    s.clock?.set(at('2026-10-09T10:00:00'));
    expect((await calculate(october)).status).toBe(200);
    const result = await s.prisma.commission_results.findFirstOrThrow({
      where: { payroll_run_id: october, employee_id: E004 },
      include: { commission_result_lines: true },
    });
    expect(result.commission_amount).toBe(0n);
    expect(result.commission_result_lines).toMatchObject([
      {
        kind: 2,
        base_amount: -4_000n,
        commission_amount: -600n,
        refund_item_id: refund.refundItemId,
        original_line_id: earn,
      },
    ]);
    expect(Number(result.commission_result_lines[0]?.rate_percent)).toBe(15);
    const entry = await entryOf(october, E004);
    expect([entry.gross_amount, entry.deduction_amount, entry.net_amount]).toStrictEqual([
      250_000n,
      600n,
      249_400n,
    ]);
    const line = (await linesOf(october, E004)).find(
      (row) => row.payroll_line_categories.system_code === PayrollSystemCode.COMMISSION_REVERSAL,
    );
    expect([line?.kind, line?.amount, line?.commission_result_id]).toStrictEqual([
      PayrollLineKind.DEDUCTION,
      600n,
      result.id,
    ]);
  });

  it('calculated twice, the refund is reversed once (commission_result_lines_one_reversal)', async () => {
    const september = await buildPayrollRun(s.prisma, { ...SEPTEMBER, status: 3 });
    await buildEarnLine(s.prisma, {
      run: september,
      employee: 'E004',
      assignment: assignments.aung,
      saleItem: aungHaircut.itemId,
      branch: B3,
      base: 10_000,
      commission: 1_500,
    });
    const refund = await buildRefundItem(s.prisma, {
      ...aungHaircut,
      branch: B3,
      amount: 4_000,
      at: at('2026-10-08T10:00:00'),
    });
    const october = await buildPayrollRun(s.prisma, { ...OCTOBER, status: 1 });
    s.clock?.set(at('2026-10-09T10:00:00'));
    await calculate(october);
    expect((await calculate(october)).status).toBe(200);
    // This refund item only: the earlier case's refund of the same sale line is still there (refunds are not cleared).
    expect(
      await s.prisma.commission_result_lines.count({
        where: { kind: 2, refund_item_id: refund.refundItemId },
      }),
    ).toBe(1);
  });

  it('Ko Htet: 900 outstanding from October is collected from the 200,000 salary in November', async () => {
    // The plan "Point" of `beforeAll` (a second one breaks `commission_plans_name_active`).
    const plan = { planId: pointPlan };
    const assignment = await buildAssignment(s.prisma, {
      employee: 'E006',
      plan: plan.planId,
      from: '2026-09-15',
    });
    const sale = await buildSaleLine(s.prisma, {
      branch: B3,
      employee: 'E006',
      amount: 6_000,
      finishedAt: at('2026-09-20T12:00:00'),
    });
    const september = await buildPayrollRun(s.prisma, { ...SEPTEMBER, status: 3 });
    const earn = await buildEarnLine(s.prisma, {
      run: september,
      employee: 'E006',
      assignment,
      saleItem: sale.itemId,
      branch: B3,
      base: 6_000,
      commission: 900,
    });
    const refund = await buildRefundItem(s.prisma, {
      saleId: sale.saleId,
      itemId: sale.itemId,
      branch: B3,
      amount: 6_000,
      at: at('2026-10-08T10:00:00'),
    });
    const october = await buildPayrollRun(s.prisma, { ...OCTOBER, status: 3 });
    await buildReversalLine(s.prisma, {
      run: october,
      employee: 'E006',
      assignment,
      original: earn,
      refundItem: refund.refundItemId,
      branch: B3,
      base: -6_000,
      commission: -900,
    });
    await buildSalary(s.prisma, { employee: 'E006', amount: 200_000, from: '2026-11-01' });
    const november = await buildPayrollRun(s.prisma, {
      start: '2026-11-01',
      end: '2026-11-30',
      status: 1,
    });
    s.clock?.set(at('2026-12-01T10:00:00'));
    expect((await calculate(november)).status).toBe(200);
    const entry = await entryOf(november, E006);
    expect([entry.gross_amount, entry.deduction_amount, entry.net_amount]).toStrictEqual([
      200_000n,
      900n,
      199_100n,
    ]);
    const line = (await linesOf(november, E006)).find(
      (row) => row.payroll_line_categories.system_code === PayrollSystemCode.COMMISSION_REVERSAL,
    );
    expect([line?.amount, line?.source, line?.commission_result_id]).toStrictEqual([
      900n,
      PayrollLineSource.AUTO,
      null,
    ]);
  });
});
