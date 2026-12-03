import { type Locale, type Mmk, sumMoney } from '@point/shared';
import { describe, expect, it } from 'vitest';

import type { Clock } from '../../../common/clock/clock.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import type { DisplayNames, EmployeeRef } from '../../people/index.js';
import type { CommissionableRequest } from '../ports/commission-ports.js';
import { CommissionRegistry } from '../ports/commission-registry.js';
import type {
  AssignmentWithPlan,
  EmployeeCommissionPlansRepository,
  PeriodFilter,
} from '../repositories/employee-commission-plans.repository.js';
import { CommissionPreview } from './commission-preview.js';

// add-commission-plans task 4.3 — spec "Preview windows", "Preview commission" and "Preview shows no reversal"
// (P5.CMS.01 · P5-RULE-02 · P5-RULE-20): the service on a stub repository and a stub sales port that sums a
// small in-memory list of lines by the window it is asked for, so a window that is not clipped shows in the
// figure. The figures are the spec's. The same scenarios run on real tables in commission-preview.int.test.ts.
const tx = {} as Tx;
const clock: Clock = { now: () => new Date('2026-10-05T10:00:00+06:30') };

const tier = (order: number, from: number, to: number | null, rate: string) => ({
  tier_order: order,
  from_amount: BigInt(from),
  to_amount: to === null ? null : BigInt(to),
  rate_percent: { toString: () => rate },
});
const POINT = {
  id: 'plan-point',
  name_mm: 'Point',
  name_en: null,
  tiers: [tier(1, 0, 2_250_000, '15'), tier(2, 2_250_000, null, '20')],
};
const POINT_V2 = {
  id: 'plan-v2',
  name_mm: 'Point v2',
  name_en: null,
  tiers: [tier(1, 0, 2_000_000, '15'), tier(2, 2_000_000, null, '22')],
};
const FLAT = {
  id: 'plan-flat',
  name_mm: 'Flat 12.5',
  name_en: null,
  tiers: [tier(1, 0, null, '12.5')],
};

const AUNG = 'e-aung';
const MIN = 'e-min';
const HTET = 'e-htet';
const day = (value: string) => new Date(`${value}T00:00:00Z`);
let sequence = 0;
const row = (
  employee: string,
  from: string,
  to: string | null,
  plan: AssignmentWithPlan['plan'],
  id = `a-${String((sequence += 1)).padStart(3, '0')}`,
): AssignmentWithPlan => ({
  id,
  employee_id: employee,
  commission_plan_id: plan.id,
  branch_id: null,
  effective_from: day(from),
  effective_to: to === null ? null : day(to),
  assigned_by_user_id: 'u',
  note: null,
  created_at: day(from),
  updated_at: day(from),
  archived_at: null,
  plan,
});

// The September lines (spec-fixtures §2): Ko Aung's 28/Sep line is 15,000 less the 3,000 Shave refund.
const LINES: readonly { employee: string; day: string; amount: number }[] = [
  { employee: MIN, day: '2026-09-01', amount: 8_000 },
  { employee: MIN, day: '2026-09-14', amount: 11_000 },
  { employee: MIN, day: '2026-09-25', amount: 8_000 },
  { employee: AUNG, day: '2026-09-07', amount: 10_000 },
  { employee: AUNG, day: '2026-09-21', amount: 10_000 },
  { employee: AUNG, day: '2026-09-28', amount: 12_000 },
  { employee: HTET, day: '2026-09-10', amount: 6_000 },
  { employee: HTET, day: '2026-09-12', amount: 8_000 },
];

interface Setup {
  readonly rows: AssignmentWithPlan[];
  readonly lines?: readonly { employee: string; day: string; amount: number }[];
  readonly codes?: Record<string, string>;
}

