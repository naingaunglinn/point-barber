import { CommissionPlanStatus, SaleStatus, businessDateOf } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import {
  POINT_TIERS,
  buildAssignment,
  buildCommissionPlan,
  buildSaleLine,
} from './builders/commission.js';
import { estimateAt, finished, mmt } from './helpers/estimate-sales.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-commission-estimate task 1.8 — "The plan is the assignment active on the sale's date that covers the branch",
// "Month boundaries follow the Myanmar date…", "Late entries and sales finished at the same instant are read as
// typed…" and "The estimates of a month add up…" (P5-RULE-02 · D-COM-01 · P5-RULE-03 · D-PLT-15 · P4-RULE-10 step 1).
// Each scenario has an employee and a month of its own: finished rows are immutable and never cleaned.
const { branches, employees } = FIXTURE_IDS;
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
type Person = Parameters<typeof buildAssignment>[1]['employee'];
const rowFor = async (employee: Person, from = '2026-09-01', more = {}) =>
  buildAssignment(t.prisma, { employee, plan: await point(), from, ...more });

describe('add-commission-estimate · commission-payroll · No plan, no estimate', () => {
  it('Scenario: No assignment → null', async () => {
    expect(
      await estimateAt(t, 'E006', 6_000, mmt('2027-01-05'), { branch: branches.B1 }),
    ).toBeNull();
  });

  it("Scenario: The assignment starts after the sale's date → null", async () => {
    await rowFor('E005', '2027-02-03');
    expect(await estimateAt(t, 'E005', 8_000, null, { businessDate: '2027-02-02' })).toBeNull();
    expect(await estimateAt(t, 'E005', 8_000, null, { businessDate: '2027-02-03' })).not.toBeNull();
  });

  it('Scenario: A branch row does not cover another branch → null', async () => {
    await rowFor('E001', '2026-09-01', { branch: branches.B3 });
    expect(
      await estimateAt(t, 'E001', 6_000, mmt('2027-03-05'), { branch: branches.B1 }),
    ).toBeNull();
    expect(await estimateAt(t, 'E001', 6_000, mmt('2027-03-05'))).not.toBeNull();
  });

  it('Scenario: A withdrawn assignment → null', async () => {
    await rowFor('E006', '2026-09-01', { archive: { reason: 'Wrong plan' } });
    expect(
      await estimateAt(t, 'E006', 6_000, mmt('2027-04-05'), { branch: branches.B1 }),
    ).toBeNull();
  });

  it('Scenario: An INACTIVE plan keeps working → 1,200 as before', async () => {
    const { planId } = await buildCommissionPlan(t.prisma, {
      status: CommissionPlanStatus.INACTIVE,
      tiers: POINT_TIERS,
    });
    await buildAssignment(t.prisma, { employee: 'E005', plan: planId, from: '2027-05-03' });
    await finished(t, 'E005', 11_000, mmt('2027-05-03'));
    expect(await estimateAt(t, 'E005', 8_000, mmt('2027-05-05', '10:42:00'))).toMatchObject({
      month_to_date_base_amount: 11_000,
      estimate_amount: 1_200,
    });
  });
});

describe('add-commission-estimate · commission-payroll · Month boundaries follow the Myanmar date', () => {
  it('Scenario: The last minute of the month is that month (23:59 → 2,240,000 before, 1,500)', async () => {
    await rowFor('E008');
    await finished(t, 'E008', 2_240_000, mmt('2027-06-10'));
    const at = new Date('2027-06-30T23:59:00+06:30');
    expect(businessDateOf(at)).toBe('2027-06-30');
    expect(await estimateAt(t, 'E008', 10_000, at)).toMatchObject({
      month_to_date_base_amount: 2_240_000,
      estimate_amount: 1_500,
    });
  });

  it('Scenario: The first minute of the next month starts a new window (00:00 → 0 before, 1,500)', async () => {
    await rowFor('E008');
    const at = new Date('2027-07-01T00:00:00+06:30'); // 17:30 UTC on 30/Jun — the trap
    expect(at.toISOString()).toBe('2027-06-30T17:30:00.000Z');
    expect(businessDateOf(at)).toBe('2027-07-01');
    expect(await estimateAt(t, 'E008', 10_000, at)).toMatchObject({
      month_to_date_base_amount: 0,
      estimate_amount: 1_500,
    });
  });
});

