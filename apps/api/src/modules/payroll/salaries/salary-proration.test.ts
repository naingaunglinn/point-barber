import { type Mmk, businessDateOf } from '@point/shared';
import { describe, expect, it } from 'vitest';

import { type ProrationRow, SalaryProration } from './salary-proration.js';

// add-salaries-pay-tab task 2.12 — "The basic salary of a period is prorated by calendar days and rounded
// half-up per segment" (P5-RULE-04 · P5-RULE-20 · owner C5), with the owner's examples.
const row = (amount: number, from: string, to: string | null = null): ProrationRow => ({
  basic_salary_amount: BigInt(amount) as Mmk,
  effective_from: from,
  effective_to: to,
});
const basic = (rows: ProrationRow[], start: string, end: string): bigint =>
  SalaryProration.basicFor(rows, { start, end });

describe('SalaryProration.basicFor', () => {
  it('joining on 16/Oct: 300,000 × 16 ÷ 31 = 154,839', () => {
    expect(basic([row(300_000, '2026-10-16')], '2026-10-01', '2026-10-31')).toBe(154_839n);
  });

  it('a raise inside the month: 135,484 + 191,935 = 327,419', () => {
    const rows = [row(300_000, '2026-09-01', '2026-10-14'), row(350_000, '2026-10-15')];
    expect(basic(rows, '2026-10-01', '2026-10-31')).toBe(327_419n);
  });

  it('a full month is the amount; a half goes up (100,001 × 15 ÷ 30 = 50,001)', () => {
    expect(basic([row(300_000, '2026-09-01')], '2026-10-01', '2026-10-31')).toBe(300_000n);
    expect(basic([row(100_001, '2026-09-16')], '2026-09-01', '2026-09-30')).toBe(50_001n);
  });

  it('a weekly period: 310,000 × 7 ÷ 31 = 70,000', () => {
    expect(basic([row(310_000, '2026-09-01')], '2026-10-05', '2026-10-11')).toBe(70_000n);
  });

  it('a two-month custom period: 70,000 + 50,000 = 120,000', () => {
    const rows = [row(310_000, '2026-09-01', '2026-10-31'), row(300_000, '2026-11-01')];
    expect(basic(rows, '2026-10-25', '2026-11-05')).toBe(120_000n);
  });

  it('one open row across a month end rounds each month on its own: 67,742 + 50,000', () => {
    expect(basic([row(300_000, '2026-09-01')], '2026-10-25', '2026-11-05')).toBe(117_742n);
  });

  it('no row, or a row outside the period, is 0', () => {
    expect(basic([], '2026-10-01', '2026-10-31')).toBe(0n);
    expect(basic([row(300_000, '2026-11-01')], '2026-10-01', '2026-10-31')).toBe(0n);
    expect(basic([row(300_000, '2026-08-01', '2026-09-30')], '2026-10-01', '2026-10-31')).toBe(0n);
  });

  it('February in a leap year and a year change use the real month lengths', () => {
    expect(basic([row(290_000, '2028-01-01')], '2028-02-01', '2028-02-29')).toBe(290_000n);
    expect(basic([row(310_000, '2026-01-01')], '2026-12-30', '2027-01-02')).toBe(40_000n);
  });

  it('property: the total is the sum of the per-segment roundings, never negative, always a bigint', () => {
    let seed = 20_261_005;
    const next = (limit: number): number => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return seed % limit;
    };
    const day = (offset: number): string => businessDateOf(new Date(Date.UTC(2026, 8, 1 + offset)));
    for (let round = 0; round < 200; round += 1) {
      const rows: ProrationRow[] = [];
      let start = next(20);
      for (let n = 0; n < 1 + next(3); n += 1) {
        const length = 1 + next(60);
        rows.push(row(next(900_000), day(start), day(start + length - 1)));
        start += length + next(10);
      }
      const periodStart = next(60);
      const period = { start: day(periodStart), end: day(periodStart + next(70)) };
      const whole = SalaryProration.basicFor(rows, period);
      const parts = rows.reduce<bigint>(
        (sum, one) => sum + SalaryProration.basicFor([one], period),
        0n,
      );
      expect(typeof whole).toBe('bigint');
      expect(whole >= 0n).toBe(true);
      expect(whole).toBe(parts);
    }
  });
});