function build({ rows, lines = LINES, codes = {} }: Setup) {
  const seen = { filters: [] as PeriodFilter[], calls: [] as (readonly CommissionableRequest[])[] };
  const repository = {
    inPeriod: (_tx: Tx, filter: PeriodFilter) => {
      seen.filters.push(filter);
      return Promise.resolve(rows);
    },
  } as unknown as EmployeeCommissionPlansRepository;
  const registry = new CommissionRegistry();
  registry.useSales({
    base: (_tx, requests) => {
      seen.calls.push(requests);
      return Promise.resolve(
        new Map(
          requests.map((request) => [
            request.key,
            sumMoney(
              lines
                .filter(
                  (line) =>
                    line.employee === request.employee_id &&
                    line.day >= request.from &&
                    line.day <= request.to,
                )
                .map((line) => BigInt(line.amount) as Mmk),
            ),
          ]),
        ),
      );
    },
  });
  const names = {
    callerLocale: () => Promise.resolve<Locale>('en'),
    refsOfEmployees: (ids: readonly string[]) =>
      Promise.resolve(
        new Map<string, EmployeeRef>(
          ids.map((id) => [id, { id, display_name: id, employee_code: codes[id] ?? id }]),
        ),
      ),
  } as unknown as DisplayNames;
  return { service: new CommissionPreview(repository, registry, names, clock), seen };
}

const figures = (item: { commissionable_amount: number; commission_amount: number }) => [
  item.commissionable_amount,
  item.commission_amount,
];

describe('add-commission-plans · CommissionPreview · Preview windows', () => {
  it('Scenario: A plan that starts in the month — Ko Min from 14/Sep: 19,000 and 2,850', async () => {
    const { service } = build({ rows: [row(MIN, '2026-09-14', null, POINT)] });
    const { items } = await service.forMonth(tx, { month: '2026-09' });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      window_from: '2026-09-14',
      window_to: '2026-09-30',
      commissionable_amount: 19_000,
      commission_amount: 2_850,
      effective_rate_percent: 15,
    });
  });

  it('Scenario: A plan that ends in the month — Ko Aung to 20/Sep: 10,000 and 1,500', async () => {
    const { service } = build({ rows: [row(AUNG, '2026-09-01', '2026-09-20', POINT)] });
    const { items } = await service.forMonth(tx, { month: '2026-09' });
    expect(items[0]).toMatchObject({ window_to: '2026-09-20' });
    expect(figures(items[0]!)).toStrictEqual([10_000, 1_500]);
  });

  it('Scenario: Whole month — 32,000 and 4,800', async () => {
    const { service } = build({ rows: [row(AUNG, '2026-09-01', null, POINT)] });
    const { items } = await service.forMonth(tx, { month: '2026-09' });
    expect(items[0]).toMatchObject({ window_from: '2026-09-01', window_to: '2026-09-30' });
    expect(figures(items[0]!)).toStrictEqual([32_000, 4_800]);
  });

  it('Scenario: Two plans in one month — each from 0 on its own tiers', async () => {
    const { service } = build({
      rows: [
        row(AUNG, '2026-09-01', '2026-09-20', POINT, 'a-1'),
        row(AUNG, '2026-09-21', null, POINT_V2, 'a-2'),
      ],
    });
    const { items } = await service.forMonth(tx, { month: '2026-09' });
    expect(items.map((item) => [item.window_from, ...figures(item)])).toStrictEqual([
      ['2026-09-01', 10_000, 1_500],
      ['2026-09-21', 22_000, 3_300],
    ]);
  });

  it('Scenario: Branch scope — an all-branch row adds the branches: Ko Htet 14,000 and 2,100', async () => {
    const { service } = build({ rows: [row(HTET, '2026-09-01', null, POINT)] });
    const { items } = await service.forMonth(tx, { month: '2026-09' });
    expect(figures(items[0]!)).toStrictEqual([14_000, 2_100]);
  });

  it('Scenario: No assignment — no item for Ko Min, and one grouped read for the rest', async () => {
    const { service, seen } = build({ rows: [row(AUNG, '2026-09-01', null, POINT)] });
    const { items } = await service.forMonth(tx, { month: '2026-09' });
    expect(items.map((item) => item.employee.id)).toStrictEqual([AUNG]);
    expect(seen.calls).toHaveLength(1);
  });

  it('Scenario: a future month gives an item with a zero base for each assignment overlapping it', async () => {
    const { service } = build({ rows: [row(AUNG, '2026-09-01', null, POINT)] });
    const { items } = await service.forMonth(tx, { month: '2026-12' });
    expect(items[0]).toMatchObject({
      window_from: '2026-12-01',
      window_to: '2026-12-31',
      commissionable_amount: 0,
      commission_amount: 0,
      effective_rate_percent: 0,
      tier_breakdown: [],
    });
  });

  it('asks the repository for the days of the month and passes both filters on', async () => {
    const { service, seen } = build({ rows: [] });
    await service.forMonth(tx, { month: '2026-02', employee_id: AUNG, branch_id: 'b-3' });
    expect(seen.filters).toStrictEqual([
      { from: day('2026-02-01'), to: day('2026-02-28'), employee_ids: [AUNG], branch_id: 'b-3' },
    ]);
    expect(seen.calls).toHaveLength(0);
  });
});

