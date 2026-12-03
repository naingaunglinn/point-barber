import { type Mmk } from '@point/shared';
import { describe, expect, it } from 'vitest';

import {
  type OriginalEarnLine,
  type RefundCandidate,
  reversalCommission,
  reversalLines,
} from './reversal.js';

// add-payroll-runs task 3.8 — "A refund after finalize becomes a REVERSAL line in the run of the refund's
// date" (P5-RULE-02 · D-COM-04 · owner RN3 = B), with the numbers of the spec scenarios.

const mmk = (n: number): Mmk => BigInt(n) as Mmk;
const OCTOBER = { start: '2026-10-01', end: '2026-10-31' } as const;
const NOVEMBER = { start: '2026-11-01', end: '2026-11-30' } as const;

// Ko Aung's 21/Sep Haircut (10,000): EARN line at 15.0000 % in the September run, calculated 05/Oct 10:00 AM.
const haircut: OriginalEarnLine = {
  id: 'earn-haircut',
  sale_item_id: 'item-haircut',
  employee_id: 'ko-aung',
  employee_commission_plan_id: 'assignment-aung',
  branch_id: 'b3',
  rate_percent: '15.0000',
  run_calculated_at: new Date('2026-10-05T10:00:00+06:30'),
};
// Ko Min's 25/Sep Haircut (8,000): EARN 1,200 at 15.0000 %; his assignment ended 30/Sep.
const minHaircut: OriginalEarnLine = {
  ...haircut,
  id: 'earn-min',
  sale_item_id: 'item-min',
  employee_id: 'ko-min',
  employee_commission_plan_id: 'assignment-min',
};

const refund = (over: Partial<RefundCandidate> = {}): RefundCandidate => ({
  refund_item_id: 'ri-1',
  sale_item_id: 'item-haircut',
  refunded_at: new Date('2026-10-08T10:00:00+06:30'),
  business_date: '2026-10-08',
  amount: 4_000n,
  description: 'Haircut',
  ...over,
});

describe('reversalCommission', () => {
  it('rounds half up from the stored rate: 4,000 at 15 % = 600; 3,000 = 450; 1,000 at 15.0441 % = 150', () => {
    expect(reversalCommission(mmk(4_000), '15.0000')).toBe(600n);
    expect(reversalCommission(mmk(3_000), '15')).toBe(450n);
    expect(reversalCommission(mmk(1_000), '15.0441')).toBe(150n);
    expect(reversalCommission(mmk(10), '15.0000')).toBe(2n); // 1.5 up
    expect(reversalCommission(mmk(0), '15.0000')).toBe(0n);
  });

  it('refuses a rate that is not a decimal', () => {
    expect(() => reversalCommission(mmk(1), '15%')).toThrow(RangeError);
  });
});

describe('reversalLines', () => {
  it('a refund in October on a September line: base −4,000, rate 15.0000, commission −600', () => {
    const [line, ...rest] = reversalLines([refund()], [haircut], OCTOBER, new Set());
    expect(rest).toStrictEqual([]);
    expect(line).toMatchObject({
      refund_item_id: 'ri-1',
      original_line_id: 'earn-haircut',
      original_assignment_id: 'assignment-aung',
      employee_id: 'ko-aung',
      branch_id: 'b3',
      base_amount: -4_000n,
      rate_percent: '15.0000',
      commission_amount: -600n,
      refund_date: '2026-10-08',
      refund_amount: 4_000n,
      description: 'Haircut',
    });
  });

  it('a refund dated in a gap waits: the November run makes none; the October run made later does', () => {
    expect(reversalLines([refund()], [haircut], NOVEMBER, new Set())).toStrictEqual([]);
    expect(reversalLines([refund()], [haircut], OCTOBER, new Set())).toHaveLength(1);
  });

  it('the period is inclusive at both ends', () => {
    const first = refund({ refund_item_id: 'a', business_date: '2026-10-01' });
    const last = refund({ refund_item_id: 'b', business_date: '2026-10-31' });
    const out = refund({ refund_item_id: 'c', business_date: '2026-11-01' });
    expect(
      reversalLines([out, last, first], [haircut], OCTOBER, new Set()).map((l) => l.refund_item_id),
    ).toStrictEqual(['a', 'b']);
  });

  it('a refund recorded before or at the original calculated_at is not a reversal (it reduced the base)', () => {
    const before = refund({ refunded_at: new Date('2026-09-29T09:00:00+06:30') });
    const same = refund({ refunded_at: haircut.run_calculated_at });
    expect(reversalLines([before, same], [haircut], OCTOBER, new Set())).toStrictEqual([]);
  });

  it('a line with no EARN line in a frozen run (a working run, or none) gives nothing', () => {
    expect(reversalLines([refund()], [], OCTOBER, new Set())).toStrictEqual([]);
    expect(
      reversalLines([refund({ sale_item_id: 'other' })], [haircut], OCTOBER, new Set()),
    ).toStrictEqual([]);
  });

  it('an employee without a plan in the period: keyed by the original assignment, 3,000 → −450', () => {
    const [line] = reversalLines(
      [
        refund({
          refund_item_id: 'ri-2',
          sale_item_id: 'item-min',
          amount: 3_000n,
          business_date: '2026-10-12',
          refunded_at: new Date('2026-10-12T11:00:00+06:30'),
        }),
      ],
      [minHaircut],
      OCTOBER,
      new Set(),
    );
    expect(line).toMatchObject({
      employee_id: 'ko-min',
      original_assignment_id: 'assignment-min',
      base_amount: -3_000n,
      commission_amount: -450n,
    });
  });

  it('a refund item is reversed once: one that another run holds is skipped (Calculated twice)', () => {
    expect(reversalLines([refund()], [haircut], OCTOBER, new Set(['ri-1']))).toStrictEqual([]);
  });

  it('is deterministic: refund date, then refund item id', () => {
    const a = refund({ refund_item_id: 'z', business_date: '2026-10-02' });
    const b = refund({ refund_item_id: 'b', business_date: '2026-10-09' });
    const c = refund({ refund_item_id: 'a', business_date: '2026-10-09' });
    const ids = (input: RefundCandidate[]) =>
      reversalLines(input, [haircut], OCTOBER, new Set()).map((l) => l.refund_item_id);
    expect(ids([b, c, a])).toStrictEqual(['z', 'a', 'b']);
    expect(ids([a, b, c])).toStrictEqual(ids([c, a, b]));
  });
});
