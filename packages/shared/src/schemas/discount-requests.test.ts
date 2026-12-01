import { describe, expect, it } from 'vitest';
import type { z } from 'zod';

import {
  DiscountRequestLimits,
  discountDecisionBodySchema,
  discountRequestCreateSchema,
  discountRequestListQuerySchema,
} from './discount-requests.js';

// add-discount-requests task 1.2 — the bodies and the query of P4.DRQ.01 / 02 / 05 / 06 at each bound
// (API-DATA-02 · API-ERR-03 · P4.DRQ.01 – 06). `errors[].code` is the Zod issue name.

const issuesOf = (schema: z.ZodType, value: unknown) => {
  const result = schema.safeParse(value);
  if (result.success) throw new Error('expected a failure');
  return result.error.issues;
};
const percent = (members: Record<string, unknown> = {}) => ({
  discount_type: 1,
  discount_percent: 10,
  reason: 'Regular customer',
  ...members,
});
const amount = (members: Record<string, unknown> = {}) => ({
  discount_type: 2,
  discount_amount: 1000,
  reason: 'Regular customer',
  ...members,
});

describe('discountRequestCreateSchema — the value', () => {
  it.each([1, 100])('percent %s passes', (value) => {
    expect(
      discountRequestCreateSchema.safeParse(percent({ discount_percent: value })).success,
    ).toBe(true);
  });

  it.each([
    [0, 'too_small'],
    [101, 'too_big'],
  ])('percent %s → %s on discount_percent', (value, code) => {
    expect(
      issuesOf(discountRequestCreateSchema, percent({ discount_percent: value })),
    ).toMatchObject([{ code, path: ['discount_percent'] }]);
  });

  it.each([1, 2000])('amount %s passes', (value) => {
    expect(discountRequestCreateSchema.safeParse(amount({ discount_amount: value })).success).toBe(
      true,
    );
  });

  it.each([
    [0, 'too_small'],
    [2000.5, 'invalid_type'],
    ['2000', 'invalid_type'],
  ])('amount %s → %s on discount_amount', (value, code) => {
    expect(issuesOf(discountRequestCreateSchema, amount({ discount_amount: value }))).toMatchObject(
      [{ code, path: ['discount_amount'] }],
    );
  });

  it('type 3 is refused on discount_type', () => {
    expect(issuesOf(discountRequestCreateSchema, percent({ discount_type: 3 }))).toMatchObject([
      { path: ['discount_type'] },
    ]);
  });

  it('a percent request with no percent fails on discount_percent', () => {
    expect(
      issuesOf(discountRequestCreateSchema, { discount_type: 1, reason: 'Why' }),
    ).toMatchObject([{ code: 'invalid_type', path: ['discount_percent'] }]);
  });

  it('an amount request with no amount fails on discount_amount', () => {
    expect(
      issuesOf(discountRequestCreateSchema, { discount_type: 2, reason: 'Why' }),
    ).toMatchObject([{ code: 'invalid_type', path: ['discount_amount'] }]);
  });

  it('both values fail on the member that does not belong to the type', () => {
    expect(issuesOf(discountRequestCreateSchema, percent({ discount_amount: 1000 }))).toMatchObject(
      [{ path: ['discount_amount'] }],
    );
    expect(issuesOf(discountRequestCreateSchema, amount({ discount_percent: 10 }))).toMatchObject([
      { path: ['discount_percent'] },
    ]);
  });

  it('a null value of the other type is accepted', () => {
    expect(discountRequestCreateSchema.safeParse(percent({ discount_amount: null })).success).toBe(
      true,
    );
  });
});

