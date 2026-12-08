import type { MyEarnings } from '@point/shared';

// add-commission-estimate — the figures of `GET /v1/me/earnings` the web tests answer with (Ko Aung in October, Ko Aung in
// September with the run PUBLISHED, and Ko Htet with no plan).
export const OCTOBER: MyEarnings = {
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

export const SEPTEMBER: MyEarnings = {
  ...OCTOBER,
  month: '2026-09',
  month_sales_amount: 32_000,
  commissionable_amount: 32_000,
  commission_estimate_amount: 4_800,
  current_tier: null,
  final: { commission_amount: 4_800, entry_id: '0199a3f2-0000-7000-8005-000000000001' },
};

export const NO_PLAN: MyEarnings = {
  ...OCTOBER,
  today_sales_amount: 6_000,
  month_sales_amount: 6_000,
  commissionable_amount: 0,
  commission_estimate_amount: null,
  current_tier: null,
  no_plan: true,
};

export const FIRST_TIER: MyEarnings = {
  ...OCTOBER,
  today_sales_amount: 8_000,
  month_sales_amount: 27_000,
  commissionable_amount: 19_000,
  commission_estimate_amount: 2_850,
  current_tier: { from_amount: 0, to_amount: 2_250_000, rate_percent: 15 },
  next_tier: { from_amount: 2_250_000, rate_percent: 20, remaining_amount: 2_231_000 },
};
