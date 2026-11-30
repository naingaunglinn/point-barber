import { describe, expect, it } from 'vitest';
import type { z } from 'zod';

import {
  ReceivableLimits,
  receivableCancelSchema,
  receivableCreateSchema,
  receivableUpdateSchema,
  receivablesQuerySchema,
  repaymentCreateSchema,
} from './receivables.js';

// add-receivables task 1.4 — the request schemas of P5.RCV.01 – 06 at each bound (API-DATA-02 ·
// API-ERR-03 · D-DB-03). `errors[].code` is the Zod issue name, so the names are pinned here.

const EMPLOYEE = '5a1d2f0e-6c0b-4b8e-9d57-0c1f2f3a4b5c';
const MAX_SAFE = 9_007_199_254_740_991;

const issuesOf = (schema: z.ZodType, value: unknown) => {
  const result = schema.safeParse(value);
  if (result.success) throw new Error('expected a failure');
  return result.error.issues;
};
const create = (members: Record<string, unknown>) => ({
  employee_id: EMPLOYEE,
  kind: 1,
  principal_amount: 50_000,
  reason: 'Rent',
  ...members,
});
const without = (member: string, value: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(value).filter(([key]) => key !== member));

describe('add-receivables · receivableCreateSchema (task 1.4)', () => {
  it('principal: 1 and the largest safe integer pass', () => {
    expect(receivableCreateSchema.safeParse(create({ principal_amount: 1 })).success).toBe(true);
    expect(receivableCreateSchema.safeParse(create({ principal_amount: MAX_SAFE })).success).toBe(
      true,
    );
  });

  it.each([
    [0, 'too_small'],
    [50_000.5, 'invalid_type'],
    ['50000', 'invalid_type'],
    [MAX_SAFE + 1, 'too_big'],
  ])('principal %s → %s on principal_amount', (principal, code) => {
    expect(issuesOf(receivableCreateSchema, create({ principal_amount: principal }))).toMatchObject(
      [{ code, path: ['principal_amount'] }],
    );
  });

  it('kind is 1 or 2', () => {
    expect(receivableCreateSchema.safeParse(create({ kind: 2 })).success).toBe(true);
    expect(issuesOf(receivableCreateSchema, create({ kind: 3 }))).toMatchObject([
      { path: ['kind'] },
    ]);
    expect(issuesOf(receivableCreateSchema, without('kind', create({})))).toMatchObject([
      { path: ['kind'] },
    ]);
  });

  it('instalment: at the principal passes, 0 too_small, above the principal too_big', () => {
    const at = create({ principal_amount: 90_000, installment_amount: 90_000 });
    expect(receivableCreateSchema.safeParse(at).success).toBe(true);
    expect(
      issuesOf(receivableCreateSchema, create({ principal_amount: 90_000, installment_amount: 0 })),
    ).toMatchObject([{ code: 'too_small', path: ['installment_amount'] }]);
    expect(
      issuesOf(
        receivableCreateSchema,
        create({ principal_amount: 90_000, installment_amount: 90_001 }),
      ),
    ).toMatchObject([{ code: 'too_big', maximum: 90_000, path: ['installment_amount'] }]);
    expect(receivableCreateSchema.safeParse(create({ installment_amount: null })).success).toBe(
      true,
    );
  });

  it('reason: 1,000 characters pass, 1,001 too_big, blank too_small, missing invalid_type', () => {
    expect(ReceivableLimits.REASON_MAX).toBe(1000);
    expect(receivableCreateSchema.safeParse(create({ reason: 'x'.repeat(1000) })).success).toBe(
      true,
    );
    expect(issuesOf(receivableCreateSchema, create({ reason: 'x'.repeat(1001) }))).toMatchObject([
      { code: 'too_big', maximum: 1000, path: ['reason'] },
    ]);
    expect(issuesOf(receivableCreateSchema, create({ reason: '   ' }))).toMatchObject([
      { code: 'too_small', path: ['reason'] },
    ]);
    expect(issuesOf(receivableCreateSchema, without('reason', create({})))).toMatchObject([
      { code: 'invalid_type', path: ['reason'] },
    ]);
  });

  it('repayment_start_date 2026-02-30 fails; a real date and null pass', () => {
    expect(
      issuesOf(receivableCreateSchema, create({ repayment_start_date: '2026-02-30' })),
    ).toMatchObject([{ path: ['repayment_start_date'] }]);
    expect(
      receivableCreateSchema.safeParse(create({ repayment_start_date: '2026-11-01' })).success,
    ).toBe(true);
    expect(receivableCreateSchema.safeParse(create({ repayment_start_date: null })).success).toBe(
      true,
    );
  });

  it('issued_at is an ISO time with an offset', () => {
    expect(
      receivableCreateSchema.safeParse(create({ issued_at: '2026-10-05T10:00:00+06:30' })).success,
    ).toBe(true);
    expect(issuesOf(receivableCreateSchema, create({ issued_at: '2026-10-05' }))).toMatchObject([
      { path: ['issued_at'] },
    ]);
  });
});

