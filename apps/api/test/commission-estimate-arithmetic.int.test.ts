import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { buildAssignment, buildCommissionPlan } from './builders/commission.js';
import { estimateAt, finished, mmt } from './helpers/estimate-sales.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-commission-estimate task 1.7 — "The estimate is the marginal tier commission on the period-to-date base" and
// "The period-to-date base counts the assignment's own days and only sales finished before the sale" (P5-RULE-02 ·
// D-COM-01 · owner C12 · owner C5), on real tables through the `CommissionableSales` port that `sales` registers.
// The sums are those of the spec scenarios; each scenario has a month of its own (2027), so the finished rows of
// one never reach another.
const { branches } = FIXTURE_IDS;
const POINT = 'Point ပုံမှန်';
let t: SeededApp;

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T10:00:00+06:30') });
});
afterAll(async () => {
  await t.close();
});
afterEach(async () => {
  // hard-delete: CG-TEST-09 — test rows only; audit_events is append-only and is not touched
  await t.prisma.employee_commission_plans.deleteMany({});
});

const point = async () =>
  (await t.prisma.commission_plans.findFirstOrThrow({ where: { name_mm: POINT } })).id;
const rowFor = async (employee: 'E004' | 'E005' | 'E001', from = '2026-09-01', more = {}) =>
  buildAssignment(t.prisma, { employee, plan: await point(), from, ...more });

describe('add-commission-estimate · commission-payroll · The estimate is the marginal tier commission', () => {
  it("Scenario: The owner's example (C12) — 2,240,000 before, 30,000 now → 5,500", async () => {
    await rowFor('E004');
    await finished(t, 'E004', 2_240_000, mmt('2027-01-04', '09:00:00'));
    const estimate = await estimateAt(t, 'E004', 30_000, mmt('2027-01-05', '10:42:00'));
    expect(estimate).toStrictEqual({
      estimate_amount: 5_500,
      base_amount: 30_000,
      month_to_date_base_amount: 2_240_000,
      note: 'final_at_month_end',
    });
  });

  it('Scenario: A sale that stays inside the first tier → 2,250', async () => {
    await rowFor('E004');
    expect(await estimateAt(t, 'E004', 15_000, mmt('2027-02-05', '10:00:00'))).toMatchObject({
      estimate_amount: 2_250,
      month_to_date_base_amount: 0,
    });
  });

  it('Scenario: The sale that ends exactly on the threshold → 1,500', async () => {
    await rowFor('E004');
    await finished(t, 'E004', 2_240_000, mmt('2027-03-04'));
    expect(await estimateAt(t, 'E004', 10_000, mmt('2027-03-05'))).toMatchObject({
      estimate_amount: 1_500,
      month_to_date_base_amount: 2_240_000,
    });
  });

  it('Scenario: The first sale above the threshold → 2,000', async () => {
    await rowFor('E004');
    await finished(t, 'E004', 2_250_000, mmt('2027-04-04'));
    expect(await estimateAt(t, 'E004', 10_000, mmt('2027-04-05'))).toMatchObject({
      estimate_amount: 2_000,
      month_to_date_base_amount: 2_250_000,
    });
  });

  it('Scenario: One kyat step inside the threshold → 3', async () => {
    await rowFor('E004');
    await finished(t, 'E004', 2_249_990, mmt('2027-05-04'));
    expect(await estimateAt(t, 'E004', 20, mmt('2027-05-05'))).toMatchObject({
      estimate_amount: 3,
    });
  });

  it('Scenario: Half-up is applied to the totals, and a zero base gives 0', async () => {
    await rowFor('E004');
    await finished(t, 'E004', 10_000, mmt('2027-06-04'));
    expect(await estimateAt(t, 'E004', 10, mmt('2027-06-05'))).toMatchObject({
      estimate_amount: 2,
    });
    expect(await estimateAt(t, 'E004', 0, mmt('2027-06-05'))).toMatchObject({
      estimate_amount: 0,
      base_amount: 0,
      month_to_date_base_amount: 10_000,
    });
  });
});

describe("add-commission-estimate · commission-payroll · The period-to-date base counts the assignment's own days", () => {
  it("Scenario: The plan starts in the middle of the month — Ko Min's 1,200 (thresholds are not prorated)", async () => {
    await rowFor('E005', '2027-07-03');
    await finished(t, 'E005', 8_000, mmt('2027-07-01'));
    await finished(t, 'E005', 11_000, mmt('2027-07-03'));
    expect(await estimateAt(t, 'E005', 8_000, mmt('2027-07-05', '10:42:00'))).toStrictEqual({
      estimate_amount: 1_200,
      base_amount: 8_000,
      month_to_date_base_amount: 11_000,
      note: 'final_at_month_end',
    });
  });

  it('Scenario: A later sale does not move an earlier estimate', async () => {
    await rowFor('E004');
    await finished(t, 'E004', 2_240_000, mmt('2027-08-04'));
    const first = mmt('2027-08-05', '10:42:00');
    const second = mmt('2027-08-05', '11:30:00');
    await finished(t, 'E004', 30_000, first);
    await finished(t, 'E004', 10_000, second);
    expect(await estimateAt(t, 'E004', 30_000, first)).toMatchObject({
      month_to_date_base_amount: 2_240_000,
      estimate_amount: 5_500,
    });
    expect(await estimateAt(t, 'E004', 10_000, second)).toMatchObject({
      month_to_date_base_amount: 2_270_000,
      estimate_amount: 2_000,
    });
  });

  it('Scenario: An OPEN sale counts everything finished so far (no before)', async () => {
    await rowFor('E004');
    await finished(t, 'E004', 2_240_000, mmt('2027-09-04'));
    expect(await estimateAt(t, 'E004', 10_000, null, { businessDate: '2027-09-05' })).toMatchObject(
      { month_to_date_base_amount: 2_240_000, estimate_amount: 1_500 },
    );
  });

  it('Scenario: A late-entry sale of last month — the window is that month (32,000 → 1,500)', async () => {
    await rowFor('E004');
    await finished(t, 'E004', 10_000, mmt('2026-09-07'));
    await finished(t, 'E004', 10_000, mmt('2026-09-21'));
    await finished(t, 'E004', 15_000, mmt('2026-09-28'), { refund: 3_000 });
    expect(await estimateAt(t, 'E004', 10_000, null, { businessDate: '2026-09-28' })).toMatchObject(
      { month_to_date_base_amount: 32_000, estimate_amount: 1_500 },
    );
  });

  it('Scenario: A branch row counts that branch only — U Kyaw Zin at B3 → 1,200', async () => {
    await rowFor('E001', '2026-09-01', { branch: branches.B3 });
    await finished(t, 'E001', 6_000, mmt('2027-11-02'), { branch: branches.B1, branchCode: 'B1' });
    await finished(t, 'E001', 8_000, mmt('2027-11-03'));
    expect(await estimateAt(t, 'E001', 8_000, mmt('2027-11-05'))).toMatchObject({
      month_to_date_base_amount: 8_000,
      estimate_amount: 1_200,
    });
  });
});
