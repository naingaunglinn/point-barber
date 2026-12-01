import { describe, expect, it } from 'vitest';

import {
  cashCancelSchema,
  cashOutCreateSchema,
  cashOutListQuerySchema,
  cashOutReducedSchema,
  cashOutUpdateSchema,
  cashReturnCreateSchema,
  cashReturnListQuerySchema,
  toBeReturnedQuerySchema,
} from './cash-outs.js';

// add-cash-outs-returns task 2.1 — the request schemas at each bound (P7.CSO.01 – 06 · P7.CRT.01 – 03 ·
// API-ERR-03 · CG-API-03): amount 1 … 1,000,000,000 whole MMK, note ≤ 1,000, taker name ≤ 200, `limit` ≤ 100.
const BRANCH = '0198a000-0000-7000-8000-000000000003';
const REASON = '0198a000-0000-7000-8000-000000000011';
const USER = '0198a000-0000-7000-8000-000000000021';
const base = { branch_id: BRANCH, reason_id: REASON, amount: 3_500 };

const issueCodes = (result: { success: boolean; error?: { issues: { code: string }[] } }) =>
  result.error?.issues.map((issue) => issue.code) ?? [];

describe('cashOutCreateSchema', () => {
  it('accepts the three required members and the optional ones', () => {
    expect(cashOutCreateSchema.safeParse(base).success).toBe(true);
    expect(
      cashOutCreateSchema.safeParse({
        ...base,
        note: null,
        occurred_at: '2026-10-05T09:10:00+06:30',
        taken_by_user_id: USER,
        taken_by_name: 'Driver Ko Lin',
        expected_return_date: '2026-10-06',
        employee_id: null,
        receivable: { installment_amount: 10_000, repayment_start_date: '2026-11-01' },
      }).success,
    ).toBe(true);
  });

  it.each([
    [1, true],
    [1_000_000_000, true],
    [0, false],
    [-1, false],
    [1_000_000_001, false],
    [3500.5, false],
    ['3500', false],
  ])('amount %j → %s', (amount, ok) => {
    expect(cashOutCreateSchema.safeParse({ ...base, amount }).success).toBe(ok);
  });

  it('names the Zod issue of an amount out of range', () => {
    expect(issueCodes(cashOutCreateSchema.safeParse({ ...base, amount: 0 }))).toStrictEqual([
      'too_small',
    ]);
    expect(
      issueCodes(cashOutCreateSchema.safeParse({ ...base, amount: 1_000_000_001 })),
    ).toStrictEqual(['too_big']);
    expect(issueCodes(cashOutCreateSchema.safeParse({ ...base, amount: '1' }))).toStrictEqual([
      'invalid_type',
    ]);
  });

  it('bounds the note at 1,000 and the taker name at 200 characters', () => {
    expect(cashOutCreateSchema.safeParse({ ...base, note: 'a'.repeat(1_000) }).success).toBe(true);
    expect(cashOutCreateSchema.safeParse({ ...base, note: 'a'.repeat(1_001) }).success).toBe(false);
    expect(cashOutCreateSchema.safeParse({ ...base, taken_by_name: 'a'.repeat(200) }).success).toBe(
      true,
    );
    expect(cashOutCreateSchema.safeParse({ ...base, taken_by_name: 'a'.repeat(201) }).success).toBe(
      false,
    );
  });

  it('needs ids, an offset on the time and a calendar date', () => {
    expect(cashOutCreateSchema.safeParse({ ...base, branch_id: 'B3' }).success).toBe(false);
    expect(cashOutCreateSchema.safeParse({ ...base, reason_id: undefined }).success).toBe(false);
    expect(
      cashOutCreateSchema.safeParse({ ...base, occurred_at: '2026-10-05T09:10:00' }).success,
    ).toBe(false);
    expect(
      cashOutCreateSchema.safeParse({ ...base, expected_return_date: '2026-13-01' }).success,
    ).toBe(false);
  });

  it('bounds the instalment at 1 and refuses a fraction', () => {
    const receivable = (instalment: number) => ({
      ...base,
      receivable: { installment_amount: instalment },
    });
    expect(cashOutCreateSchema.safeParse(receivable(1)).success).toBe(true);
    expect(cashOutCreateSchema.safeParse(receivable(0)).success).toBe(false);
    expect(cashOutCreateSchema.safeParse(receivable(1.5)).success).toBe(false);
  });

  it('strips an unknown member (a request schema, CG-API-03)', () => {
    const parsed = cashOutCreateSchema.parse({ ...base, accounting_type: 1 });
    expect('accounting_type' in parsed).toBe(false);
  });
});

