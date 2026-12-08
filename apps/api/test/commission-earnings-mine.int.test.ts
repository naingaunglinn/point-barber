import { CommissionPlanStatus, SaleItemLineType, SaleStatus } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { Earnings } from '../src/modules/commission/index.js';
import {
  POINT_V2_TIERS,
  buildAssignment,
  buildCommissionPlan,
  buildFinalizedRun,
  buildSaleLine,
} from './builders/commission.js';
import { finished, mmt } from './helpers/estimate-sales.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-commission-estimate tasks 1.10, 1.11, 1.13 and 1.15 — "Own sales are the SERVICE lines…", "The month's
// commissionable amount and commission estimate are summed over the month's assignments", "Current tier and next
// tier…", "The final figure appears once the month's run is PUBLISHED or PAID" and "Earnings.forDashboard maps…"
// (P5.CMS.02 · P8.DSH.03 · P5-RULE-02 · owner C5), through `GET /v1/me/earnings`. Monday 05/Oct/2026, 5:00 PM MMT.
// Finished rows are immutable, so each scenario reads an employee of its own; the world is built once.
const { branches, employees } = FIXTURE_IDS;
const POINT = 'Point ပုံမှန်';
type Caller = { readonly cookie: string };
let t: SeededApp;
let aung: Caller;
let min: Caller;
let htet: Caller;
let kyawZin: Caller;
let plan: string;

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T17:00:00+06:30') });
  plan = (await t.prisma.commission_plans.findFirstOrThrow({ where: { name_mm: POINT } })).id;
  await t.prisma.employees.updateMany({
    where: { id: { in: Object.values(employees) } },
    data: { show_own_earnings: true },
  });
  [aung, min, htet, kyawZin] = await Promise.all([
    t.signIn('E004'),
    t.signIn('E005'),
    t.signIn('E006'),
    t.signIn('E001'),
  ]);

  // Ko Aung (E004): row from 01/Sep; September 32,000; October 2,240,000 before today and 25,000 today.
  await buildAssignment(t.prisma, { employee: 'E004', plan, from: '2026-09-01' });
  await finished(t, 'E004', 10_000, mmt('2026-09-07'));
  await finished(t, 'E004', 10_000, mmt('2026-09-21'));
  await finished(t, 'E004', 15_000, mmt('2026-09-28'), { refund: 3_000 });
  await finished(t, 'E004', 2_240_000, mmt('2026-10-02'));
  await finished(t, 'E004', 10_000, mmt('2026-10-05', '10:00:00'));
  await finished(t, 'E004', 15_000, mmt('2026-10-05', '11:00:00'));
  // What does not count: a PRODUCT line of 5,000 and an OPEN sale with a Haircut of 10,000.
  await finished(t, 'E004', 5_000, mmt('2026-10-05', '12:00:00'), {
    lineType: SaleItemLineType.PRODUCT,
  });
  await buildSaleLine(t.prisma, {
    branch: branches.B3,
    employee: 'E004',
    amount: 10_000,
    status: SaleStatus.OPEN,
  });
  // Ko Min (E005): row from 03/Oct; 01/Oct 8,000, 03/Oct 11,000, today 8,000.
  await buildAssignment(t.prisma, { employee: 'E005', plan, from: '2026-10-03' });
  await finished(t, 'E005', 8_000, mmt('2026-10-01'));
  await finished(t, 'E005', 11_000, mmt('2026-10-03'));
  await finished(t, 'E005', 8_000, mmt('2026-10-05', '10:42:00'));
  // Ko Htet (E006): no assignment, a Haircut of 6,000 at B1 today.
  await finished(t, 'E006', 6_000, mmt('2026-10-05', '09:30:00'), {
    branch: branches.B1,
    branchCode: 'B1',
  });
  // U Kyaw Zin (E001): a B1 row and a B3 row from 01/Sep; October 6,000 at B1 and 8,000 at B3.
  await buildAssignment(t.prisma, {
    employee: 'E001',
    plan,
    from: '2026-09-01',
    branch: branches.B1,
  });
  await buildAssignment(t.prisma, {
    employee: 'E001',
    plan,
    from: '2026-09-01',
    branch: branches.B3,
  });
  await finished(t, 'E001', 6_000, mmt('2026-10-02'), { branch: branches.B1, branchCode: 'B1' });
  await finished(t, 'E001', 8_000, mmt('2026-10-03'));
  // A plan change in September (E007): "Point standard" 01/Sep – 14/Sep, then "Point v2" from 15/Sep.
  const { planId: v2 } = await buildCommissionPlan(t.prisma, { tiers: POINT_V2_TIERS });
  await buildAssignment(t.prisma, { employee: 'E007', plan, from: '2026-09-01', to: '2026-09-14' });
  await buildAssignment(t.prisma, {
    employee: 'E007',
    plan: v2,
    from: '2026-09-15',
    to: '2026-09-30',
  });
  await finished(t, 'E007', 8_000, mmt('2026-09-01'));
  await finished(t, 'E007', 11_000, mmt('2026-09-14'));
  await finished(t, 'E007', 8_000, mmt('2026-09-25'));
  // A refund of 4,000 on today's Haircut of 10,000 (E008): 6,000 + 15,000 today.
  await buildAssignment(t.prisma, { employee: 'E008', plan, from: '2026-09-01' });
  await finished(t, 'E008', 2_240_000, mmt('2026-10-02'));
  await finished(t, 'E008', 10_000, mmt('2026-10-05', '10:00:00'), { refund: 4_000 });
  await finished(t, 'E008', 15_000, mmt('2026-10-05', '11:00:00'));
  // The two sides of the threshold (E009: 2,249,999 · E003: 2,250,000).
  await buildAssignment(t.prisma, { employee: 'E009', plan, from: '2026-09-01' });
  await finished(t, 'E009', 2_249_999, mmt('2026-10-02'));
  await buildAssignment(t.prisma, { employee: 'E003', plan, from: '2026-09-01' });
  await finished(t, 'E003', 2_250_000, mmt('2026-10-02'));
});
afterAll(async () => {
  await t.close();
});

