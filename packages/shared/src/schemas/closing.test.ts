import { describe, expect, it } from 'vitest';
import type { z } from 'zod';

import {
  ClosingLimits,
  closingCloseSchema,
  closingDraftSchema,
  dailyClosingSchema,
} from './closing.js';

// add-daily-closing task 1.5 — the request schemas of P7.CLS.03 / 04 and a DailyClosing response
// (API Part 7 §14 · API-ERR-03 · D-PLT-04). `errors[].code` is the Zod issue name, so the names are
// pinned here. The generated OpenAPI equals Part 7: apps/api part7-closing-parity.test.ts.

const BRANCH = '5a1d2f0e-6c0b-4b8e-9d57-0c1f2f3a4b5c';
const MAX_SAFE = 9_007_199_254_740_991;

const issuesOf = (schema: z.ZodType, value: unknown) => {
  const result = schema.safeParse(value);
  if (result.success) throw new Error('expected a failure');
  return result.error.issues;
};
const close = (members: Record<string, unknown> = {}) => ({
  opening_cash_amount: 20_000,
  counted_cash_amount: 11_500,
  expected_cash_amount: 11_500,
  unverified_payment_count: 0,
  ...members,
});
const without = (member: string, value: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(value).filter(([key]) => key !== member));

describe('add-daily-closing · closingDraftSchema (task 1.5)', () => {
  it('needs only the opening; every other member may be absent or null', () => {
    expect(closingDraftSchema.safeParse({ opening_cash_amount: 0 }).success).toBe(true);
    expect(
      closingDraftSchema.safeParse({
        opening_cash_amount: 20_000,
        counted_cash_amount: null,
        cash_difference_reason: null,
        expected_updated_at: null,
      }).success,
    ).toBe(true);
    expect(issuesOf(closingDraftSchema, {})).toMatchObject([
      { code: 'invalid_type', path: ['opening_cash_amount'] },
    ]);
  });

  it.each([
    [-1, 'too_small'],
    [20_000.5, 'invalid_type'],
    ['20000', 'invalid_type'],
    [MAX_SAFE + 1, 'too_big'],
  ])('opening %s → %s (whole MMK, never negative)', (opening, code) => {
    expect(issuesOf(closingDraftSchema, { opening_cash_amount: opening })).toMatchObject([
      { code, path: ['opening_cash_amount'] },
    ]);
  });

  it('keeps a blank reason as sent (the rule counts blank as missing) and bounds its length', () => {
    const draft = { opening_cash_amount: 0, cash_difference_reason: '   ' };
    expect(closingDraftSchema.parse(draft).cash_difference_reason).toBe('   ');
    const long = 'x'.repeat(ClosingLimits.REASON_MAX + 1);
    expect(issuesOf(closingDraftSchema, { ...draft, unverified_reason: long })).toMatchObject([
      { code: 'too_big', path: ['unverified_reason'] },
    ]);
    const notes = 'x'.repeat(ClosingLimits.NOTES_MAX + 1);
    expect(issuesOf(closingDraftSchema, { ...draft, notes })).toMatchObject([
      { code: 'too_big', path: ['notes'] },
    ]);
  });

  it('a timestamp without its offset is refused', () => {
    expect(
      issuesOf(closingDraftSchema, {
        opening_cash_amount: 0,
        expected_updated_at: '2026-10-05T21:05:00',
      }),
    ).toMatchObject([{ path: ['expected_updated_at'] }]);
  });
});

describe('add-daily-closing · closingCloseSchema (task 1.5)', () => {
  it('spec "Counted missing": no counted_cash_amount is a validation issue, null too', () => {
    expect(issuesOf(closingCloseSchema, without('counted_cash_amount', close()))).toMatchObject([
      { code: 'invalid_type', path: ['counted_cash_amount'] },
    ]);
    expect(issuesOf(closingCloseSchema, close({ counted_cash_amount: null }))).toMatchObject([
      { code: 'invalid_type', path: ['counted_cash_amount'] },
    ]);
  });

  it('carries the two figures the closer saw; both are required', () => {
    expect(closingCloseSchema.safeParse(close()).success).toBe(true);
    expect(issuesOf(closingCloseSchema, without('expected_cash_amount', close()))).toMatchObject([
      { path: ['expected_cash_amount'] },
    ]);
    expect(
      issuesOf(closingCloseSchema, without('unverified_payment_count', close())),
    ).toMatchObject([{ path: ['unverified_payment_count'] }]);
  });

  it('spec "Cash outs above the drawer": a negative expected value is a valid figure', () => {
    expect(closingCloseSchema.parse(close({ expected_cash_amount: -5_000 }))).toMatchObject({
      expected_cash_amount: -5_000,
    });
  });

  it('the unverified count is a whole number, never negative', () => {
    expect(issuesOf(closingCloseSchema, close({ unverified_payment_count: -1 }))).toMatchObject([
      { code: 'too_small', path: ['unverified_payment_count'] },
    ]);
    expect(issuesOf(closingCloseSchema, close({ unverified_payment_count: 1.5 }))).toMatchObject([
      { code: 'invalid_type', path: ['unverified_payment_count'] },
    ]);
  });
});

describe('add-daily-closing · dailyClosingSchema (task 1.5)', () => {
  const closing = {
    branch_id: BRANCH,
    business_date: '2026-10-05',
    exists: false,
    status: 1,
    source: 'live',
    needs_closing: true,
    opening: {
      opening_cash_amount: 20_000,
      prefill_amount: 20_000,
      previous_closing: null,
      matches_previous: true,
      opening_difference_reason: null,
    },
    components: {
      cash_sales_amount: 23_000,
      cash_sales_count: 3,
      cash_refunds_amount: 3_000,
      cash_outs_amount: 33_500,
      cash_returns_amount: 0,
      cash_manual_incomes_amount: 5_000,
    },
    expected_cash_amount: 11_500,
    counted_cash_amount: null,
    cash_difference_amount: null,
    tolerance_amount: 0,
    difference_state: null,
    noncash: {
      expected_amount: 21_000,
      verified_amount: 0,
      unverified_payment_count: 2,
      verified_after_close_count: 0,
      unverified_now_count: 2,
      items: [],
    },
    movements: { cash_outs: [], cash_returns: [], cash_incomes: [], cash_refunds: [] },
    checks: {
      open_sales: [],
      previous_open_dates: [],
      pending_discount_requests: 0,
      pending_cash_incomes: 1,
    },
    reopen_count: 0,
    actions: { can_save: true, can_close: true, can_reopen: false, can_verify: true },
    warnings: [],
  };

  it('accepts the live preview of the story (expected 11,500, nothing counted)', () => {
    expect(dailyClosingSchema.safeParse(closing).success).toBe(true);
  });

  it('refuses an unknown difference state, an unknown member and a float amount', () => {
    expect(dailyClosingSchema.safeParse({ ...closing, difference_state: 'close' }).success).toBe(
      false,
    );
    expect(dailyClosingSchema.safeParse({ ...closing, extra: 1 }).success).toBe(false);
    expect(
      dailyClosingSchema.safeParse({ ...closing, expected_cash_amount: 11_500.5 }).success,
    ).toBe(false);
  });

  it('reads each state beside a negative expected value and its difference', () => {
    for (const state of ['balanced', 'within_tolerance', 'beyond_tolerance']) {
      expect(
        dailyClosingSchema.safeParse({
          ...closing,
          status: 2,
          source: 'snapshot',
          expected_cash_amount: -5_000,
          counted_cash_amount: 0,
          cash_difference_amount: 5_000,
          difference_state: state,
        }).success,
      ).toBe(true);
    }
  });
});