describe('cashOutUpdateSchema', () => {
  it('requires edit_reason, 1 – 1,000 characters, trimmed', () => {
    expect(cashOutUpdateSchema.safeParse({ amount: 4_000 }).success).toBe(false);
    expect(cashOutUpdateSchema.safeParse({ edit_reason: '   ' }).success).toBe(false);
    expect(cashOutUpdateSchema.safeParse({ edit_reason: 'Entered wrong amount' }).success).toBe(
      true,
    );
    expect(cashOutUpdateSchema.safeParse({ edit_reason: 'a'.repeat(1_000) }).success).toBe(true);
    expect(cashOutUpdateSchema.safeParse({ edit_reason: 'a'.repeat(1_001) }).success).toBe(false);
  });

  it('bounds the amount like the create', () => {
    expect(cashOutUpdateSchema.safeParse({ edit_reason: 'x', amount: 0 }).success).toBe(false);
    expect(cashOutUpdateSchema.safeParse({ edit_reason: 'x', amount: 1_000_000_000 }).success).toBe(
      true,
    );
    expect(cashOutUpdateSchema.safeParse({ edit_reason: 'x', amount: 1_000_000_001 }).success).toBe(
      false,
    );
  });

  it('accepts a changed reason, taker and expected date', () => {
    expect(
      cashOutUpdateSchema.safeParse({
        edit_reason: 'x',
        reason_id: REASON,
        taken_by_user_id: null,
        taken_by_name: 'Ko Lin',
        expected_return_date: null,
      }).success,
    ).toBe(true);
  });
});

describe('cashCancelSchema', () => {
  it('requires a reason of 1 – 1,000 characters', () => {
    expect(cashCancelSchema.safeParse({}).success).toBe(false);
    expect(cashCancelSchema.safeParse({ reason: '' }).success).toBe(false);
    expect(cashCancelSchema.safeParse({ reason: ' Typed twice ' }).data).toStrictEqual({
      reason: 'Typed twice',
    });
    expect(cashCancelSchema.safeParse({ reason: 'a'.repeat(1_001) }).success).toBe(false);
  });
});

describe('cashReturnCreateSchema', () => {
  it('needs an amount of 1 … 1,000,000,000; branch, time and note are optional', () => {
    expect(cashReturnCreateSchema.safeParse({ amount: 20_000 }).success).toBe(true);
    expect(cashReturnCreateSchema.safeParse({ amount: 0 }).success).toBe(false);
    expect(cashReturnCreateSchema.safeParse({ amount: 1_000_000_001 }).success).toBe(false);
    expect(
      cashReturnCreateSchema.safeParse({
        amount: 20_000,
        branch_id: BRANCH,
        returned_at: '2026-10-06T09:30:00+06:30',
        note: null,
      }).success,
    ).toBe(true);
    expect(cashReturnCreateSchema.safeParse({ amount: 1, branch_id: null }).success).toBe(true);
    expect(cashReturnCreateSchema.safeParse({ amount: 1, note: 'a'.repeat(1_001) }).success).toBe(
      false,
    );
  });
});

