import { EmployeeStatus, type Mmk, PayrollLineKind, PayrollLineSource } from '@point/shared';
import { describe, expect, it } from 'vitest';

import type { ActiveAssignment } from '../../commission/index.js';
import type { SaleServiceLine } from '../inputs/payroll-input-ports.js';
import {
  type Category,
  type EngineInput,
  type EntryDraft,
  type SavedOverride,
  calculate,
} from './payroll-engine.js';

// add-payroll-runs tasks 3.3, 3.10, 3.11, 3.13 (and the row writes of 3.8): who gets an entry, BASIC, the EARN
// and COMMISSION lines, the REVERSAL and its carry, the kept MANUAL lines and overrides — all with the figures
// of the spec scenarios.

const category = (id: string, sort_order: number): Category => ({
  id,
  sort_order,
  name_mm: id,
  name_en: id,
});
const CATEGORIES = new Map([
  [1, category('basic', 1)],
  [2, category('commission', 2)],
  [3, category('reversal', 3)],
]);
const POINT = [
  { tier_order: 1, from_amount: 0n, to_amount: 2_250_000n, rate_percent: '15.00' },
  { tier_order: 2, from_amount: 2_250_000n, to_amount: null, rate_percent: '20.00' },
];
const SEPTEMBER = { start: '2026-09-01', end: '2026-09-30' } as const;
const mmk = (n: number): Mmk => BigInt(n) as Mmk;

const assignment = (employee_id: string): ActiveAssignment => ({
  assignment_id: `a-${employee_id}`,
  employee_id,
  branch_id: null,
  effective_from: '2026-09-01',
  effective_to: null,
  plan: { id: 'p', name_mm: 'Point', name_en: null },
  tiers: POINT,
});
let n = 0;
const sale = (employee_id: string, business_date: string, total: number): SaleServiceLine => ({
  sale_item_id: `i${String((n += 1)).padStart(3, '0')}`,
  employee_id,
  branch_id: 'b3',
  business_date,
  line_total_amount: BigInt(total),
  refunded_amount: 0n,
  description: 'Haircut',
});
const salary = (
  employee_id: string,
  amount: number,
  from = '2026-09-01',
  to: string | null = null,
) => ({
  employee_id,
  basic_salary_amount: mmk(amount),
  effective_from: from,
  effective_to: to,
});

const base = (over: Partial<EngineInput> = {}): EngineInput => ({
  period: SEPTEMBER,
  categories: CATEGORIES,
  salaries: [],
  assignments: [],
  lines: [],
  refunds: [],
  originals: [],
  reversed: new Set(),
  attendance_employees: new Set(),
  carry: new Map(),
  statuses: new Map(),
  saved: { manual: [], overrides: [] },
  ...over,
});
const entryOf = (input: EngineInput, employee: string): EntryDraft => {
  const entry = calculate(input).entries.find((row) => row.employee_id === employee);
  if (entry === undefined) throw new Error(`no entry for ${employee}`);
  return entry;
};
const lineOf = (entry: EntryDraft, category_id: string) =>
  entry.lines.find((line) => line.category_id === category_id);

describe('entry selection (task 3.3)', () => {
  const active = (...ids: string[]) =>
    new Map(ids.map((id) => [id, EmployeeStatus.ACTIVE] as const));

  it('gives an entry to salary, commission, sale and attendance employees, and to no one else', () => {
    const out = calculate(
      base({
        salaries: [salary('min', 300_000)],
        assignments: [assignment('htet')],
        lines: [sale('thura', '2026-09-03', 1_000)],
        attendance_employees: new Set(['aung']),
        statuses: active('min', 'htet', 'thura', 'aung', 'kyawzin'),
      }),
    );
    expect(out.entries.map((entry) => entry.employee_id)).toStrictEqual([
      'aung',
      'htet',
      'min',
      'thura',
    ]);
  });

  it('commission-only staff have basic 0 and no_salary', () => {
    const entry = entryOf(
      base({ assignments: [assignment('htet')], statuses: active('htet') }),
      'htet',
    );
    expect(entry).toMatchObject({ basic_salary_amount: 0n, no_salary: true });
  });

  it('a carry alone gives an entry only to an ACTIVE employee', () => {
    const input = base({
      carry: new Map([
        ['active', 900n],
        ['left', 900n],
      ]),
      statuses: new Map([
        ['active', EmployeeStatus.ACTIVE],
        ['left', EmployeeStatus.RESIGNED],
      ]),
    });
    expect(calculate(input).entries.map((entry) => entry.employee_id)).toStrictEqual(['active']);
  });

  it('a leaver with a salary row has an entry and is marked resigned', () => {
    const entry = entryOf(
      base({
        salaries: [salary('naing', 30_000)],
        statuses: new Map([['naing', EmployeeStatus.INACTIVE]]),
      }),
      'naing',
    );
    expect(entry).toMatchObject({
      basic_salary_amount: 30_000n,
      gross_amount: 30_000n,
      resigned: true,
    });
  });
});

