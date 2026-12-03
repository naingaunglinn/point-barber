import { describe, expect, it } from 'vitest';
import type { z } from 'zod';

import {
  PayrollRunLimits,
  payrollEntriesQuerySchema,
  payrollItemOverrideSchema,
  payrollLineCreateSchema,
  payrollLineUpdateSchema,
  payrollRunCancelSchema,
  payrollRunCreateSchema,
  payrollRunListItemSchema,
  payrollRunsQuerySchema,
} from './payroll-run.js';

// add-payroll-runs task 1.11 — the request schemas of P5.RUN.01 – 10 and 15 at each bound (API-DATA-02 ·
// API-ERR-03). `errors[].code` is the Zod issue name, so the names are pinned here.

const ID = '5a1d2f0e-6c0b-4b8e-9d57-0c1f2f3a4b5c';
const STAMP = '2026-10-05T10:00:00.000+06:30';

const issuesOf = (schema: z.ZodType, value: unknown) => {
  const result = schema.safeParse(value);
  if (result.success) throw new Error('expected a failure');
  return result.error.issues;
};

describe('payrollRunCreateSchema', () => {
  it('takes the two dates and an optional type', () => {
    expect(
      payrollRunCreateSchema.safeParse({ period_start: '2026-09-01', period_end: '2026-09-30' })
        .success,
    ).toBe(true);
    expect(
      payrollRunCreateSchema.safeParse({
        period_type: 4,
        period_start: '2026-09-01',
        period_end: '2026-09-30',
      }).success,
    ).toBe(true);
  });

  it.each([[0], [5], ['1']])('period_type %s is refused', (value) => {
    expect(
      payrollRunCreateSchema.safeParse({
        period_type: value,
        period_start: '2026-09-01',
        period_end: '2026-09-30',
      }).success,
    ).toBe(false);
  });

  it('a missing or malformed date is refused on its own member', () => {
    expect(issuesOf(payrollRunCreateSchema, { period_end: '2026-09-30' })).toMatchObject([
      { code: 'invalid_type', path: ['period_start'] },
    ]);
    expect(
      issuesOf(payrollRunCreateSchema, { period_start: '01/09/2026', period_end: '2026-09-30' }),
    ).toMatchObject([{ path: ['period_start'] }]);
  });
});

describe('payrollRunCancelSchema', () => {
  it('a reason of 1 to 1,000 characters passes, trimmed', () => {
    expect(payrollRunCancelSchema.parse({ reason: '  Wrong period ' })).toStrictEqual({
      reason: 'Wrong period',
    });
    expect(
      payrollRunCancelSchema.safeParse({ reason: 'x'.repeat(PayrollRunLimits.REASON_MAX) }).success,
    ).toBe(true);
  });

  it.each([[{}], [{ reason: '' }], [{ reason: '   ' }], [{ reason: 'x'.repeat(1001) }]])(
    'refuses %j',
    (body) => {
      expect(payrollRunCancelSchema.safeParse(body).success).toBe(false);
    },
  );
});

describe('payrollRunsQuerySchema', () => {
  it('defaults limit to 25 and allows up to 100', () => {
    expect(payrollRunsQuerySchema.parse({}).limit).toBe(25);
    expect(payrollRunsQuerySchema.parse({ limit: '100' }).limit).toBe(100);
    expect(payrollRunsQuerySchema.safeParse({ limit: '101' }).success).toBe(false);
    expect(payrollRunsQuerySchema.safeParse({ limit: '0' }).success).toBe(false);
  });

  it('status is repeatable and none means every status', () => {
    expect(payrollRunsQuerySchema.parse({}).status).toBeUndefined();
    expect(payrollRunsQuerySchema.parse({ status: '1' }).status).toStrictEqual([1]);
    expect(payrollRunsQuerySchema.parse({ status: ['1', '2'] }).status).toStrictEqual([1, 2]);
    expect(payrollRunsQuerySchema.safeParse({ status: '6' }).success).toBe(false);
  });

  it('from and to are dates', () => {
    expect(payrollRunsQuerySchema.parse({ from: '2026-10-01' }).from).toBe('2026-10-01');
    expect(payrollRunsQuerySchema.safeParse({ to: 'soon' }).success).toBe(false);
  });
});

