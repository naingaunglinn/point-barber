import { describe, expect, it } from 'vitest';
import type { z } from 'zod';

import {
  applyCodeBodySchema,
  availableQuerySchema,
  discountCodeCreateSchema,
  discountCodeListQuerySchema,
  discountCodeUpdateSchema,
} from './discount-codes.js';

// add-discount-codes tasks 1.5 / 1.6 — the boundaries of the create, update, list, available and apply
// shapes (P4.DSC.02 / 03 / 05 · P4-RULE-07 · API-DATA-05). Values are the spec's scenarios; a failed
// bound is the Zod issue at its member (API-ERR-03).

const BRANCH_1 = '11111111-1111-4111-8111-111111111111';
const BRANCH_3 = '33333333-3333-4333-8333-333333333333';

const base = {
  code: 'REGULAR10',
  name_mm: 'ပုံမှန်ဧည့်သည်',
  discount_type: 1,
  discount_percent: 10,
  scope_type: 1,
};
const create = (members: Record<string, unknown>) => ({ ...base, ...members });

function fields(schema: z.ZodType, value: unknown): string[] | 'ok' {
  const result = schema.safeParse(value);
  return result.success ? 'ok' : result.error.issues.map((issue) => String(issue.path[0]));
}

const first = (schema: z.ZodType, value: unknown) => {
  const result = fields(schema, value);
  return result === 'ok' ? result : result[0];
};

describe('discountCodeCreateSchema — the code text', () => {
  it.each([
    ['A', 'code'],
    ['AB', 'ok'],
    ['A'.repeat(40), 'ok'],
    ['A'.repeat(41), 'code'],
    ['AB 12', 'code'],
    ['ab-12_X', 'ok'],
  ])('Scenario: the code %j → %s', (code, expected) => {
    expect(first(discountCodeCreateSchema, create({ code }))).toBe(expected);
  });

  it('fills the defaults: private flags false, status ACTIVE', () => {
    expect(discountCodeCreateSchema.parse(base)).toMatchObject({
      is_public: false,
      once_per_customer: false,
      status: 1,
    });
  });
});

describe('discountCodeCreateSchema — one value', () => {
  it.each([
    [0, 'discount_percent'],
    [1, 'ok'],
    [100, 'ok'],
    [101, 'discount_percent'],
  ])('Scenario: PERCENT at %s → %s', (percent, expected) => {
    expect(first(discountCodeCreateSchema, create({ discount_percent: percent }))).toBe(expected);
  });

  it.each([
    [0, 'discount_amount'],
    [1, 'ok'],
    [2000.5, 'discount_amount'],
  ])('Scenario: AMOUNT at %s → %s', (amount, expected) => {
    const body = create({ discount_type: 2, discount_percent: undefined, discount_amount: amount });
    expect(first(discountCodeCreateSchema, body)).toBe(expected);
  });

  it('Scenario: Both members — AMOUNT 2,000 with a percent → discount_percent', () => {
    const body = create({ discount_type: 2, discount_amount: 2000, discount_percent: 10 });
    expect(first(discountCodeCreateSchema, body)).toBe('discount_percent');
  });

  it('Scenario: A value of the wrong type — PERCENT with an amount and no percent → discount_percent', () => {
    const body = create({ discount_percent: undefined, discount_amount: 2000 });
    expect(first(discountCodeCreateSchema, body)).toBe('discount_percent');
  });

  it('PERCENT with a percent and an amount → discount_amount; neither member → the type’s own', () => {
    expect(first(discountCodeCreateSchema, create({ discount_amount: 500 }))).toBe(
      'discount_amount',
    );
    expect(first(discountCodeCreateSchema, create({ discount_percent: null }))).toBe(
      'discount_percent',
    );
    expect(first(discountCodeCreateSchema, create({ discount_type: 2 }))).toBe('discount_amount');
  });
});