describe('add-receivables · receivableUpdateSchema (task 1.4)', () => {
  const stamp = '2026-10-05T09:30:00.000+06:30';

  it('expected_updated_at is required', () => {
    expect(issuesOf(receivableUpdateSchema, { installment_amount: 1 })).toMatchObject([
      { code: 'invalid_type', path: ['expected_updated_at'] },
    ]);
  });

  it('null is allowed for the instalment and the start date', () => {
    const parsed = receivableUpdateSchema.parse({
      installment_amount: null,
      repayment_start_date: null,
      expected_updated_at: stamp,
    });
    expect(parsed).toStrictEqual({
      installment_amount: null,
      repayment_start_date: null,
      expected_updated_at: stamp,
    });
  });

  it('reason: null, blank and 1,001 characters are refused, 1,000 passes', () => {
    const body = (reason: unknown) => ({ reason, expected_updated_at: stamp });
    expect(issuesOf(receivableUpdateSchema, body(null))).toMatchObject([
      { code: 'invalid_type', path: ['reason'] },
    ]);
    expect(issuesOf(receivableUpdateSchema, body('  '))).toMatchObject([
      { code: 'too_small', path: ['reason'] },
    ]);
    expect(issuesOf(receivableUpdateSchema, body('x'.repeat(1001)))).toMatchObject([
      { code: 'too_big', path: ['reason'] },
    ]);
    expect(receivableUpdateSchema.safeParse(body('x'.repeat(1000))).success).toBe(true);
  });

  it('instalment 0 is too_small; principal_amount is an unknown member', () => {
    expect(
      issuesOf(receivableUpdateSchema, { installment_amount: 0, expected_updated_at: stamp }),
    ).toMatchObject([{ code: 'too_small', path: ['installment_amount'] }]);
    expect(
      issuesOf(receivableUpdateSchema, { principal_amount: 1, expected_updated_at: stamp }),
    ).toMatchObject([{ code: 'unrecognized_keys' }]);
  });
});

describe('add-receivables · repayment, cancel and list-query schemas (task 1.4)', () => {
  it('repayment amount: 1 passes, 0 too_small, 1.5 and "10" invalid_type', () => {
    expect(repaymentCreateSchema.safeParse({ amount: 1 }).success).toBe(true);
    expect(issuesOf(repaymentCreateSchema, { amount: 0 })).toMatchObject([
      { code: 'too_small', path: ['amount'] },
    ]);
    expect(issuesOf(repaymentCreateSchema, { amount: 1.5 })).toMatchObject([
      { code: 'invalid_type' },
    ]);
    expect(issuesOf(repaymentCreateSchema, { amount: '10' })).toMatchObject([
      { code: 'invalid_type' },
    ]);
  });

  it('repayment note: 1,000 characters pass, 1,001 too_big; received_at optional', () => {
    expect(
      repaymentCreateSchema.safeParse({ amount: 5, note: 'x'.repeat(1000), received_at: null })
        .success,
    ).toBe(true);
    expect(issuesOf(repaymentCreateSchema, { amount: 5, note: 'x'.repeat(1001) })).toMatchObject([
      { code: 'too_big', path: ['note'] },
    ]);
  });

  it('cancel: a reason of 1 – 1,000 characters', () => {
    expect(receivableCancelSchema.parse({ reason: ' Entered twice ' })).toStrictEqual({
      reason: 'Entered twice',
    });
    expect(issuesOf(receivableCancelSchema, { reason: ' ' })).toMatchObject([
      { code: 'too_small' },
    ]);
    expect(issuesOf(receivableCancelSchema, { reason: 'x'.repeat(1001) })).toMatchObject([
      { code: 'too_big' },
    ]);
  });

  it('list query: status defaults to ACTIVE, repeats, kind 1 / 2, limit 1 – 100', () => {
    expect(receivablesQuerySchema.parse({}).status).toStrictEqual([1]);
    expect(receivablesQuerySchema.parse({ status: ['0', '2'] }).status).toStrictEqual([0, 2]);
    expect(receivablesQuerySchema.parse({ status: '1' }).status).toStrictEqual([1]);
    expect(receivablesQuerySchema.parse({ kind: '2' }).kind).toBe(2);
    expect(issuesOf(receivablesQuerySchema, { kind: '3' })).toMatchObject([{ path: ['kind'] }]);
    expect(issuesOf(receivablesQuerySchema, { status: '' })).toMatchObject([
      { path: ['status', 0] },
    ]);
    expect(receivablesQuerySchema.parse({ limit: '100' }).limit).toBe(100);
    expect(receivablesQuerySchema.parse({}).limit).toBe(25);
    for (const limit of ['101', '0']) {
      expect(issuesOf(receivablesQuerySchema, { limit })).toMatchObject([{ path: ['limit'] }]);
    }
  });
});
