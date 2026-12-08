import { describe, expect, it } from 'vitest';

import { dashboardEarningsSchema, earningsMonthQuerySchema, myEarningsSchema } from './earnings.js';

// add-commission-estimate task 1.2 — the shape of `MyEarnings` and of `MyDashboard.earnings` (strict members, whole
// MMK integers, the month pattern of P5.CMS.02).
const MINE = {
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
};

describe('add-commission-estimate · earningsMonthQuerySchema', () => {
  it.each(['2026-10', '2026-01', '2026-12'])('accepts %s', (month) => {
    expect(earningsMonthQuerySchema.safeParse({ month }).success).toBe(true);
  });

  it.each(['2026-13', '2026-9', 'Oct', '2026-00', '2026-10-01', ''])('refuses %s', (month) => {
    const result = earningsMonthQuerySchema.safeParse({ month });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toStrictEqual(['month']);
  });

  it('the month is optional and an employee_id is dropped, never read', () => {
    expect(earningsMonthQuerySchema.parse({})).toStrictEqual({});
    expect(earningsMonthQuerySchema.parse({ employee_id: 'x' })).toStrictEqual({});
  });
});

describe('add-commission-estimate · myEarningsSchema', () => {
  it('accepts the October figures of Ko Aung', () => {
    expect(myEarningsSchema.parse(MINE)).toStrictEqual(MINE);
  });

  it('accepts a barber with no plan: the four nullable members are present and null', () => {
    const none = {
      ...MINE,
      commissionable_amount: 0,
      commission_estimate_amount: null,
      current_tier: null,
      no_plan: true,
    };
    expect(myEarningsSchema.safeParse(none).success).toBe(true);
  });

  it('refuses an extra member, a decimal amount, a negative amount and another note', () => {
    expect(myEarningsSchema.safeParse({ ...MINE, employee_id: 'x' }).success).toBe(false);
    expect(myEarningsSchema.safeParse({ ...MINE, today_sales_amount: 1.5 }).success).toBe(false);
    expect(myEarningsSchema.safeParse({ ...MINE, month_sales_amount: -1 }).success).toBe(false);
    expect(myEarningsSchema.safeParse({ ...MINE, note: 'final' }).success).toBe(false);
  });

  it('a nullable member left out is refused (it is always present)', () => {
    const { final: _final, ...without } = MINE;
    expect(myEarningsSchema.safeParse(without).success).toBe(false);
  });
});

describe('add-commission-estimate · dashboardEarningsSchema', () => {
  const DASH = {
    today_sales_amount: 25_000,
    month_sales_amount: 2_265_000,
    commission_estimate_amount: 340_500,
    note: 'final_at_month_end',
  };

  it.each(['final_at_month_end', 'final', 'no_plan'])('accepts the note %s', (note) => {
    expect(dashboardEarningsSchema.safeParse({ ...DASH, note }).success).toBe(true);
  });

  it('holds exactly four members: no tier, no commissionable amount, no id', () => {
    expect(dashboardEarningsSchema.safeParse({ ...DASH, commissionable_amount: 1 }).success).toBe(
      false,
    );
    expect(dashboardEarningsSchema.safeParse({ ...DASH, current_tier: null }).success).toBe(false);
    expect(dashboardEarningsSchema.safeParse({ ...DASH, entry_id: 'x' }).success).toBe(false);
  });

  it('the estimate is null with no_plan', () => {
    expect(
      dashboardEarningsSchema.safeParse({
        ...DASH,
        commission_estimate_amount: null,
        note: 'no_plan',
      }).success,
    ).toBe(true);
  });
});