describe('BASIC (task 3.3)', () => {
  const basic = (input: Partial<EngineInput>) => entryOf(base(input), 'min').basic_salary_amount;

  it.each([
    ['a full month', SEPTEMBER, [salary('min', 300_000)], 300_000n],
    [
      'a joiner on the 16th',
      { start: '2026-10-01', end: '2026-10-31' },
      [salary('min', 300_000, '2026-10-16')],
      154_839n,
    ],
    [
      'a raise inside the month',
      { start: '2026-10-01', end: '2026-10-31' },
      [salary('min', 300_000, '2026-01-01', '2026-10-14'), salary('min', 350_000, '2026-10-15')],
      327_419n,
    ],
    [
      'a week across a month end',
      { start: '2026-09-28', end: '2026-10-04' },
      [salary('min', 300_000, '2026-01-01')],
      68_710n,
    ],
  ])('%s', (_name, period, salaries, expected) => {
    expect(basic({ period, salaries })).toBe(expected);
  });

  it('writes one AUTO BASIC line equal to the figure, sorted by its category', () => {
    const entry = entryOf(base({ salaries: [salary('min', 300_000)] }), 'min');
    expect(lineOf(entry, 'basic')).toMatchObject({
      source: PayrollLineSource.AUTO,
      kind: PayrollLineKind.EARNING,
      amount: 300_000n,
      auto_amount: 300_000n,
      sort_order: 10,
    });
  });

  it('an override of the BASIC line changes the gross, not basic_salary_amount', () => {
    const override: SavedOverride = {
      employee_id: 'hnin',
      category_id: 'basic',
      ref: '',
      amount: 380_000n,
      auto_amount: 400_000n,
      override_reason: 'Agreed',
      override_by_user_id: 'u1',
    };
    const entry = entryOf(
      base({ salaries: [salary('hnin', 400_000)], saved: { manual: [], overrides: [override] } }),
      'hnin',
    );
    expect(entry).toMatchObject({ basic_salary_amount: 400_000n, gross_amount: 380_000n });
    expect(lineOf(entry, 'basic')).toMatchObject({ amount: 380_000n, auto_amount: 400_000n });
  });
});

describe('commission lines (task 3.13)', () => {
  it('Ko Min: base 27,000 gives 4,050 shared 1,200 / 1,200 / 450 / 1,200 and a COMMISSION line', () => {
    const lines = [
      sale('min', '2026-09-01', 8_000),
      sale('min', '2026-09-14', 8_000),
      sale('min', '2026-09-14', 3_000),
      sale('min', '2026-09-25', 8_000),
    ];
    const input = base({
      salaries: [salary('min', 300_000)],
      assignments: [assignment('min')],
      lines,
    });
    const out = calculate(input);
    expect(out.results[0]).toMatchObject({ commission_amount: 4_050n });
    expect(out.results[0]?.earn_commissions).toStrictEqual([1_200n, 1_200n, 450n, 1_200n]);
    expect(lineOf(entryOf(input, 'min'), 'commission')).toMatchObject({
      amount: 4_050n,
      result_assignment_id: 'a-min',
    });
    expect(entryOf(input, 'min').gross_amount).toBe(304_050n);
  });

  it('Ko Thura: 1,502 over 3,337 / 3,337 / 3,336 is 501 / 501 / 500', () => {
    const out = calculate(
      base({
        assignments: [assignment('thura')],
        lines: [
          sale('thura', '2026-09-02', 3_337),
          sale('thura', '2026-09-03', 3_337),
          sale('thura', '2026-09-04', 3_336),
        ],
      }),
    );
    expect(out.results[0]?.commission_amount).toBe(1_502n);
    expect(out.results[0]?.earn_commissions).toStrictEqual([501n, 501n, 500n]);
  });

  it('an assignment with no sale still gets a COMMISSION line of 0', () => {
    const entry = entryOf(base({ assignments: [assignment('aung')] }), 'aung');
    expect(lineOf(entry, 'commission')).toMatchObject({ amount: 0n, auto_amount: 0n });
  });
});