describe('discountRequestCreateSchema — the reason', () => {
  it('1 and 1,000 characters pass; the reason is trimmed', () => {
    expect(discountRequestCreateSchema.safeParse(percent({ reason: 'a' })).success).toBe(true);
    const long = 'a'.repeat(DiscountRequestLimits.REASON_MAX);
    expect(discountRequestCreateSchema.safeParse(percent({ reason: long })).success).toBe(true);
    expect(discountRequestCreateSchema.parse(percent({ reason: '  Why  ' })).reason).toBe('Why');
  });

  it.each(['', '   '])('%j → too_small on reason', (reason) => {
    expect(issuesOf(discountRequestCreateSchema, percent({ reason }))).toMatchObject([
      { code: 'too_small', path: ['reason'] },
    ]);
  });

  it('1,001 characters → too_big on reason', () => {
    const reason = 'a'.repeat(DiscountRequestLimits.REASON_MAX + 1);
    expect(issuesOf(discountRequestCreateSchema, percent({ reason }))).toMatchObject([
      { code: 'too_big', path: ['reason'] },
    ]);
  });

  it('a missing reason → invalid_type on reason', () => {
    const { reason: _reason, ...rest } = percent();
    expect(issuesOf(discountRequestCreateSchema, rest)).toMatchObject([
      { code: 'invalid_type', path: ['reason'] },
    ]);
  });
});

describe('discountDecisionBodySchema — the note', () => {
  it('an empty body, a missing note and a null note pass', () => {
    expect(discountDecisionBodySchema.parse({}).note).toBeUndefined();
    expect(discountDecisionBodySchema.parse({ note: null }).note).toBeNull();
  });

  it('the note is trimmed and a blank one becomes null', () => {
    expect(discountDecisionBodySchema.parse({ note: '  Not today  ' }).note).toBe('Not today');
    expect(discountDecisionBodySchema.parse({ note: '   ' }).note).toBeNull();
    expect(discountDecisionBodySchema.parse({ note: '' }).note).toBeNull();
  });

  it('1,000 characters pass and 1,001 → too_big on note', () => {
    const limit = DiscountRequestLimits.NOTE_MAX;
    expect(discountDecisionBodySchema.safeParse({ note: 'a'.repeat(limit) }).success).toBe(true);
    expect(issuesOf(discountDecisionBodySchema, { note: 'a'.repeat(limit + 1) })).toMatchObject([
      { code: 'too_big', path: ['note'] },
    ]);
  });
});

describe('discountRequestListQuerySchema', () => {
  it('defaults: status PENDING, limit 25', () => {
    expect(discountRequestListQuerySchema.parse({})).toMatchObject({ status: [1], limit: 25 });
  });

  it('a repeated status and a single status', () => {
    expect(discountRequestListQuerySchema.parse({ status: ['1', '2'] }).status).toEqual([1, 2]);
    expect(discountRequestListQuerySchema.parse({ status: '3' }).status).toEqual([3]);
  });

  it('a status outside 0 – 3 is refused', () => {
    expect(issuesOf(discountRequestListQuerySchema, { status: '4' })).toMatchObject([
      { path: ['status', 0] },
    ]);
  });

  it('limit 100 passes and 101 → too_big', () => {
    expect(discountRequestListQuerySchema.safeParse({ limit: '100' }).success).toBe(true);
    expect(issuesOf(discountRequestListQuerySchema, { limit: '101' })).toMatchObject([
      { code: 'too_big', path: ['limit'] },
    ]);
  });

  it('from after to is refused on from; equal dates pass', () => {
    expect(
      issuesOf(discountRequestListQuerySchema, { from: '2026-10-06', to: '2026-10-05' }),
    ).toMatchObject([{ path: ['from'] }]);
    expect(
      discountRequestListQuerySchema.safeParse({ from: '2026-10-05', to: '2026-10-05' }).success,
    ).toBe(true);
  });

  it('branch_id and requested_by_user_id are uuids', () => {
    expect(issuesOf(discountRequestListQuerySchema, { branch_id: 'x' })).toMatchObject([
      { path: ['branch_id'] },
    ]);
    expect(issuesOf(discountRequestListQuerySchema, { requested_by_user_id: 'x' })).toMatchObject([
      { path: ['requested_by_user_id'] },
    ]);
  });
});
