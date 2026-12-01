import { AuditSource, CommissionPlanStatus } from '@point/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/common/database/prisma.service.js';
import { CodeTables } from '../src/modules/platform/index.js';
import { buildCommissionPlan, FLAT_TIERS } from './builders/commission.js';
import { type FreshDatabase, freshDatabase } from './helpers/databases.js';
import { type TestApp, startTestApp } from './helpers/test-app.js';

// add-commission-plans task 1.10 — spec "The Point plan is in the base seed" (D10 · D-COM-01 · owner reading
// 4 = A): the base-seed step `commission plans` (order 50) on a fresh database, a restart, after a rename,
// and on a company that holds only "Flat 12.5" or only an archived plan. No fixture module runs here.
let db: FreshDatabase;
let t: TestApp;
let prisma: PrismaService;

beforeEach(async () => {
  db = await freshDatabase();
  t = await startTestApp({ databaseUrl: db.url });
  prisma = t.app.get(PrismaService);
});
afterEach(async () => {
  await t.close();
  await db.drop();
});

/** One run of the base seed — what every API start does (`sync.code_tables`). */
const start = () => t.app.get(CodeTables).runAll();
const plans = () =>
  prisma.commission_plans.findMany({
    orderBy: { created_at: 'asc' },
    include: { commission_plan_tiers: { orderBy: { tier_order: 'asc' } } },
  });
const createRows = () =>
  prisma.audit_events.findMany({ where: { action: 'commission.plan_create' } });
const POINT = 'Point ပုံမှန်';

/** A company that holds no plan: the base seed runs (it creates the company), then its plan is removed. */
async function companyWithoutPlans(): Promise<void> {
  await start();
  // hard-delete: CG-TEST-09 — test rows only; audit_events is append-only and is not touched
  await prisma.commission_plan_tiers.deleteMany({});
  // hard-delete: CG-TEST-09 — test rows only; audit_events is append-only and is not touched
  await prisma.commission_plans.deleteMany({});
}

describe('add-commission-plans · commission · The Point plan is in the base seed', () => {
  it('Scenario: A fresh database holds exactly "Point ပုံမှန်" with its two tiers and one audit row', async () => {
    await start();
    const [plan, ...rest] = await plans();
    expect(rest).toStrictEqual([]);
    expect(plan).toMatchObject({
      name_mm: POINT,
      name_en: null,
      description_mm: null,
      status: CommissionPlanStatus.ACTIVE,
      archived_at: null,
    });
    expect(
      plan?.commission_plan_tiers.map((tier) => [
        tier.tier_order,
        tier.from_amount,
        tier.to_amount,
        Number(tier.rate_percent),
      ]),
    ).toStrictEqual([
      [1, 0n, 2_250_000n, 15],
      [2, 2_250_000n, null, 20],
    ]);
    expect(await prisma.employee_commission_plans.count()).toBe(0);
    const audit = await createRows();
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      source: AuditSource.SYSTEM_JOB,
      entity_type: 'commission_plans',
      entity_id: plan?.id,
      branch_id: null,
      actor_user_id: null,
    });
  });

  it('Scenario: Run twice — nothing is added or changed', async () => {
    await start();
    const first = await plans();
    await start();
    expect(await plans()).toStrictEqual(first);
    expect(await createRows()).toHaveLength(1);
  });

  it('Scenario: After the Admin renamed the plan — no second plan, the new name stays', async () => {
    await start();
    await prisma.commission_plans.updateMany({ data: { name_mm: 'Our plan' } });
    await start();
    expect((await plans()).map((plan) => plan.name_mm)).toStrictEqual(['Our plan']);
  });

  it('Scenario: A company that holds only "Flat 12.5" — the seed adds no plan', async () => {
    await companyWithoutPlans();
    await buildCommissionPlan(prisma, { name: 'Flat 12.5', tiers: FLAT_TIERS });
    await start();
    expect((await plans()).map((plan) => plan.name_mm)).toStrictEqual(['Flat 12.5']);
  });

  it('Scenario: A company that holds only an archived plan — the seed adds no plan', async () => {
    await companyWithoutPlans();
    await buildCommissionPlan(prisma, {
      name: POINT,
      archivedAt: new Date('2026-10-01T09:00:00+06:30'),
    });
    await start();
    const rows = await plans();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.archived_at).not.toBeNull();
  });
});
