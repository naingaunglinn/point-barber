import { randomUUID } from 'node:crypto';

import { CommissionPlanStatus } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { CommissionPreview } from '../src/modules/commission/preview/commission-preview.js';
import {
  FLAT_TIERS,
  buildAssignment,
  buildCommissionPlan,
  buildSaleLine,
} from './builders/commission.js';
import { createPerson } from './helpers/people.js';
import { expectQueryCount } from './helpers/query-count.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-commission-plans tasks 4.3 and 4.5 — spec "Preview windows", "Preview commission", "Preview is a read-only
// snapshot with bounded work" and "Preview shows no reversal" (P5.CMS.01 · P5-RULE-02 · P5-RULE-20 · ADR-015 ·
// CG-PERF-02), through GET /v1/commission/preview on real tables. A finished sale cannot lose its lines, so the
// September sales are built once; each scenario that adds a sale gives it an employee of its own, and every call
// filters by `employee_id`. Monday 05/Oct/2026, 10:00 AM MMT; the base seed holds "Point ပုံမှန်".
const { branches, employees } = FIXTURE_IDS;
const POINT = 'Point ပုံမှန်';
let t: SeededApp;
let admin: { readonly cookie: string };

const at = (day: string, time = '12:00:00') => new Date(`${day}T${time}+06:30`);
type Person = Parameters<typeof buildAssignment>[1]['employee'];
const sale = (
  employee: Person,
  amount: number,
  day: string,
  more: Partial<Parameters<typeof buildSaleLine>[1]> = {},
) =>
  buildSaleLine(t.prisma, { branch: branches.B3, employee, amount, finishedAt: at(day), ...more });

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T10:00:00+06:30') });
  admin = await t.signIn('E001');
  // Ko Min (E005) and Ko Aung (E004), September at B3 — spec-fixtures §2; the 28/Sep Shave 3,000 is refunded.
  for (const [day, amount] of [
    ['2026-09-01', 8_000],
    ['2026-09-14', 8_000],
    ['2026-09-14', 3_000],
    ['2026-09-25', 8_000],
  ] as const)
    await sale('E005', amount, day);
  for (const [day, amount] of [
    ['2026-09-07', 10_000],
    ['2026-09-21', 10_000],
    ['2026-09-28', 10_000],
    ['2026-09-28', 2_000],
  ] as const)
    await sale('E004', amount, day);
  await sale('E004', 3_000, '2026-09-28', { refund: 3_000 });
  // Test-built rows, one employee each.
  await sale('E007', 10_000, '2026-09-07');
  await buildSaleLine(t.prisma, {
    branch: branches.B3,
    employee: 'E007',
    amount: 10_000,
    finishedAt: at('2026-09-20', '23:59:00'),
  });
  await sale('E008', 10_000, '2026-09-07');
  await buildSaleLine(t.prisma, {
    branch: branches.B3,
    employee: 'E008',
    amount: 10_000,
    finishedAt: at('2026-09-21', '00:01:00'),
  });
  await sale('E006', 6_000, '2026-09-10', { branch: branches.B1, branchCode: 'B1' });
  await sale('E006', 8_000, '2026-09-12');
  await sale('E002', 10_004, '2026-09-10');
  await sale('E003', 10_010, '2026-09-10');
  await sale('E009', 10_000, '2026-09-21', { refund: 4_000 });
});
afterAll(async () => {
  await t.close();
});
afterEach(async () => {
  // hard-delete: CG-TEST-09 — test rows only; audit_events is append-only and is not touched
  await t.prisma.employee_commission_plans.deleteMany({});
  // hard-delete: CG-TEST-09 — test rows only; audit_events is append-only and is not touched
  await t.prisma.commission_plan_tiers.deleteMany({
    where: { commission_plans: { name_mm: { not: POINT } } },
  });
  // hard-delete: CG-TEST-09 — test rows only; audit_events is append-only and is not touched
  await t.prisma.commission_plans.deleteMany({ where: { name_mm: { not: POINT } } });
});

