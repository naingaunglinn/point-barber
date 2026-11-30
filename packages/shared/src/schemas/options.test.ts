import { describe, expect, it } from 'vitest';

import {
  optionsSetSchema,
  optionsViewSchema,
  variantCellSchema,
  variantsQuerySchema,
} from './options.js';
import { warningSchema } from './sales.js';

const ID = '0199a3f2-0000-7000-8c01-000000000001';
const B3 = '0199a3f2-0000-7000-8001-0000000000b3';

// add-option-services task 1.3 — the option DTOs of Part 2 v1.6 (P2.OPT.01 – 03). The comparison with the
// OpenAPI schemas is in apps/api/src/openapi/part2-4-parity.test.ts (API-ERR-03).
const value = (nameMm: string): { id?: string; name_mm: string } => ({ name_mm: nameMm });
const group = (nameMm: string, values = [value('a')]) => ({ name_mm: nameMm, values });

function issues(body: unknown) {
  const result = optionsSetSchema.safeParse(body);
  return result.success
    ? []
    : result.error.issues.map((issue) => [issue.path.join('.'), issue.code, issue.message]);
}

describe('optionsSetSchema', () => {
  it('Scenario: one or two groups are accepted; the order is the position', () => {
    expect(optionsSetSchema.parse({ groups: [group('အရောင်')] }).groups).toHaveLength(1);
    expect(optionsSetSchema.parse({ groups: [group('x'), group('y')] }).groups).toHaveLength(2);
  });

  it('Scenario: 0 and 3 groups both carry the catalogue code option_groups_limit', () => {
    expect(issues({ groups: [] })).toStrictEqual([
      ['groups', 'too_small', 'code:option_groups_limit'],
    ]);
    expect(issues({ groups: [group('a'), group('b'), group('c')] })).toStrictEqual([
      ['groups', 'too_big', 'code:option_groups_limit'],
    ]);
  });

  it('Scenario: a group without values is a plain too_small on its values', () => {
    expect(issues({ groups: [group('a', [])] })).toStrictEqual([
      ['groups.0.values', 'too_small', expect.any(String)],
    ]);
  });

  it('names: Myanmar 1 – 100 and required, English up to 100 and optional', () => {
    expect(issues({ groups: [group('')] })).toStrictEqual([
      ['groups.0.name_mm', 'too_small', expect.any(String)],
    ]);
    expect(issues({ groups: [group('x'.repeat(101))] })).toStrictEqual([
      ['groups.0.name_mm', 'too_big', expect.any(String)],
    ]);
    expect(issues({ groups: [group('x'.repeat(100))] })).toStrictEqual([]);
    expect(
      issues({ groups: [{ name_mm: 'a', name_en: 'y'.repeat(101), values: [value('a')] }] }),
    ).toStrictEqual([['groups.0.name_en', 'too_big', expect.any(String)]]);
    expect(
      issues({ groups: [{ name_mm: 'a', values: [{ name_mm: 'v', name_en: 'y'.repeat(101) }] }] }),
    ).toStrictEqual([['groups.0.values.0.name_en', 'too_big', expect.any(String)]]);
  });

  it('a blank English name is null; names are trimmed; an id is optional and must be a UUID', () => {
    const parsed = optionsSetSchema.parse({
      groups: [
        {
          id: ID,
          name_mm: ' အရောင် ',
          name_en: '  ',
          values: [{ id: '0199a3f2-0000-7000-8c01-000000000002', name_mm: 'a', name_en: '' }],
        },
      ],
    });
    expect(parsed.groups[0]?.name_mm).toBe('အရောင်');
    expect(parsed.groups[0]?.name_en).toBeNull();
    expect(parsed.groups[0]?.values[0]?.name_en).toBeNull();
    expect(issues({ groups: [{ id: 'x', name_mm: 'a', values: [value('a')] }] })).toStrictEqual([
      ['groups.0.id', 'invalid_format', expect.any(String)],
    ]);
  });

  it('an id listed twice — a group or a value — is one issue on the list', () => {
    expect(
      issues({
        groups: [
          { id: ID, ...group('a') },
          { id: ID, ...group('b') },
        ],
      }),
    ).toStrictEqual([['groups', 'custom', 'an id is listed twice']]);
    expect(
      issues({
        groups: [
          {
            ...group('a', [
              { id: ID, name_mm: 'x' },
              { id: ID.toUpperCase(), name_mm: 'y' },
            ]),
          },
        ],
      }),
    ).toStrictEqual([['groups', 'custom', 'an id is listed twice']]);
  });

  it('an unknown member is stripped, never refused', () => {
    expect(
      optionsSetSchema.parse({ groups: [{ ...group('a'), sort_order: 9 }], extra: 1 }),
    ).toStrictEqual({
      groups: [{ name_mm: 'a', values: [{ name_mm: 'a' }] }],
    });
  });
});