/** The figures of one employee through the service (U Ko Naing and two others cannot sign in: INACTIVE). */
const figuresOf = (person: keyof typeof employees, month = '2026-10') =>
  t.app.get(Earnings).mine(t.prisma, employees[person], { month, day: '2026-10-05' });

const earnings = async (caller: Caller, query = '') => {
  const res = await t.http.get(`/api/v1/me/earnings${query}`).set('Cookie', caller.cookie);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body as Record<string, unknown>;
};

describe('add-commission-estimate · commission-payroll · Own sales and the month sums', () => {
  it('Scenario: Ko Aung in October — 25,000 today, 2,265,000 the month, estimate 340,500, top tier', async () => {
    expect(await earnings(aung)).toStrictEqual({
      month: '2026-10',
      today_sales_amount: 25_000,
      month_sales_amount: 2_265_000,
      commissionable_amount: 2_265_000,
      commission_estimate_amount: 340_500,
      current_tier: { from_amount: 2_250_000, to_amount: null, rate_percent: 20 },
      next_tier: null,
      no_plan: false,
      final: null,
      note: 'final_at_month_end',
    });
  });

  it('Scenario: A refund reduces the day — 21,000 today, 2,261,000 the month', async () => {
    expect(await figuresOf('E008')).toMatchObject({
      today_sales_amount: 21_000,
      month_sales_amount: 2_261_000,
    });
  });

  it('Scenario: A past month keeps today’s figure — September: 32,000, today 25,000, no tiers', async () => {
    expect(await earnings(aung, '?month=2026-09')).toMatchObject({
      month: '2026-09',
      month_sales_amount: 32_000,
      today_sales_amount: 25_000,
      commissionable_amount: 32_000,
      commission_estimate_amount: 4_800,
      current_tier: null,
      next_tier: null,
    });
  });

  it('Scenario: A plan that starts inside the month — Ko Min 27,000 / 19,000 / 2,850, first tier', async () => {
    expect(await earnings(min)).toMatchObject({
      today_sales_amount: 8_000,
      month_sales_amount: 27_000,
      commissionable_amount: 19_000,
      commission_estimate_amount: 2_850,
      current_tier: { from_amount: 0, to_amount: 2_250_000, rate_percent: 15 },
      next_tier: { from_amount: 2_250_000, rate_percent: 20, remaining_amount: 2_231_000 },
    });
  });

  it('Scenario: A plan change inside a past month — 27,000 and 4,050', async () => {
    expect(
      await earnings({ cookie: (await t.signIn('E007')).cookie }, '?month=2026-09'),
    ).toMatchObject({
      commissionable_amount: 27_000,
      commission_estimate_amount: 4_050,
    });
  });

  it('Scenario: Two branch rows — 14,000 and 2,100, and no tier while two rows are active', async () => {
    expect(await earnings(kyawZin)).toMatchObject({
      commissionable_amount: 14_000,
      commission_estimate_amount: 2_100,
      current_tier: null,
      next_tier: null,
    });
  });

  it('Scenario: No assignment — sales without a plan, no_plan, no estimate, no tiers, no final', async () => {
    expect(await earnings(htet)).toMatchObject({
      today_sales_amount: 6_000,
      month_sales_amount: 6_000,
      commissionable_amount: 0,
      commission_estimate_amount: null,
      current_tier: null,
      next_tier: null,
      no_plan: true,
      final: null,
    });
  });

  it('Scenario: A future month is zeros with a plan; a month before any assignment is no_plan', async () => {
    expect(await earnings(aung, '?month=2026-11')).toMatchObject({
      month_sales_amount: 0,
      commissionable_amount: 0,
      commission_estimate_amount: 0,
      no_plan: false,
    });
    expect(await earnings(aung, '?month=2026-08')).toMatchObject({
      commission_estimate_amount: null,
      no_plan: true,
    });
  });

  it('Scenario: One kyat before the threshold and exactly on it', async () => {
    const before = await figuresOf('E009');
    expect(before.current_tier).toMatchObject({ from_amount: 0 });
    expect(before.next_tier).toMatchObject({ remaining_amount: 1 });
    const on = await figuresOf('E003');
    expect(on.current_tier).toStrictEqual({
      from_amount: 2_250_000,
      to_amount: null,
      rate_percent: 20,
    });
    expect(on.next_tier).toBeNull();
  });
});