describe('add-commission-plans · CommissionPreview · Preview commission', () => {
  const lone = (amount: number, plan: AssignmentWithPlan['plan']) =>
    build({
      rows: [row(AUNG, '2026-09-01', null, plan)],
      lines: [{ employee: AUNG, day: '2026-09-10', amount }],
    }).service.forMonth(tx, { month: '2026-09' });

  it('Scenario: Across the threshold — 2,270,000 gives 337,500 + 4,000 = 341,500, rate 15.0441', async () => {
    const { items } = await lone(2_270_000, POINT);
    expect(items[0]).toMatchObject({
      commissionable_amount: 2_270_000,
      commission_amount: 341_500,
      effective_rate_percent: 15.0441,
    });
    expect(items[0]?.tier_breakdown).toStrictEqual([
      {
        tier_order: 1,
        from_amount: 0,
        to_amount: 2_250_000,
        rate_percent: 15,
        base_amount: 2_250_000,
        commission_amount: 337_500,
      },
      {
        tier_order: 2,
        from_amount: 2_250_000,
        to_amount: null,
        rate_percent: 20,
        base_amount: 20_000,
        commission_amount: 4_000,
      },
    ]);
  });

  it('Scenario: Half-up on the Point plan — 10,010 gives 1,502', async () => {
    expect(figures((await lone(10_010, POINT)).items[0]!)).toStrictEqual([10_010, 1_502]);
  });

  it('Scenario: Half-up rounding — "Flat 12.5" on 10,004 gives 1,251 and 12.5050', async () => {
    const { items } = await lone(10_004, FLAT);
    expect(figures(items[0]!)).toStrictEqual([10_004, 1_251]);
    expect(items[0]?.effective_rate_percent).toBe(12.505);
  });

  it('Scenario: Zero base — commission 0, rate 0, empty breakdown', async () => {
    const { items } = await build({ rows: [row(MIN, '2026-09-26', null, POINT)] }).service.forMonth(
      tx,
      { month: '2026-09' },
    );
    expect(items[0]).toMatchObject({
      commissionable_amount: 0,
      commission_amount: 0,
      effective_rate_percent: 0,
      tier_breakdown: [],
    });
  });

  it('Scenario: No reversal before payroll runs exist — reversal_amount is 0 on every item', async () => {
    const { items } = await lone(10_000, POINT);
    expect(items.map((item) => item.reversal_amount)).toStrictEqual([0]);
  });
});

describe('add-commission-plans · CommissionPreview · order and snapshot', () => {
  it('orders by employee code (an empty code last), then window_from, then assignment id', async () => {
    const { service } = build({
      rows: [
        row(AUNG, '2026-09-21', null, POINT, 'a-9'),
        row(HTET, '2026-09-01', null, POINT, 'a-8'),
        row(AUNG, '2026-09-21', null, POINT_V2, 'a-1'),
        row(MIN, '2026-09-01', null, POINT, 'a-7'),
        row(AUNG, '2026-09-01', '2026-09-20', POINT, 'a-5'),
      ],
      codes: { [AUNG]: 'E004', [MIN]: 'E005', [HTET]: '' },
    });
    const { items } = await service.forMonth(tx, { month: '2026-09' });
    expect(items.map((item) => item.assignment_id)).toStrictEqual([
      'a-5',
      'a-1',
      'a-9',
      'a-7',
      'a-8',
    ]);
  });

  it('answers the month and the Myanmar time of the snapshot', async () => {
    const { service } = build({ rows: [] });
    expect(await service.forMonth(tx, { month: '2026-09' })).toStrictEqual({
      month: '2026-09',
      generated_at: '2026-10-05T10:00:00+06:30',
      items: [],
    });
  });
});
