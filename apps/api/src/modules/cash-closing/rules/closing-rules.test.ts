import type { Mmk } from '@point/shared';
import { describe, expect, it } from 'vitest';

import {
  cashDifference,
  differenceState,
  expectedCash,
  openingCheck,
  reasonsRequired,
  toErrors,
} from './closing-rules.js';

// add-daily-closing task 1.7 — the pure rules of P7-RULE-04 and P7-RULE-06 #6, written before the
// functions (spec "Expected cash = opening + …", "Difference = counted − expected …", "The opening cash
// is prefilled …", "Close needs a reason for each gap it finds"). Whole MMK as bigint throughout.

const mmk = (amount: bigint) => amount as Mmk;
const components = (members: Partial<Record<string, bigint>> = {}) => ({
  opening_cash_amount: mmk(20_000n),
  cash_sales_amount: mmk(23_000n),
  cash_refunds_amount: mmk(3_000n),
  cash_outs_amount: mmk(33_500n),
  cash_returns_amount: mmk(0n),
  cash_manual_incomes_amount: mmk(5_000n),
  ...(members as Record<string, Mmk>),
});

describe('expectedCash (P7-RULE-04 · DB daily_closings_expected_chk)', () => {
  it('spec "The story of B3 on 05/Oct": 20,000 + 23,000 − 3,000 − 33,500 + 0 + 5,000 = 11,500', () => {
    expect(expectedCash(components())).toBe(11_500n);
  });

  it('spec "A cash return enters the drawer": 20,000 of returns make 31,500', () => {
    expect(expectedCash(components({ cash_returns_amount: 20_000n }))).toBe(31_500n);
  });

  it('spec "The documented example": 20,000 + 500,000 − 0 − 260,000 + 0 + 20,000 = 280,000', () => {
    expect(
      expectedCash(
        components({
          cash_sales_amount: 500_000n,
          cash_refunds_amount: 0n,
          cash_outs_amount: 260_000n,
          cash_manual_incomes_amount: 20_000n,
        }),
      ),
    ).toBe(280_000n);
  });

  it('spec "Cash outs above the drawer": a negative expected value is computed, never clamped', () => {
    const value = expectedCash(
      components({
        cash_sales_amount: 5_000n,
        cash_refunds_amount: 0n,
        cash_outs_amount: 30_000n,
        cash_manual_incomes_amount: 0n,
      }),
    );
    expect(value).toBe(-5_000n);
    expect(cashDifference(mmk(0n), value)).toBe(5_000n);
    expect(differenceState(mmk(0n), value, mmk(0n))).toBe('beyond_tolerance');
  });

  it('an empty day is the opening alone', () => {
    expect(
      expectedCash({
        opening_cash_amount: mmk(20_000n),
        cash_sales_amount: mmk(0n),
        cash_refunds_amount: mmk(0n),
        cash_outs_amount: mmk(0n),
        cash_returns_amount: mmk(0n),
        cash_manual_incomes_amount: mmk(0n),
      }),
    ).toBe(20_000n);
  });

  it('stays exact above 2^53 where a float would not (CG-MONEY-01)', () => {
    const big = 9_007_199_254_740_993n;
    const value = expectedCash(
      components({
        opening_cash_amount: big,
        cash_sales_amount: 0n,
        cash_refunds_amount: 0n,
        cash_outs_amount: 0n,
        cash_manual_incomes_amount: 0n,
      }),
    );
    expect(value).toBe(big);
    expect(typeof value).toBe('bigint');
  });
});

describe('cashDifference and differenceState (P7-RULE-04 · D-FIN-06 (3))', () => {
  it('spec "Not counted yet": no counted amount gives null and a null state', () => {
    expect(cashDifference(null, mmk(11_500n))).toBeNull();
    expect(differenceState(null, mmk(11_500n), mmk(0n))).toBeNull();
  });

  it('spec "Balanced": counted 11,500 against expected 11,500', () => {
    expect(cashDifference(mmk(11_500n), mmk(11_500n))).toBe(0n);
    expect(differenceState(mmk(11_500n), mmk(11_500n), mmk(0n))).toBe('balanced');
    expect(differenceState(mmk(11_500n), mmk(11_500n), mmk(1_000n))).toBe('balanced');
  });

  it('spec "Short by 500 with tolerance 0": −500, beyond tolerance', () => {
    expect(cashDifference(mmk(11_000n), mmk(11_500n))).toBe(-500n);
    expect(differenceState(mmk(11_000n), mmk(11_500n), mmk(0n))).toBe('beyond_tolerance');
  });

  it('spec "At the tolerance boundary": −500 is within 500, −501 is beyond', () => {
    expect(differenceState(mmk(11_000n), mmk(11_500n), mmk(500n))).toBe('within_tolerance');
    expect(differenceState(mmk(10_999n), mmk(11_500n), mmk(500n))).toBe('beyond_tolerance');
  });

  it('is symmetric: +500 and +501 follow the same bounds as −500 and −501', () => {
    expect(differenceState(mmk(12_000n), mmk(11_500n), mmk(500n))).toBe('within_tolerance');
    expect(differenceState(mmk(12_001n), mmk(11_500n), mmk(500n))).toBe('beyond_tolerance');
  });

  it('spec "The tolerance changes after the close": the same −500 reads by the tolerance given', () => {
    expect(differenceState(mmk(11_000n), mmk(11_500n), mmk(0n))).toBe('beyond_tolerance');
    expect(differenceState(mmk(11_000n), mmk(11_500n), mmk(1_000n))).toBe('within_tolerance');
  });

  it('tolerance 0 makes any difference of 1 kyat beyond', () => {
    expect(differenceState(mmk(11_501n), mmk(11_500n), mmk(0n))).toBe('beyond_tolerance');
  });
});