const pointId = async () =>
  (await t.prisma.commission_plans.findFirstOrThrow({ where: { name_mm: POINT } })).id;
const read = (query: string, caller = admin) =>
  t.http.get(`/api/v1/commission/preview${query}`).set('Cookie', caller.cookie);
const ofEmployee = (person: Person, month = '2026-09', extra = '') =>
  read(`?month=${month}&employee_id=${employees[person]}${extra}`);

type Item = {
  window_from: string;
  window_to: string;
  commissionable_amount: number;
  commission_amount: number;
  effective_rate_percent: number;
  reversal_amount: number;
  tier_breakdown: unknown[];
  assignment_id: string;
};
const figures = (item: Item | undefined) => [
  item?.window_from,
  item?.window_to,
  item?.commissionable_amount,
  item?.commission_amount,
];

describe('add-commission-plans · commission · Preview windows', () => {
  it('Scenario: A plan that starts in the month — Ko Min from 14/Sep: 19,000 and 2,850', async () => {
    await buildAssignment(t.prisma, {
      employee: 'E005',
      plan: await pointId(),
      from: '2026-09-14',
    });
    const res = await ofEmployee('E005');
    expect(res.status).toBe(200);
    expect((res.body as { items: Item[] }).items.map(figures)).toStrictEqual([
      ['2026-09-14', '2026-09-30', 19_000, 2_850],
    ]);
    expect(res.body.items[0].effective_rate_percent).toBe(15);
  });

  it('Scenario: A plan that ends in the month — Ko Aung to 20/Sep: 10,000 and 1,500', async () => {
    await buildAssignment(t.prisma, {
      employee: 'E004',
      plan: await pointId(),
      from: '2026-09-01',
      to: '2026-09-20',
    });
    const res = await ofEmployee('E004');
    expect((res.body as { items: Item[] }).items.map(figures)).toStrictEqual([
      ['2026-09-01', '2026-09-20', 10_000, 1_500],
    ]);
  });

  it('Scenario: Whole month — 32,000 and 4,800, then a B3 branch row gives the same', async () => {
    const plan = await pointId();
    await buildAssignment(t.prisma, { employee: 'E004', plan, from: '2026-09-01' });
    const all = await ofEmployee('E004');
    expect((all.body as { items: Item[] }).items.map(figures)).toStrictEqual([
      ['2026-09-01', '2026-09-30', 32_000, 4_800],
    ]);
    // hard-delete: CG-TEST-09 — test rows only
    await t.prisma.employee_commission_plans.deleteMany({});
    await buildAssignment(t.prisma, {
      employee: 'E004',
      plan,
      from: '2026-09-01',
      branch: branches.B3,
    });
    const branch = await ofEmployee('E004');
    expect((branch.body as { items: Item[] }).items.map(figures)).toStrictEqual([
      ['2026-09-01', '2026-09-30', 32_000, 4_800],
    ]);
  });

  it('Scenario: The last day of the window — 20/Sep 11:59 PM counts: 20,000 and 3,000', async () => {
    await buildAssignment(t.prisma, {
      employee: 'E007',
      plan: await pointId(),
      from: '2026-09-01',
      to: '2026-09-20',
    });
    const res = await ofEmployee('E007');
    expect((res.body as { items: Item[] }).items.map(figures)).toStrictEqual([
      ['2026-09-01', '2026-09-20', 20_000, 3_000],
    ]);
  });

  it('Scenario: One minute after the window — 21/Sep 12:01 AM does not count: 10,000 and 1,500', async () => {
    await buildAssignment(t.prisma, {
      employee: 'E008',
      plan: await pointId(),
      from: '2026-09-01',
      to: '2026-09-20',
    });
    const res = await ofEmployee('E008');
    expect((res.body as { items: Item[] }).items.map(figures)).toStrictEqual([
      ['2026-09-01', '2026-09-20', 10_000, 1_500],
    ]);
  });

  it('Scenario: Two plans in one month — 10,000 → 1,500 and 22,000 → 3,300', async () => {
    await buildAssignment(t.prisma, {
      employee: 'E004',
      plan: await pointId(),
      from: '2026-09-01',
      to: '2026-09-20',
    });
    const { planId } = await buildCommissionPlan(t.prisma);
    await buildAssignment(t.prisma, { employee: 'E004', plan: planId, from: '2026-09-21' });
    const res = await ofEmployee('E004');
    expect((res.body as { items: Item[] }).items.map(figures)).toStrictEqual([
      ['2026-09-01', '2026-09-20', 10_000, 1_500],
      ['2026-09-21', '2026-09-30', 22_000, 3_300],
    ]);
  });

  it('Scenario: Branch scope — Ko Htet on an all-branch row: 14,000 and 2,100', async () => {
    await buildAssignment(t.prisma, {
      employee: 'E006',
      plan: await pointId(),
      from: '2026-09-01',
    });
    const res = await ofEmployee('E006');
    expect((res.body as { items: Item[] }).items.map(figures)).toStrictEqual([
      ['2026-09-01', '2026-09-30', 14_000, 2_100],
    ]);
  });

  it('Scenario: No assignment — no item for Ko Min, and an unknown employee id gives an empty list', async () => {
    await buildAssignment(t.prisma, {
      employee: 'E004',
      plan: await pointId(),
      from: '2026-09-01',
    });
    expect((await ofEmployee('E005')).body.items).toStrictEqual([]);
    const unknown = await read('?month=2026-09&employee_id=0199a3f2-0000-7000-8000-00000000ffff');
    expect([unknown.status, unknown.body.items]).toStrictEqual([200, []]);
    const all = await read('?month=2026-09');
    expect(all.body.items).toHaveLength(1);
  });

  it('Scenario: An INACTIVE plan is still computed — Ko Min 27,000 → 4,050', async () => {
    const { planId } = await buildCommissionPlan(t.prisma, {
      status: CommissionPlanStatus.INACTIVE,
    });
    await buildAssignment(t.prisma, { employee: 'E005', plan: planId, from: '2026-09-01' });
    const res = await ofEmployee('E005');
    expect((res.body as { items: Item[] }).items.map(figures)).toStrictEqual([
      ['2026-09-01', '2026-09-30', 27_000, 4_050],
    ]);
  });
});