describe('optionsSetSchema bounds (review of #123 — CG-API-03)', () => {
  const values = (count: number) =>
    Array.from({ length: count }, (_, index) => ({ name_mm: `v${index}` }));

  it('a group holds at most 50 values — too_big on groups[i].values', () => {
    expect(issues({ groups: [{ name_mm: 'a', values: values(50) }] })).toStrictEqual([]);
    expect(issues({ groups: [{ name_mm: 'a', values: values(51) }] })).toStrictEqual([
      ['groups.0.values', 'too_big', expect.any(String)],
    ]);
  });

  it('a service holds at most 100 combinations — 10 × 10 passes, 11 × 10 is too_big on groups', () => {
    const grid = (a: number, b: number) => ({
      groups: [
        { name_mm: 'a', values: values(a) },
        { name_mm: 'b', values: values(b) },
      ],
    });
    expect(issues(grid(10, 10))).toStrictEqual([]);
    expect(issues(grid(11, 10))).toStrictEqual([['groups', 'too_big', expect.any(String)]]);
    expect(issues(grid(50, 50))).toStrictEqual([['groups', 'too_big', expect.any(String)]]);
  });
});

describe('optionsViewSchema', () => {
  it('holds up to 2 groups and any number of variants; empty for a SIMPLE service', () => {
    expect(optionsViewSchema.parse({ groups: [], variants: [] })).toStrictEqual({
      groups: [],
      variants: [],
    });
    const g = { id: ID, name_mm: 'a', name_en: null, sort_order: 0, values: [] };
    expect(optionsViewSchema.safeParse({ groups: [g, g, g], variants: [] }).success).toBe(false);
  });

  it('is strict — a member the contract does not have is refused', () => {
    expect(optionsViewSchema.safeParse({ groups: [], variants: [], extra: 1 }).success).toBe(false);
  });
});

describe('variantCellSchema', () => {
  const cell = {
    id: ID,
    value_ids: [ID, ID],
    label_mm: 'အနက် · တို',
    label_en: 'Black · Short',
    price_amount: 25000,
    duration_minutes: 90,
    sold: true,
  };

  it('Scenario: a sold cell and a cell that is not sold (no price, no duration)', () => {
    expect(variantCellSchema.parse(cell)).toStrictEqual(cell);
    const unsold = { ...cell, price_amount: null, duration_minutes: null, sold: false };
    expect(variantCellSchema.parse(unsold)).toStrictEqual(unsold);
  });
});

describe('variantsQuerySchema', () => {
  it('Scenario: branch_id is required; location_type defaults to 1; as_of is optional', () => {
    expect(variantsQuerySchema.parse({ branch_id: B3 })).toStrictEqual({
      branch_id: B3,
      location_type: 1,
    });
    expect(variantsQuerySchema.safeParse({}).success).toBe(false);
    expect(
      variantsQuerySchema.parse({ branch_id: B3, location_type: '2', as_of: '2026-10-05' }),
    ).toStrictEqual({ branch_id: B3, location_type: 2, as_of: '2026-10-05' });
  });

  it('refuses a location type that is not 1 or 2 and a date that is not a date', () => {
    expect(variantsQuerySchema.safeParse({ branch_id: B3, location_type: '3' }).success).toBe(
      false,
    );
    expect(variantsQuerySchema.safeParse({ branch_id: B3, as_of: '5/Oct/2026' }).success).toBe(
      false,
    );
  });
});

describe('warningSchema (Part 2 `Warning`)', () => {
  it('Scenario: a warning lists the rows it is about in `items`', () => {
    const warning = {
      code: 'simple_prices_closed',
      items: [{ branch_id: B3, location_type: 1, employee_id: null, price_amount: 2000 }],
    };
    expect(warningSchema.parse(warning)).toStrictEqual(warning);
    expect(warningSchema.parse({ code: 'not_eligible' })).toStrictEqual({ code: 'not_eligible' });
  });
});