describe('openingCheck (P7-RULE-04 · OPEN-05 A · DB daily_closings_opening_chk)', () => {
  it('spec "Matching the day before": 20,000 against a counted 20,000', () => {
    expect(
      openingCheck(mmk(20_000n), {
        business_date: '2026-10-04',
        counted_cash_amount: mmk(20_000n),
      }),
    ).toBe(true);
  });

  it('spec "The owner took the evening cash": 20,000 against a counted 275,000 does not match', () => {
    expect(
      openingCheck(mmk(20_000n), {
        business_date: '2026-10-04',
        counted_cash_amount: mmk(275_000n),
      }),
    ).toBe(false);
  });

  it('spec "The first closing": no previous closing always matches', () => {
    expect(openingCheck(mmk(20_000n), null)).toBe(true);
    expect(openingCheck(mmk(0n), null)).toBe(true);
  });
});

describe('reasonsRequired and toErrors (P7-RULE-06 #6)', () => {
  const previous = { business_date: '2026-10-04', counted_cash_amount: mmk(275_000n) };
  const base = {
    counted_cash_amount: mmk(11_500n),
    expected_cash_amount: mmk(11_500n),
    unverified_payment_count: 0,
    opening_cash_amount: mmk(20_000n),
    previous_closing: null,
  };

  it('nothing is missing when nothing differs', () => {
    expect(reasonsRequired(base)).toStrictEqual([]);
  });

  it('spec "Short by 500": counted differs from expected, no reason', () => {
    expect(reasonsRequired({ ...base, counted_cash_amount: mmk(11_000n) })).toStrictEqual([
      'cash_difference_reason',
    ]);
    expect(
      reasonsRequired({
        ...base,
        counted_cash_amount: mmk(11_000n),
        cash_difference_reason: 'Change given wrongly',
      }),
    ).toStrictEqual([]);
  });

  it('spec "Unverified payments": a count above 0 needs unverified_reason', () => {
    expect(reasonsRequired({ ...base, unverified_payment_count: 1 })).toStrictEqual([
      'unverified_reason',
    ]);
    expect(
      reasonsRequired({
        ...base,
        unverified_payment_count: 1,
        unverified_reason: 'KBZPay app not opening — owner checks in the morning',
      }),
    ).toStrictEqual([]);
  });

  it('spec "Three gaps at once": the three fields in the order of the spec', () => {
    expect(
      reasonsRequired({
        ...base,
        counted_cash_amount: mmk(11_000n),
        unverified_payment_count: 1,
        previous_closing: previous,
      }),
    ).toStrictEqual(['cash_difference_reason', 'unverified_reason', 'opening_difference_reason']);
  });

  it('spec "The owner took the evening cash": the opening reason alone', () => {
    expect(reasonsRequired({ ...base, previous_closing: previous })).toStrictEqual([
      'opening_difference_reason',
    ]);
    expect(
      reasonsRequired({
        ...base,
        previous_closing: previous,
        opening_difference_reason: 'Owner took the evening cash',
      }),
    ).toStrictEqual([]);
  });

  it.each([[''], ['   '], ['\t\n'], [null], [undefined]])(
    'a reason of %j counts as missing',
    (reason) => {
      expect(
        reasonsRequired({
          ...base,
          counted_cash_amount: mmk(11_000n),
          cash_difference_reason: reason,
        }),
      ).toStrictEqual(['cash_difference_reason']);
    },
  );

  it('a reason given for a gap that is not there is not required and not an error', () => {
    expect(
      reasonsRequired({ ...base, cash_difference_reason: 'x', unverified_reason: 'y' }),
    ).toStrictEqual([]);
  });

  it('a negative expected value counted at 0 needs the cash reason (cash outs above the drawer)', () => {
    expect(
      reasonsRequired({
        ...base,
        counted_cash_amount: mmk(0n),
        expected_cash_amount: mmk(-5_000n),
      }),
    ).toStrictEqual(['cash_difference_reason']);
  });

  it('toErrors keeps the order and names each field with reason_required', () => {
    expect(toErrors(['cash_difference_reason', 'opening_difference_reason'])).toStrictEqual([
      { field: 'cash_difference_reason', code: 'reason_required' },
      { field: 'opening_difference_reason', code: 'reason_required' },
    ]);
    expect(toErrors([])).toStrictEqual([]);
  });
});