describe('add-commission-plans · commission · Preview commission', () => {
  it('Scenario: Half-up rounding — "Flat 12.5" on 10,004: 1,251 and 12.5050', async () => {
    const { planId } = await buildCommissionPlan(t.prisma, {
      name: 'Flat 12.5',
      tiers: FLAT_TIERS,
    });
    await buildAssignment(t.prisma, { employee: 'E002', plan: planId, from: '2026-09-01' });
    const item = (await ofEmployee('E002')).body.items[0] as Item;
    expect(figures(item).slice(2)).toStrictEqual([10_004, 1_251]);
    expect(item.effective_rate_percent).toBe(12.505);
  });

  it('Scenario: Half-up on the Point plan — 10,010 gives 1,502, with one breakdown row', async () => {
    await buildAssignment(t.prisma, {
      employee: 'E003',
      plan: await pointId(),
      from: '2026-09-01',
    });
    const item = (await ofEmployee('E003')).body.items[0] as Item;
    expect(figures(item).slice(2)).toStrictEqual([10_010, 1_502]);
    expect(item.tier_breakdown).toStrictEqual([
      {
        tier_order: 1,
        from_amount: 0,
        to_amount: 2_250_000,
        rate_percent: 15,
        base_amount: 10_010,
        commission_amount: 1_502,
      },
    ]);
  });

  it('Scenario: Zero base — a row with no sales in its window', async () => {
    await buildAssignment(t.prisma, {
      employee: 'E005',
      plan: await pointId(),
      from: '2026-09-26',
    });
    const item = (await ofEmployee('E005')).body.items[0] as Item;
    expect(item).toMatchObject({
      commissionable_amount: 0,
      commission_amount: 0,
      effective_rate_percent: 0,
      tier_breakdown: [],
    });
  });

  it('Scenario: A future month — an item with a zero base for each assignment overlapping December', async () => {
    await buildAssignment(t.prisma, {
      employee: 'E004',
      plan: await pointId(),
      from: '2026-09-01',
    });
    const res = await ofEmployee('E004', '2026-12');
    expect((res.body as { items: Item[] }).items.map(figures)).toStrictEqual([
      ['2026-12-01', '2026-12-31', 0, 0],
    ]);
  });

  it('Scenario: Preview shows no reversal — the refund lowers the base and reversal_amount is 0', async () => {
    await buildAssignment(t.prisma, {
      employee: 'E009',
      plan: await pointId(),
      from: '2026-09-01',
    });
    const item = (await ofEmployee('E009')).body.items[0] as Item;
    expect([
      item.commissionable_amount,
      item.commission_amount,
      item.reversal_amount,
    ]).toStrictEqual([6_000, 900, 0]);
  });
});