describe('cashOutListQuerySchema', () => {
  it('defaults the limit to 25 and refuses 101 (too_big) and 0', () => {
    expect(cashOutListQuerySchema.parse({}).limit).toBe(25);
    expect(cashOutListQuerySchema.parse({ limit: '100' }).limit).toBe(100);
    expect(issueCodes(cashOutListQuerySchema.safeParse({ limit: '101' }))).toStrictEqual([
      'too_big',
    ]);
    expect(cashOutListQuerySchema.safeParse({ limit: '0' }).success).toBe(false);
  });

  it('reads repeatables as lists, one value or several', () => {
    const one = cashOutListQuerySchema.parse({
      branch_id: BRANCH,
      accounting_type: '3',
      state: 'done',
    });
    expect(one.branch_id).toStrictEqual([BRANCH]);
    expect(one.accounting_type).toStrictEqual([3]);
    expect(one.state).toStrictEqual(['done']);
    const many = cashOutListQuerySchema.parse({
      branch_id: [BRANCH, REASON],
      accounting_type: ['1', '4'],
      state: ['outstanding', 'returned'],
    });
    expect(many.branch_id).toHaveLength(2);
    expect(many.accounting_type).toStrictEqual([1, 4]);
  });

  it('refuses a type outside 1 – 4 and a state outside the five', () => {
    expect(cashOutListQuerySchema.safeParse({ accounting_type: '5' }).success).toBe(false);
    expect(cashOutListQuerySchema.safeParse({ state: 'open' }).success).toBe(false);
  });

  it('reads mine as a boolean and trims q', () => {
    expect(cashOutListQuerySchema.parse({ mine: 'true' }).mine).toBe(true);
    expect(cashOutListQuerySchema.parse({ mine: 'false' }).mine).toBe(false);
    expect(cashOutListQuerySchema.safeParse({ mine: 'yes' }).success).toBe(false);
    expect(cashOutListQuerySchema.parse({ q: '  lunch ' }).q).toBe('lunch');
    expect(cashOutListQuerySchema.safeParse({ q: 'a'.repeat(201) }).success).toBe(false);
  });

  it('takes business dates for from and to', () => {
    expect(cashOutListQuerySchema.parse({ from: '2026-10-01', to: '2026-10-31' }).to).toBe(
      '2026-10-31',
    );
    expect(cashOutListQuerySchema.safeParse({ from: '01/Oct/2026' }).success).toBe(false);
  });
});

describe('cashReturnListQuerySchema and toBeReturnedQuerySchema', () => {
  it('include_cancelled defaults to false; limit is bounded like the cash-out list', () => {
    expect(cashReturnListQuerySchema.parse({}).include_cancelled).toBe(false);
    expect(cashReturnListQuerySchema.parse({ include_cancelled: 'true' }).include_cancelled).toBe(
      true,
    );
    expect(cashReturnListQuerySchema.safeParse({ limit: '101' }).success).toBe(false);
    expect(cashReturnListQuerySchema.parse({ cash_out_id: REASON }).cash_out_id).toBe(REASON);
  });

  it('the owed list takes branches, a taker and mine, and has no limit', () => {
    expect(toBeReturnedQuerySchema.parse({ taken_by_user_id: USER, mine: 'true' })).toStrictEqual({
      taken_by_user_id: USER,
      mine: true,
    });
    expect(toBeReturnedQuerySchema.safeParse({ taken_by_user_id: 'Ko Aung' }).success).toBe(false);
  });
});

describe('cashOutReducedSchema', () => {
  it('is strict: an amount or a reason is refused', () => {
    const reduced = {
      id: REASON,
      branch_id: BRANCH,
      accounting_type: 4,
      state: 'outstanding',
      outstanding_amount: 40_000,
      reduced: true,
      returns: [],
    };
    expect(cashOutReducedSchema.safeParse(reduced).success).toBe(true);
    expect(cashOutReducedSchema.safeParse({ ...reduced, amount: 60_000 }).success).toBe(false);
    expect(cashOutReducedSchema.safeParse({ ...reduced, reduced: false }).success).toBe(false);
  });
});