describe('the REVERSAL and the carry (task 3.11 · 3.8)', () => {
  const OCTOBER = { start: '2026-10-01', end: '2026-10-31' } as const;
  const original = {
    id: 'earn-1',
    sale_item_id: 'item-1',
    employee_id: 'aung',
    employee_commission_plan_id: 'a-aung',
    branch_id: 'b3',
    rate_percent: '15.0000',
    run_calculated_at: new Date('2026-10-05T10:00:00+06:30'),
  };
  const refund = {
    refund_item_id: 'ri-1',
    sale_item_id: 'item-1',
    refunded_at: new Date('2026-10-08T10:00:00+06:30'),
    business_date: '2026-10-08',
    amount: 4_000n,
    description: 'Haircut',
  };
  const october = (over: Partial<EngineInput> = {}) =>
    base({
      period: OCTOBER,
      salaries: [salary('aung', 250_000, '2026-01-01')],
      assignments: [{ ...assignment('aung'), effective_from: '2026-01-01' }],
      refunds: [refund],
      originals: [original],
      statuses: new Map([['aung', EmployeeStatus.ACTIVE]]),
      ...over,
    });

  it('collected in full: a result with one REVERSAL of -600 and a COMMISSION_REVERSAL line of 600', () => {
    const input = october();
    const out = calculate(input);
    expect(out.results[0]).toMatchObject({ commission_amount: 0n });
    expect(out.results[0]?.reversals).toMatchObject([
      { base_amount: -4_000n, rate_percent: '15.0000', commission_amount: -600n },
    ]);
    const entry = entryOf(input, 'aung');
    expect(lineOf(entry, 'reversal')).toMatchObject({
      kind: PayrollLineKind.DEDUCTION,
      amount: 600n,
      result_assignment_id: 'a-aung',
    });
    expect(entry).toMatchObject({
      gross_amount: 250_000n,
      deduction_amount: 600n,
      net_amount: 249_400n,
    });
  });

  it('a refund of an employee with no assignment gets a result keyed by the original assignment', () => {
    const out = calculate(
      october({
        assignments: [],
        salaries: [],
      }),
    );
    expect(out.results).toMatchObject([
      { assignment_id: 'a-aung', commissionable_amount: 0n, effective_rate_percent: 0 },
    ]);
    expect(out.entries).toHaveLength(1);
  });

  it('nothing to take from: the line is 0, capped, and 900 stays outstanding', () => {
    const input = base({
      period: OCTOBER,
      assignments: [{ ...assignment('htet'), effective_from: '2026-09-15' }],
      refunds: [{ ...refund, sale_item_id: 'item-h', amount: 6_000n }],
      originals: [
        {
          ...original,
          sale_item_id: 'item-h',
          employee_id: 'htet',
          employee_commission_plan_id: 'a-htet',
        },
      ],
      statuses: new Map([['htet', EmployeeStatus.ACTIVE]]),
    });
    const entry = entryOf(input, 'htet');
    expect(lineOf(entry, 'reversal')).toMatchObject({ amount: 0n, auto_amount: 0n });
    expect(entry).toMatchObject({ capped: true, net_amount: 0n });
  });

  it('carried into November: 900 outstanding is collected from a 200,000 salary', () => {
    const input = base({
      period: { start: '2026-11-01', end: '2026-11-30' },
      salaries: [salary('htet', 200_000, '2026-11-01')],
      carry: new Map([['htet', 900n]]),
      statuses: new Map([['htet', EmployeeStatus.ACTIVE]]),
    });
    const entry = entryOf(input, 'htet');
    expect(lineOf(entry, 'reversal')).toMatchObject({ amount: 900n, result_assignment_id: null });
    expect(entry.net_amount).toBe(199_100n);
  });

  it('a downward override is kept at the admin figure and carries its reason', () => {
    const override: SavedOverride = {
      employee_id: 'htet',
      category_id: 'reversal',
      ref: '',
      amount: 600n,
      auto_amount: 900n,
      override_reason: 'Agreed with Ko Htet',
      override_by_user_id: 'u1',
    };
    const input = base({
      period: { start: '2026-11-01', end: '2026-11-30' },
      salaries: [salary('htet', 200_000, '2026-11-01')],
      carry: new Map([['htet', 900n]]),
      statuses: new Map([['htet', EmployeeStatus.ACTIVE]]),
      saved: { manual: [], overrides: [override] },
    });
    const entry = entryOf(input, 'htet');
    expect(lineOf(entry, 'reversal')).toMatchObject({
      amount: 600n,
      auto_amount: 900n,
      override_reason: 'Agreed with Ko Htet',
    });
    expect(entry.net_amount).toBe(199_400n);
    expect(calculate(input).override_stale).toStrictEqual([]);
  });
});

