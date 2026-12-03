import { describe, expect, it } from 'vitest';
import type { z } from 'zod';

import { globalSearchQuerySchema, globalSearchResultSchema } from './search.js';

// add-global-search task 1.2 — the query bounds of P1.SYS.04 and the shape of its answer (API-ERR-03 ·
// owner GS-C). `q` is trimmed before its length is read; `limit` bounds each group.

type Issue = { readonly code: string; readonly path: readonly PropertyKey[]; [k: string]: unknown };

function issuesOf(schema: z.ZodType, value: unknown): Issue[] {
  const result = schema.safeParse(value);
  if (result.success) throw new Error(`expected a failure for ${JSON.stringify(value)}`);
  return result.error.issues.map((issue) => ({ ...issue }));
}

describe('globalSearchQuerySchema — "Global search answers four groups to any signed-in staff user"', () => {
  it('Scenario: q at its bounds — 2 and 100 characters pass, 1 and 101 do not', () => {
    expect(globalSearchQuerySchema.safeParse({ q: 'su' }).success).toBe(true);
    expect(globalSearchQuerySchema.safeParse({ q: 'a'.repeat(100) }).success).toBe(true);
    expect(issuesOf(globalSearchQuerySchema, { q: 's' })).toMatchObject([
      { path: ['q'], code: 'too_small', minimum: 2 },
    ]);
    expect(issuesOf(globalSearchQuerySchema, { q: 'a'.repeat(101) })).toMatchObject([
      { path: ['q'], code: 'too_big', maximum: 100 },
    ]);
  });

  it('Scenario: q is trimmed first — one character between spaces is too short, 100 between spaces is fine', () => {
    expect(issuesOf(globalSearchQuerySchema, { q: '  s  ' })).toMatchObject([
      { path: ['q'], code: 'too_small', minimum: 2 },
    ]);
    expect(globalSearchQuerySchema.parse({ q: `  ${'a'.repeat(100)}  ` }).q).toBe('a'.repeat(100));
    expect(globalSearchQuerySchema.parse({ q: '  su  ' }).q).toBe('su');
  });

  it('Scenario: q is required', () => {
    expect(issuesOf(globalSearchQuerySchema, {})).toMatchObject([
      { path: ['q'], code: 'invalid_type' },
    ]);
  });

  it('Scenario: limit — default 5, 1 and 10 pass, 0 is too_small, 11 is too_big, 2.5 is no integer', () => {
    expect(globalSearchQuerySchema.parse({ q: 'su' }).limit).toBe(5);
    expect(globalSearchQuerySchema.parse({ q: 'su', limit: '1' }).limit).toBe(1);
    expect(globalSearchQuerySchema.parse({ q: 'su', limit: '10' }).limit).toBe(10);
    expect(issuesOf(globalSearchQuerySchema, { q: 'su', limit: '0' })).toMatchObject([
      { path: ['limit'], code: 'too_small', minimum: 1 },
    ]);
    expect(issuesOf(globalSearchQuerySchema, { q: 'su', limit: '11' })).toMatchObject([
      { path: ['limit'], code: 'too_big', maximum: 10 },
    ]);
    expect(globalSearchQuerySchema.safeParse({ q: 'su', limit: '2.5' }).success).toBe(false);
  });
});

describe('globalSearchResultSchema — the four groups', () => {
  const empty = { customers: [], bookings: [], sales: [], employees: [] };

  it('Scenario: four empty groups are an answer; a missing group is not', () => {
    expect(globalSearchResultSchema.safeParse(empty).success).toBe(true);
    expect(globalSearchResultSchema.safeParse({ customers: [] }).success).toBe(false);
  });

  it('Scenario: the sale hit carries a whole-kyat integer total', () => {
    const sale = {
      id: '0199a3f2-0000-7000-800b-000000000001',
      receipt_number: 'B3-2026-SEP-00006',
      finished_at: '2026-09-28T10:42:00+06:30',
      branch_id: '0199a3f2-0000-7000-800b-000000000002',
      total_amount: 15000,
    };
    expect(globalSearchResultSchema.safeParse({ ...empty, sales: [sale] }).success).toBe(true);
    expect(
      globalSearchResultSchema.safeParse({ ...empty, sales: [{ ...sale, total_amount: 1.5 }] })
        .success,
    ).toBe(false);
  });

  it('Scenario: the customer hit has no member beyond id, name, phone and status', () => {
    const customer = {
      id: '0199a3f2-0000-7000-800b-000000000001',
      name: 'Ma Su',
      phone: '09 7712 3456',
      status: 1,
    };
    expect(globalSearchResultSchema.safeParse({ ...empty, customers: [customer] }).success).toBe(
      true,
    );
    expect(
      globalSearchResultSchema.safeParse({
        ...empty,
        customers: [{ ...customer, phone_normalized: '+95977123456' }],
      }).success,
    ).toBe(false);
  });
});