describe('add-commission-plans · commission · Preview is a read-only snapshot', () => {
  it('Scenario: Nothing is stored — two reads give the same figures and no row of any table is written', async () => {
    await buildAssignment(t.prisma, {
      employee: 'E004',
      plan: await pointId(),
      from: '2026-09-01',
    });
    const counts = async () => [
      await t.prisma.commission_plans.count(),
      await t.prisma.commission_plan_tiers.count(),
      await t.prisma.employee_commission_plans.count(),
      await t.prisma.sales.count(),
      await t.prisma.sale_items.count(),
      await t.prisma.audit_events.count(),
    ];
    const before = await counts();
    const first = await read('?month=2026-09');
    const second = await read('?month=2026-09');
    expect(await counts()).toStrictEqual(before);
    expect(first.body.items).toStrictEqual(second.body.items);
    expect(first.body).toMatchObject({ month: '2026-09' });
    expect(first.body.generated_at).toBe('2026-10-05T10:00:00+06:30');
  });

  it.each(['2026-13', '2026-9', ''])('Scenario: Bad month %j is 400 validation', async (month) => {
    const res = await read(month === '' ? '' : `?month=${month}`);
    expect([res.status, res.body.code]).toStrictEqual([400, 'validation']);
  });

  it('Scenario: branch_id returns the branch rows of that branch only, never an all-branch row', async () => {
    const plan = await pointId();
    await buildAssignment(t.prisma, { employee: 'E004', plan, from: '2026-09-01' });
    await buildAssignment(t.prisma, {
      employee: 'E005',
      plan,
      from: '2026-09-01',
      branch: branches.B3,
    });
    const res = await read(`?month=2026-09&branch_id=${branches.B3}`);
    expect((res.body as { items: Item[] }).items.map(figures)).toStrictEqual([
      ['2026-09-01', '2026-09-30', 27_000, 4_050],
    ]);
  });

  it('Scenario: Query count — the same number of statements for 4 and for 14 employees', async () => {
    const plan = await pointId();
    const company = await t.prisma.companies.findFirstOrThrow({ select: { id: true } });
    const preview = t.app.get(CommissionPreview);
    const run = () => preview.forMonth(t.prisma, { month: '2026-09' });
    for (const person of ['E002', 'E003', 'E004', 'E005'] as const)
      await buildAssignment(t.prisma, { employee: person, plan, from: '2026-09-01' });
    // 20 is a sanity ceiling for the first count; the second run must send exactly as many.
    const four = await expectQueryCount(run, 20);
    for (let index = 0; index < 10; index += 1) {
      const person = await createPerson(t.prisma, company.id);
      await t.prisma.employee_commission_plans.create({
        data: {
          id: randomUUID(),
          employee_id: person.employeeId,
          commission_plan_id: plan,
          effective_from: new Date('2026-09-01T00:00:00Z'),
          assigned_by_user_id: FIXTURE_IDS.users.E001,
        },
      });
    }
    expect((await run()).items).toHaveLength(14);
    const fourteen = await expectQueryCount(run, four.count);
    expect(fourteen.count).toBe(four.count);
  });
});