describe('discountCodeCreateSchema — dates, limit, branches, names', () => {
  it('Scenario: One day passes; ends before it starts → valid_to', () => {
    const day = { valid_from: '2026-10-05', valid_to: '2026-10-05' };
    expect(first(discountCodeCreateSchema, create(day))).toBe('ok');
    const back = { valid_from: '2026-10-05', valid_to: '2026-10-04' };
    expect(first(discountCodeCreateSchema, create(back))).toBe('valid_to');
  });

  it('Scenario: A timestamp instead of a date → valid_from', () => {
    const body = create({ valid_from: '2026-10-05T00:00:00+06:30' });
    expect(first(discountCodeCreateSchema, body)).toBe('valid_from');
  });

  it('either date may be null', () => {
    const body = create({ valid_from: null, valid_to: '2026-10-05' });
    expect(first(discountCodeCreateSchema, body)).toBe('ok');
  });

  it.each([
    [0, 'max_uses'],
    [1, 'ok'],
    [null, 'ok'],
    [1.5, 'max_uses'],
  ])('Scenario: max_uses %s → %s', (uses, expected) => {
    expect(first(discountCodeCreateSchema, create({ max_uses: uses }))).toBe(expected);
  });

  it('Scenario: ALL_BRANCHES with a list → branch_ids; BRANCHES with ids passes', () => {
    expect(first(discountCodeCreateSchema, create({ branch_ids: [BRANCH_3] }))).toBe('branch_ids');
    const some = create({ scope_type: 2, branch_ids: [BRANCH_1, BRANCH_3] });
    expect(first(discountCodeCreateSchema, some)).toBe('ok');
  });

  it('a repeated branch id → branch_ids; an empty BRANCHES list is the service’s 422', () => {
    const twice = create({ scope_type: 2, branch_ids: [BRANCH_3, BRANCH_3] });
    expect(first(discountCodeCreateSchema, twice)).toBe('branch_ids');
    expect(first(discountCodeCreateSchema, create({ scope_type: 2, branch_ids: [] }))).toBe('ok');
    expect(first(discountCodeCreateSchema, create({ scope_type: 2 }))).toBe('ok');
  });

  it('a branch id that is no uuid → branch_ids', () => {
    expect(first(discountCodeCreateSchema, create({ scope_type: 2, branch_ids: ['x'] }))).toBe(
      'branch_ids',
    );
  });

  it.each([
    ['က'.repeat(150), 'ok'],
    ['က'.repeat(151), 'name_mm'],
    ['   ', 'name_mm'],
  ])('Scenario: name_mm of %s characters → %s', (name, expected) => {
    expect(first(discountCodeCreateSchema, create({ name_mm: name }))).toBe(expected);
  });

  it('name_en: 150 passes, 151 fails, blank becomes null', () => {
    expect(first(discountCodeCreateSchema, create({ name_en: 'a'.repeat(150) }))).toBe('ok');
    expect(first(discountCodeCreateSchema, create({ name_en: 'a'.repeat(151) }))).toBe('name_en');
    expect(discountCodeCreateSchema.parse(create({ name_en: '   ' })).name_en).toBeNull();
  });
});

describe('discountCodeUpdateSchema', () => {
  const stamp = '2026-10-05T10:00:00.123+06:30';

  it('Scenario: expected_updated_at is required; every other member is optional', () => {
    expect(first(discountCodeUpdateSchema, { name_mm: 'ပြင်' })).toBe('expected_updated_at');
    expect(first(discountCodeUpdateSchema, { expected_updated_at: stamp })).toBe('ok');
  });

  it('keeps the millisecond; null clears name_en, max_uses and the dates', () => {
    const parsed = discountCodeUpdateSchema.parse({
      expected_updated_at: stamp,
      name_en: null,
      max_uses: null,
      valid_from: null,
      valid_to: null,
    });
    expect(parsed).toMatchObject({ expected_updated_at: stamp, name_en: null, max_uses: null });
  });

  it('applies the member bounds and the date order to what is sent', () => {
    expect(first(discountCodeUpdateSchema, { expected_updated_at: stamp, max_uses: 0 })).toBe(
      'max_uses',
    );
    const back = { expected_updated_at: stamp, valid_from: '2026-10-05', valid_to: '2026-10-04' };
    expect(first(discountCodeUpdateSchema, back)).toBe('valid_to');
  });
});

describe('discountCodeListQuerySchema', () => {
  it('Scenario: the defaults — ACTIVE only, no archived, 25 a page', () => {
    expect(discountCodeListQuerySchema.parse({})).toMatchObject({
      status: [1],
      include_archived: false,
      limit: 25,
    });
  });

  it('Scenario: status repeated, archived and public filters, a branch, a search', () => {
    const query = discountCodeListQuerySchema.parse({
      status: ['0', '1'],
      include_archived: 'true',
      is_public: 'false',
      branch_id: BRANCH_1,
      q: ' fb ',
    });
    expect(query).toMatchObject({
      status: [0, 1],
      include_archived: true,
      is_public: false,
      q: 'fb',
    });
  });

  it.each([
    ['100', 'ok'],
    ['101', 'limit'],
    ['0', 'limit'],
  ])('Scenario: limit %s → %s', (limit, expected) => {
    expect(first(discountCodeListQuerySchema, { limit })).toBe(expected);
  });

  it('refuses a blank status and a status that is not 0 or 1', () => {
    expect(first(discountCodeListQuerySchema, { status: '' })).toBe('status');
    expect(first(discountCodeListQuerySchema, { status: '2' })).toBe('status');
  });
});

describe('availableQuerySchema and applyCodeBodySchema', () => {
  it('branch_id is required; date is optional and a date, not a timestamp', () => {
    expect(first(availableQuerySchema, {})).toBe('branch_id');
    expect(first(availableQuerySchema, { branch_id: BRANCH_3 })).toBe('ok');
    expect(first(availableQuerySchema, { branch_id: BRANCH_3, date: '2026-10-04' })).toBe('ok');
    expect(first(availableQuerySchema, { branch_id: BRANCH_3, date: '2026-10-04T00:00:00Z' })).toBe(
      'date',
    );
  });

  it.each([
    ['A', 'code'],
    ['AB', 'ok'],
    ['A'.repeat(40), 'ok'],
    ['A'.repeat(41), 'code'],
    ['  ab  ', 'ok'],
    [' A ', 'code'],
  ])('apply: the code %j → %s', (code, expected) => {
    expect(first(applyCodeBodySchema, { code })).toBe(expected);
  });

  it('apply trims the code; a missing code is refused', () => {
    expect(applyCodeBodySchema.parse({ code: ' off15 ' }).code).toBe('off15');
    expect(first(applyCodeBodySchema, {})).toBe('code');
  });
});