describe('add-commission-estimate · commission-payroll · The final figure', () => {
  const runOf = async (
    status: 0 | 1 | 2 | 3 | 4 | 5,
    start: string,
    end: string,
    people: ('E004' | 'E005')[],
  ) => {
    const run = await buildFinalizedRun(t.prisma, { start, end, status });
    for (const person of people) {
      const assignment = (
        await t.prisma.employee_commission_plans.findFirstOrThrow({
          where: { employee_id: employees[person], archived_at: null },
          orderBy: { effective_from: 'asc' },
        })
      ).id;
      await t.prisma.payroll_entries.create({
        data: {
          id: randomUUID(),
          payroll_run_id: run,
          employee_id: employees[person],
          basic_salary_amount: 0n,
          gross_amount: 0n,
          net_amount: 0n,
        },
      });
      await t.prisma.commission_results.create({
        data: {
          id: randomUUID(),
          payroll_run_id: run,
          employee_id: employees[person],
          employee_commission_plan_id: assignment,
          commissionable_amount: 32_000n,
          commission_amount: 4_800n,
        },
      });
    }
    return run;
  };

  it('Scenario: PUBLISHED and PAID give 4,800 and the entry; FINALIZED, CALCULATED, DRAFT and CANCELLED give none', async () => {
    const ask = async (status: 0 | 1 | 2 | 3 | 4 | 5, start: string, end: string) => {
      await runOf(status, start, end, ['E004']);
      return (await earnings(aung, `?month=${start.slice(0, 7)}`)).final;
    };
    // Each status gets a month of its own (the rows of a run are not cleaned): the final figure is for that month.
    const published = await ask(4, '2025-01-01', '2025-01-31');
    expect(published).toMatchObject({ commission_amount: 4_800 });
    expect((published as { entry_id: string }).entry_id).toMatch(/^[0-9a-f-]{36}$/);
    expect(await ask(5, '2025-02-01', '2025-02-28')).toMatchObject({ commission_amount: 4_800 });
    expect(await ask(3, '2025-03-01', '2025-03-31')).toBeNull();
    expect(await ask(2, '2025-04-01', '2025-04-30')).toBeNull();
    expect(await ask(1, '2025-05-01', '2025-05-31')).toBeNull();
    expect(await ask(0, '2025-06-01', '2025-06-30')).toBeNull();
  });

  it('Scenario: a PUBLISHED run without an entry of the employee gives none; another period gives none', async () => {
    await runOf(4, '2025-07-01', '2025-07-31', ['E004']);
    expect((await earnings(min, '?month=2025-07')).final).toBeNull();
    await runOf(4, '2025-08-01', '2025-08-15', ['E004']);
    expect((await earnings(aung, '?month=2025-08')).final).toBeNull();
  });

  it('Scenario: Earnings.forDashboard — estimate, no plan, published run, FINALIZED run, flag OFF, four members', async () => {
    const dashboard = t.app.get(Earnings);
    const at = (person: keyof typeof employees, date: string) =>
      dashboard.forDashboard(t.prisma, employees[person], date);
    expect(await at('E004', '2026-10-05')).toStrictEqual({
      today_sales_amount: 25_000,
      month_sales_amount: 2_265_000,
      commission_estimate_amount: 340_500,
      note: 'final_at_month_end',
    });
    expect(await at('E006', '2026-10-05')).toStrictEqual({
      today_sales_amount: 6_000,
      month_sales_amount: 6_000,
      commission_estimate_amount: null,
      note: 'no_plan',
    });
    // September: FINALIZED is not final yet; PUBLISHED is.
    const run = await runOf(3, '2026-09-01', '2026-09-30', ['E004']);
    expect(await at('E004', '2026-09-21')).toStrictEqual({
      today_sales_amount: 10_000,
      month_sales_amount: 32_000,
      commission_estimate_amount: 4_800,
      note: 'final_at_month_end',
    });
    await t.prisma.payroll_runs.update({
      where: { id: run },
      data: {
        status: 4,
        published_at: new Date('2026-10-03T10:00:00+06:30'),
        published_by_user_id: FIXTURE_IDS.users.E001,
      },
    });
    expect(await at('E004', '2026-09-21')).toStrictEqual({
      today_sales_amount: 10_000,
      month_sales_amount: 32_000,
      commission_estimate_amount: 4_800,
      note: 'final',
    });
    // Reopened (back to DRAFT): none again.
    await t.prisma.payroll_runs.update({
      where: { id: run },
      data: {
        status: 1,
        calculated_at: null,
        calculated_by_user_id: null,
        finalized_at: null,
        finalized_by_user_id: null,
        published_at: null,
        published_by_user_id: null,
        reopen_count: 1,
        last_reopened_at: new Date('2026-10-04T10:00:00+06:30'),
        last_reopened_by_user_id: FIXTURE_IDS.users.E001,
        last_reopen_reason: 'Wrong figure',
      },
    });
    expect((await at('E004', '2026-09-21'))?.note).toBe('final_at_month_end');
    // The flag OFF gives null.
    await t.prisma.employees.update({
      where: { id: employees.E004 },
      data: { show_own_earnings: false },
    });
    expect(await at('E004', '2026-10-05')).toBeNull();
    await t.prisma.employees.update({
      where: { id: employees.E004 },
      data: { show_own_earnings: true },
    });
  });

  it('Scenario: an INACTIVE plan and a withdrawn row — the withdrawn row does not count', async () => {
    const { planId } = await buildCommissionPlan(t.prisma, {
      name: 'Inactive plan',
      status: CommissionPlanStatus.INACTIVE,
    });
    await buildAssignment(t.prisma, {
      employee: 'E002',
      plan: planId,
      from: '2026-09-01',
      archive: { reason: 'Wrong' },
    });
    expect(await figuresOf('E002')).toMatchObject({ no_plan: true });
  });
});