describe('MANUAL lines and overrides are kept by key (task 3.10)', () => {
  const manual = (over: Partial<EngineInput['saved']['manual'][number]> = {}) => ({
    id: 'm1',
    employee_id: 'hnin',
    category_id: 'meal',
    kind: PayrollLineKind.EARNING,
    description_mm: 'Meal',
    description_en: null,
    amount: 20_000n,
    sort_order: 31,
    created_at: new Date('2026-10-05T09:30:00+06:30'),
    ...over,
  });

  it('a MANUAL earning survives unchanged and joins the gross: 400,000 + 20,000', () => {
    const entry = entryOf(
      base({ salaries: [salary('hnin', 400_000)], saved: { manual: [manual()], overrides: [] } }),
      'hnin',
    );
    expect(entry.gross_amount).toBe(420_000n);
    expect(lineOf(entry, 'meal')).toMatchObject({
      source: PayrollLineSource.MANUAL,
      amount: 20_000n,
      auto_amount: null,
      keep: { id: 'm1' },
    });
  });

  it('a MANUAL deduction is never capped and is not part of the carry', () => {
    const entry = entryOf(
      base({
        salaries: [salary('hnin', 1_000)],
        saved: {
          manual: [
            manual({ kind: PayrollLineKind.DEDUCTION, category_id: 'fine', amount: 5_000n }),
          ],
          overrides: [],
        },
      }),
      'hnin',
    );
    expect(entry).toMatchObject({ deduction_amount: 5_000n, net_amount: -4_000n });
  });

  it('an override whose auto figure moved is kept at the admin amount and flagged stale', () => {
    const saved: SavedOverride = {
      employee_id: 'hnin',
      category_id: 'basic',
      ref: '',
      amount: 380_000n,
      auto_amount: 390_000n,
      override_reason: 'Agreed',
      override_by_user_id: 'u1',
    };
    const out = calculate(
      base({ salaries: [salary('hnin', 400_000)], saved: { manual: [], overrides: [saved] } }),
    );
    expect(out.override_stale).toStrictEqual(['hnin']);
    expect(lineOf(out.entries[0] as EntryDraft, 'basic')).toMatchObject({
      amount: 380_000n,
      auto_amount: 400_000n,
    });
  });

  it('an override whose key no longer exists is dropped and its employee listed', () => {
    const saved: SavedOverride = {
      employee_id: 'hnin',
      category_id: 'commission',
      ref: 'a-gone',
      amount: 1n,
      auto_amount: 2n,
      override_reason: 'Agreed',
      override_by_user_id: 'u1',
    };
    const out = calculate(
      base({ salaries: [salary('hnin', 400_000)], saved: { manual: [], overrides: [saved] } }),
    );
    expect(out.override_dropped).toStrictEqual(['hnin']);
    expect(out.entries[0]?.gross_amount).toBe(400_000n);
  });

  it('an override equal to the new auto figure clears itself (payroll_lines_override_chk)', () => {
    const saved: SavedOverride = {
      employee_id: 'hnin',
      category_id: 'basic',
      ref: '',
      amount: 400_000n,
      auto_amount: 380_000n,
      override_reason: 'Agreed',
      override_by_user_id: 'u1',
    };
    const entry = entryOf(
      base({ salaries: [salary('hnin', 400_000)], saved: { manual: [], overrides: [saved] } }),
      'hnin',
    );
    expect(lineOf(entry, 'basic')).toMatchObject({ amount: 400_000n, override_reason: null });
  });

  it('the same input gives the same rows twice (the rebuild is deterministic)', () => {
    const input = base({
      salaries: [salary('min', 300_000), salary('aung', 250_000)],
      assignments: [assignment('min'), assignment('aung')],
      lines: [sale('min', '2026-09-02', 8_000), sale('aung', '2026-09-03', 10_000)],
    });
    expect(calculate(input)).toStrictEqual(calculate(input));
  });
});
