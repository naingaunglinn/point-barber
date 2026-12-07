import { describe, expect, it } from 'vitest';

import type { ActiveAssignment } from '../../commission/index.js';
import type { SaleServiceLine } from '../inputs/payroll-input-ports.js';
import { commissionResults } from './commission-results.js';

// add-payroll-runs task 3.6 — "The commission base is the net of FINISHED SERVICE lines in the assignment's
// days" and "Tiers are progressive" (P5-RULE-02 · D-COM-01 · owner C5), with the September figures of the spec.

const SEPTEMBER = { start: '2026-09-01', end: '2026-09-30' } as const;
const POINT = [
  { tier_order: 1, from_amount: 0n, to_amount: 2_250_000n, rate_percent: '15.00' },
  { tier_order: 2, from_amount: 2_250_000n, to_amount: null, rate_percent: '20.00' },
];

const assignment = (
  over: Partial<ActiveAssignment> & { employee_id: string },
): ActiveAssignment => ({
  assignment_id: `a-${over.employee_id}`,
  branch_id: null,
  effective_from: '2026-09-01',
  effective_to: null,
  plan: { id: 'p', name_mm: 'Point', name_en: null },
  tiers: POINT,
  ...over,
});

let n = 0;
const line = (
  employee_id: string,
  business_date: string,
  total: number,
  over: Partial<SaleServiceLine> = {},
): SaleServiceLine => ({
  sale_item_id: `i${String((n += 1)).padStart(3, '0')}`,
  employee_id,
  branch_id: 'b3',
  business_date,
  line_total_amount: BigInt(total),
  refunded_amount: 0n,
  description: 'Haircut',
  ...over,
});

describe('commissionResults — the September figures', () => {
  const lines = [
    line('min', '2026-09-01', 8_000),
    line('min', '2026-09-14', 8_000),
    line('min', '2026-09-14', 3_000),
    line('min', '2026-09-25', 8_000),
    line('aung', '2026-09-07', 10_000),
    line('aung', '2026-09-21', 10_000),
    line('aung', '2026-09-28', 10_000),
    line('aung', '2026-09-28', 3_000, { refunded_amount: 3_000n }),
    line('aung', '2026-09-28', 2_000),
  ];
  const results = commissionResults(
    [assignment({ employee_id: 'min' }), assignment({ employee_id: 'aung' })],
    lines,
    SEPTEMBER,
  );

  it('Ko Min: base 27,000, commission 4,050 at 15.0000, one tier row, 4 EARN lines (8,000; 8,000; 3,000; 8,000)', () => {
    const [min] = results;
    expect(min).toMatchObject({
      commissionable_amount: 27_000n,
      commission_amount: 4_050n,
      effective_rate_percent: 15,
    });
    expect(min?.tier_breakdown).toStrictEqual([
      {
        tier_order: 1,
        from_amount: 0n,
        to_amount: 2_250_000n,
        rate_percent: 15,
        base_amount: 27_000n,
        commission_amount: 4_050n,
      },
    ]);
    expect(min?.earn_lines.map((l) => l.base_amount)).toStrictEqual([
      8_000n,
      8_000n,
      3_000n,
      8_000n,
    ]);
  });

  it('Ko Aung: base 32,000, commission 4,800; the fully refunded Shave line has no EARN line', () => {
    const aung = results[1];
    expect(aung).toMatchObject({ commissionable_amount: 32_000n, commission_amount: 4_800n });
    expect(aung?.earn_lines.map((l) => l.base_amount)).toStrictEqual([
      10_000n,
      10_000n,
      10_000n,
      2_000n,
    ]);
  });
});

describe('commissionResults — windows, branches and zero lines', () => {
  it('a plan that starts mid-period counts only the days from its start; thresholds are not prorated', () => {
    const [htet] = commissionResults(
      [assignment({ employee_id: 'htet', effective_from: '2026-09-15' })],
      [line('htet', '2026-09-08', 6_000), line('htet', '2026-09-20', 6_000)],
      SEPTEMBER,
    );
    expect(htet).toMatchObject({
      commissionable_amount: 6_000n,
      window: { start: '2026-09-15', end: '2026-09-30' },
    });
    expect(htet?.tier_breakdown[0]).toMatchObject({ from_amount: 0n, to_amount: 2_250_000n });
  });

  it('an assignment that ends inside the period stops there (inclusive); a later line is not counted', () => {
    const [min] = commissionResults(
      [assignment({ employee_id: 'min', effective_to: '2026-09-25' })],
      [line('min', '2026-09-25', 8_000), line('min', '2026-09-26', 8_000)],
      SEPTEMBER,
    );
    expect(min).toMatchObject({ commissionable_amount: 8_000n, window: { end: '2026-09-25' } });
  });

  it('a branch row counts only its branch; a null branch adds every branch together', () => {
    const lines = [
      line('zin', '2026-09-10', 6_000, { branch_id: 'b1' }),
      line('zin', '2026-09-11', 8_000, { branch_id: 'b3' }),
    ];
    expect(
      commissionResults([assignment({ employee_id: 'zin', branch_id: 'b3' })], lines, SEPTEMBER)[0]
        ?.commissionable_amount,
    ).toBe(8_000n);
    expect(
      commissionResults([assignment({ employee_id: 'zin' })], lines, SEPTEMBER)[0]
        ?.commissionable_amount,
    ).toBe(14_000n);
  });

  it('zero-net lines (100 % discount, full refund) give no EARN line; a line of another employee is ignored', () => {
    const [result] = commissionResults(
      [assignment({ employee_id: 'aung' })],
      [
        line('aung', '2026-09-02', 0),
        line('aung', '2026-09-03', 10_000, { refunded_amount: 10_000n }),
        line('min', '2026-09-04', 9_000),
      ],
      SEPTEMBER,
    );
    expect(result?.earn_lines).toStrictEqual([]);
  });

  it('no sale: a result with 0, effective rate 0, an empty breakdown', () => {
    const [result] = commissionResults([assignment({ employee_id: 'aung' })], [], SEPTEMBER);
    expect(result).toMatchObject({
      commissionable_amount: 0n,
      commission_amount: 0n,
      effective_rate_percent: 0,
      tier_breakdown: [],
    });
  });

  it('across the threshold: 2,270,000 → 341,500, effective rate 15.0441, two tier rows', () => {
    const [result] = commissionResults(
      [assignment({ employee_id: 'min' })],
      [line('min', '2026-09-10', 2_270_000)],
      SEPTEMBER,
    );
    expect(result).toMatchObject({ commission_amount: 341_500n, effective_rate_percent: 15.0441 });
    expect(result?.tier_breakdown.map((r) => [r.base_amount, r.commission_amount])).toStrictEqual([
      [2_250_000n, 337_500n],
      [20_000n, 4_000n],
    ]);
  });

  it('a line counts for one assignment only (two assignments of one employee that both fit)', () => {
    const one = line('min', '2026-09-10', 8_000);
    const out = commissionResults(
      [
        assignment({ employee_id: 'min', assignment_id: 'x' }),
        assignment({ employee_id: 'min', assignment_id: 'y' }),
      ],
      [one],
      SEPTEMBER,
    );
    expect(out.map((r) => r.commissionable_amount)).toStrictEqual([8_000n, 0n]);
  });
});