describe('add-commission-estimate · commission-payroll · Late entries and sales at the same instant are read as typed', () => {
  it('Scenario: A late entry typed earlier moves a later sale (1,500 → 2,000), its own estimate is 1,500', async () => {
    await rowFor('E009');
    await finished(t, 'E009', 2_240_000, mmt('2028-01-02', '09:00:00'));
    const later = mmt('2028-01-05', '10:00:00');
    await finished(t, 'E009', 10_000, later);
    expect(await estimateAt(t, 'E009', 10_000, later)).toMatchObject({ estimate_amount: 1_500 });
    const typed = mmt('2028-01-03', '15:00:00');
    await finished(t, 'E009', 10_000, typed);
    expect(await estimateAt(t, 'E009', 10_000, later)).toMatchObject({
      month_to_date_base_amount: 2_250_000,
      estimate_amount: 2_000,
    });
    expect(await estimateAt(t, 'E009', 10_000, typed)).toMatchObject({ estimate_amount: 1_500 });
  });

  it('Scenario: Two sales at the same instant leave each other out (1,750 each, not 3,750)', async () => {
    await rowFor('E008');
    await finished(t, 'E008', 2_245_000, mmt('2028-02-04'));
    const same = mmt('2028-02-05', '11:30:00');
    await finished(t, 'E008', 10_000, same);
    await finished(t, 'E008', 10_000, same);
    const one = await estimateAt(t, 'E008', 10_000, same);
    expect(one).toMatchObject({ month_to_date_base_amount: 2_245_000, estimate_amount: 1_750 });
    expect((one?.estimate_amount ?? 0) * 2).toBe(3_500);
  });
});

describe('add-commission-estimate · commission-payroll · The estimates of a month add up', () => {
  it('Scenario: 2,240,000, 30,000 and 10,000 give 336,000, 5,500 and 2,000 = T(2,280,000) = 343,500', async () => {
    await rowFor('E007');
    const sales: [number, Date][] = [
      [2_240_000, mmt('2028-03-04', '09:00:00')],
      [30_000, mmt('2028-03-05', '10:42:00')],
      [10_000, mmt('2028-03-05', '11:30:00')],
    ];
    for (const [amount, at] of sales) await finished(t, 'E007', amount, at);
    const estimates: number[] = [];
    for (const [amount, at] of sales) {
      estimates.push((await estimateAt(t, 'E007', amount, at))?.estimate_amount ?? -1);
    }
    expect(estimates).toStrictEqual([336_000, 5_500, 2_000]);
    expect(estimates.reduce((a, b) => a + b, 0)).toBe(343_500);
  });

  it('Scenario: a CANCELLED or an OPEN sale of the window is not in the base', async () => {
    await rowFor('E003');
    await finished(t, 'E003', 10_000, mmt('2028-04-04'));
    await buildSaleLine(t.prisma, {
      branch: branches.B3,
      employee: 'E003',
      amount: 50_000,
      status: SaleStatus.OPEN,
    });
    await buildSaleLine(t.prisma, {
      branch: branches.B3,
      employee: 'E003',
      amount: 50_000,
      status: SaleStatus.CANCELLED,
      finishedAt: mmt('2028-04-04'),
    });
    expect(employees.E003).toBeDefined();
    expect(await estimateAt(t, 'E003', 10_000, mmt('2028-04-05'))).toMatchObject({
      month_to_date_base_amount: 10_000,
      estimate_amount: 1_500,
    });
  });
});
