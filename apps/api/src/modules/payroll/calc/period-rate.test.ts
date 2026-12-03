import { type Mmk, PayrollPeriodType } from '@point/shared';
import { describe, expect, it } from 'vitest';

import { AbsentRateBasis, dailyRate } from './daily-rate.js';
import { periodValid } from './period.js';

// add-payroll-runs task 1.5 — spec "A run is created for a period that fits its type" and "An absence
// costs a day…" (P5.RUN.02 · P5-RULE-07 · P5-RULE-20), table-driven.
const { MONTHLY, WEEKLY, BIWEEKLY, CUSTOM } = PayrollPeriodType;

describe('periodValid', () => {
  it.each([
    ['a 30-day month', MONTHLY, '2026-09-01', '2026-09-30', true],
    ['a 31-day month', MONTHLY, '2026-10-01', '2026-10-31', true],
    ['February 2028 (29 days)', MONTHLY, '2028-02-01', '2028-02-29', true],
    ['February 2027 (28 days)', MONTHLY, '2027-02-01', '2027-02-28', true],
    ['a month short by a day', MONTHLY, '2026-09-01', '2026-09-29', false],
    ['a month shifted by a day', MONTHLY, '2026-09-02', '2026-10-01', false],
    ['a 28-day February in a leap year', MONTHLY, '2028-02-01', '2028-02-28', false],
    ['7 days weekly', WEEKLY, '2026-10-05', '2026-10-11', true],
    ['8 days weekly', WEEKLY, '2026-10-05', '2026-10-12', false],
    ['14 days biweekly', BIWEEKLY, '2026-10-05', '2026-10-18', true],
    ['7 days biweekly', BIWEEKLY, '2026-10-05', '2026-10-11', false],
    ['1 day custom', CUSTOM, '2026-10-05', '2026-10-05', true],
    ['31 days custom', CUSTOM, '2026-10-01', '2026-10-31', true],
    ['32 days custom', CUSTOM, '2026-10-01', '2026-11-01', false],
    ['reverse dates', MONTHLY, '2026-09-30', '2026-09-01', false],
    ['reverse dates custom', CUSTOM, '2026-10-05', '2026-10-04', false],
    ['a weekly run across a month end', WEEKLY, '2026-09-28', '2026-10-04', true],
  ] as const)('%s', (_name, type, start, end, valid) => {
    expect(periodValid(type, start, end)).toBe(valid);
  });

  it('refuses an unknown type', () => {
    expect(periodValid(7 as PayrollPeriodType, '2026-09-01', '2026-09-30')).toBe(false);
  });
});

describe('dailyRate', () => {
  const k = (value: number) => BigInt(value) as Mmk;
  const { BASIC_30, BASIC_26, SCHEDULED_DAYS } = AbsentRateBasis;

  it.each([
    ['250,000 ÷ 30', BASIC_30, 250_000, 1, 0, 8_333],
    ['250,000 × 0.5 ÷ 30', BASIC_30, 250_000, 0.5, 0, 4_167],
    ['250,000 ÷ 26', BASIC_26, 250_000, 1, 0, 9_615],
    ['300,000 ÷ 25 scheduled days', SCHEDULED_DAYS, 300_000, 1, 25, 12_000],
    ['350,000 ÷ 30', BASIC_30, 350_000, 1, 0, 11_667],
    ['300,000 × 0.5 ÷ 30', BASIC_30, 300_000, 0.5, 0, 5_000],
    ['half-up on .5 (15 ÷ 30)', BASIC_30, 15, 1, 0, 1],
    ['just under .5 (14 ÷ 30)', BASIC_30, 14, 1, 0, 0],
    ['no salary', BASIC_30, 0, 1, 0, 0],
    ['basis 3 with no shift date', SCHEDULED_DAYS, 300_000, 1, 0, 0],
  ] as const)('%s = %i', (_name, basis, basic, portion, days, expected) => {
    expect(dailyRate(basis, k(basic), portion, days)).toBe(k(expected));
  });
});
