import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  POINT_TIERS,
  buildAssignment,
  buildCommissionPlan,
  buildSaleLine,
} from './builders/commission.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-reports-operations task 6.1 / 6.2 — owner OP-M3 = A, "split by the branch of the sale" (point-sdd #40 comment
// 7547233701; P5-RULE-02, P5-RULE-20): a provisional month under `branch_id` reads the preview without the branch,
// splits each item into its sale lines (line base × the item's rate, largest remainder, so the lines add up to the
// item) and sums the lines of the listed branches. Ko Min, plan "Point ပုံမှန်" 15 % from 01/Oct, has three lines
// on 02/Oct: 1,001 at B3, 1,002 at B1 and 1,003 at B3 → base 3,006, commission 451 (3,006 × 15 % = 450.9, half up).
// Exact shares 150.15 / 150.30 / 150.45: floors 150 + 150 + 150 = 450, the one kyat left goes to the largest remainder
// (.45, the third line) → 150 / 150 / 151. Rounding each line alone would give 450 and not the item's 451.
const { B1, B3 } = FIXTURE_IDS.branches;
const { E005: MIN } = FIXTURE_IDS.employees;
let t: SeededApp;

beforeAll(async () => {
  t = await seededApp(new Date('2026-10-05T18:00:00+06:30'));
  const { planId } = await buildCommissionPlan(t.prisma, { tiers: POINT_TIERS });
  await buildAssignment(t.prisma, { employee: 'E005', plan: planId, from: '2026-10-01' });
  const line = (branch: string, branchCode: string, amount: number, hour: string) =>
    buildSaleLine(t.prisma, {
      branch,
      branchCode,
      employee: 'E005',
      amount,
      finishedAt: new Date(`2026-10-02T${hour}:00+06:30`),
    });
  await line(B3, 'B3', 1_001, '10:00');
  await line(B1, 'B1', 1_002, '11:00');
  await line(B3, 'B3', 1_003, '12:00');
}, 90_000);
afterAll(() => t.close());

const rowOf = async (query: string) => {
  const { cookie } = await t.signIn('E001');
  const res = await t.http
    .get(`/api/v1/reports/commission-payroll?from=2026-10-01&to=2026-10-05${query}`)
    .set('Cookie', cookie);
  expect(res.status).toBe(200);
  const rows: Record<string, unknown>[] = res.body.detail.rows;
  expect(rows).toHaveLength(1);
  return rows[0];
};

describe('add-reports-operations · reports-dashboards · Report ⑦ splits a provisional month by the branch of the sale', () => {
  it('without a branch: the item — 3,006 and 451', async () => {
    expect(await rowOf('')).toMatchObject({
      provisional: true,
      commissionable: 3_006,
      commission: 451,
      tier_reached: 1,
    });
  });

  it('B3 gets 1,001 + 1,003 = 2,004 and 150 + 151 = 301; B1 gets 1,002 and 150', async () => {
    expect(await rowOf(`&branch_id=${B3}`)).toMatchObject({
      commissionable: 2_004,
      commission: 301,
    });
    expect(await rowOf(`&branch_id=${B1}`)).toMatchObject({
      commissionable: 1_002,
      commission: 150,
    });
  });

  it('both branches listed add up to the item exactly', async () => {
    expect(await rowOf(`&branch_id=${B1}&branch_id=${B3}`)).toMatchObject({
      commissionable: 3_006,
      commission: 451,
    });
  });

  it('a branch without a line of Ko Min shows zeros, and the employee filter keeps the row', async () => {
    const other = FIXTURE_IDS.branches.B2;
    expect(await rowOf(`&branch_id=${other}&employee_id=${MIN}`)).toMatchObject({
      commissionable: 0,
      commission: 0,
      reversal: 0,
    });
  });
});