describe('payrollEntriesQuerySchema', () => {
  it('sort defaults to name and accepts -net_amount only besides', () => {
    expect(payrollEntriesQuerySchema.parse({}).sort).toBe('name');
    expect(payrollEntriesQuerySchema.parse({ sort: '-net_amount' }).sort).toBe('-net_amount');
    expect(payrollEntriesQuerySchema.safeParse({ sort: 'net' }).success).toBe(false);
  });

  it('warnings_only reads true and false', () => {
    expect(payrollEntriesQuerySchema.parse({ warnings_only: 'true' }).warnings_only).toBe(true);
    expect(payrollEntriesQuerySchema.parse({ warnings_only: 'false' }).warnings_only).toBe(false);
    expect(payrollEntriesQuerySchema.safeParse({ warnings_only: 'yes' }).success).toBe(false);
  });
});

describe('payrollLineCreateSchema', () => {
  const line = (members: Record<string, unknown>) => ({
    category_id: ID,
    description_mm: 'Meal',
    amount: 5_000,
    expected_updated_at: STAMP,
    ...members,
  });

  it('a valid line passes; amount 1 is the lowest', () => {
    expect(payrollLineCreateSchema.safeParse(line({})).success).toBe(true);
    expect(payrollLineCreateSchema.safeParse(line({ amount: 1 })).success).toBe(true);
  });

  it.each([
    [{ amount: 0 }, 'too_small', 'amount'],
    [{ amount: 1.5 }, 'invalid_type', 'amount'],
    [{ amount: '5000' }, 'invalid_type', 'amount'],
    [{ description_mm: '' }, 'too_small', 'description_mm'],
    [{ description_mm: 'x'.repeat(301) }, 'too_big', 'description_mm'],
    [{ description_en: 'x'.repeat(301) }, 'too_big', 'description_en'],
    [{ expected_updated_at: 'yesterday' }, 'invalid_format', 'expected_updated_at'],
  ])('%j → %s on %s', (members, code, path) => {
    expect(issuesOf(payrollLineCreateSchema, line(members))).toMatchObject([
      { code, path: [path] },
    ]);
  });

  it('a missing stamp is refused', () => {
    const { expected_updated_at: _stamp, ...rest } = line({});
    expect(issuesOf(payrollLineCreateSchema, rest)).toMatchObject([
      { path: ['expected_updated_at'] },
    ]);
  });
});

describe('payrollLineUpdateSchema', () => {
  it('amount 0 is allowed (an override to zero) and only the stamp is required', () => {
    expect(
      payrollLineUpdateSchema.safeParse({ amount: 0, expected_updated_at: STAMP }).success,
    ).toBe(true);
    expect(payrollLineUpdateSchema.safeParse({ expected_updated_at: STAMP }).success).toBe(true);
    expect(payrollLineUpdateSchema.safeParse({ amount: 5 }).success).toBe(false);
  });

  it('a negative amount and an over-long reason are refused; null clears the reason', () => {
    expect(
      payrollLineUpdateSchema.safeParse({ amount: -1, expected_updated_at: STAMP }).success,
    ).toBe(false);
    expect(
      payrollLineUpdateSchema.safeParse({
        override_reason: 'x'.repeat(1001),
        expected_updated_at: STAMP,
      }).success,
    ).toBe(false);
    expect(
      payrollLineUpdateSchema.safeParse({ override_reason: null, expected_updated_at: STAMP })
        .success,
    ).toBe(true);
  });
});

describe('payrollItemOverrideSchema', () => {
  it('needs deduction_amount (0 or more) and the stamp', () => {
    expect(
      payrollItemOverrideSchema.safeParse({ deduction_amount: 0, expected_updated_at: STAMP })
        .success,
    ).toBe(true);
    expect(
      payrollItemOverrideSchema.safeParse({ deduction_amount: -1, expected_updated_at: STAMP })
        .success,
    ).toBe(false);
    expect(payrollItemOverrideSchema.safeParse({ expected_updated_at: STAMP }).success).toBe(false);
  });
});

describe('payrollRunListItemSchema (response)', () => {
  const item = {
    id: ID,
    period_type: 1,
    period_start: '2026-09-01',
    period_end: '2026-09-30',
    status: 2,
    totals: {
      employees: 3,
      basic_amount: 900_000,
      commission_amount: 8_850,
      gross_amount: 958_850,
      deduction_amount: 0,
      net_amount: 958_850,
    },
    paid_at: null,
    reopen_count: 0,
    updated_at: STAMP,
  };

  it('accepts a list item and refuses an unknown member', () => {
    expect(payrollRunListItemSchema.safeParse(item).success).toBe(true);
    expect(payrollRunListItemSchema.safeParse({ ...item, extra: 1 }).success).toBe(false);
  });
});
