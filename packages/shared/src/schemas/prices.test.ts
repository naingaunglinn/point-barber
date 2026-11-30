import { describe, expect, it } from 'vitest';
import type { z } from 'zod';

import {
  employeePickSchema,
  pickableQuerySchema,
  priceCopyRequestSchema,
  priceGridQuerySchema,
  priceGridSchema,
  priceGridWriteSchema,
  priceHistoryQuerySchema,
  priceWithdrawRequestSchema,
} from './prices.js';

// add-service-prices task 2.1 — the price grid schemas (P2.PRC.01 – 05 · P1.EMP.09 · API-ERR-03 ·
// API-DATA-02): amounts are whole MMK, a duration is at least 1 minute, a write holds at least one cell, and
// an unknown member is stripped (CG-API-03). `errors[].code` is the Zod issue name.
const B3 = '0196a2c0-0000-7000-8000-000000000003';
const KO_AUNG = '0196a2c0-0000-7000-8000-0000000000e4';
const VARIANT = '0196a2c0-0000-7000-8000-0000000000a1';

const issuesOf = (schema: z.ZodType, value: unknown) => {
  const result = schema.safeParse(value);
  if (result.success) throw new Error('expected a failure');
  return result.error.issues;
};

const write = (cells: unknown[], members: Record<string, unknown> = {}) =>
  priceGridWriteSchema.safeParse({
    branch_id: B3,
    location_type: 1,
    effective_from: '2026-10-06',
    cells,
    ...members,
  });

describe('add-service-prices · PriceGridWrite (task 2.1)', () => {
  it('price_amount: 0 and 1 pass, −1 → too_small {minimum 0} at cells.0.price_amount', () => {
    expect(write([{ price_amount: 0 }]).success).toBe(true);
    expect(write([{ price_amount: 1 }]).data?.cells[0]?.price_amount).toBe(1);
    const issues = issuesOf(priceGridWriteSchema, {
      branch_id: B3,
      location_type: 1,
      effective_from: '2026-10-06',
      cells: [{ price_amount: -1 }],
    });
    expect(issues).toMatchObject([
      { code: 'too_small', minimum: 0, path: ['cells', 0, 'price_amount'] },
    ]);
  });

  it('a fractional amount is refused (money is whole MMK)', () => {
    expect(write([{ price_amount: 1.5 }]).success).toBe(false);
    expect(write([{ price_amount: '8000' }]).success).toBe(false);
  });

  it('null is a cell that is not sold (Shop) or uses the shop price (Home)', () => {
    expect(write([{ price_amount: null }]).data?.cells).toStrictEqual([{ price_amount: null }]);
  });

  it('duration_minutes: 1 and null pass, 0 → too_small {minimum 1}', () => {
    expect(write([{ price_amount: 8000, duration_minutes: 1 }]).success).toBe(true);
    expect(write([{ price_amount: 8000, duration_minutes: null }]).success).toBe(true);
    expect(
      issuesOf(priceGridWriteSchema, {
        branch_id: B3,
        location_type: 1,
        effective_from: '2026-10-06',
        cells: [{ price_amount: 8000, duration_minutes: 0 }],
      }),
    ).toMatchObject([{ code: 'too_small', minimum: 1, path: ['cells', 0, 'duration_minutes'] }]);
  });

  it('cells: empty → too_small {minimum 1}; an all-null write sends one null cell', () => {
    expect(
      issuesOf(priceGridWriteSchema, {
        branch_id: B3,
        location_type: 1,
        effective_from: '2026-10-06',
        cells: [],
      }),
    ).toMatchObject([{ code: 'too_small', minimum: 1, path: ['cells'] }]);
    expect(write([{ price_amount: null }]).success).toBe(true);
  });

  it('keeps the variant and barber keys and strips an unknown member, a Home flag is accepted', () => {
    const cell = {
      service_variant_id: VARIANT,
      employee_id: KO_AUNG,
      price_amount: 10000,
      duration_minutes: 30,
      inherited_from_branch: false,
    };
    expect(write([{ ...cell, color: 'red' }], { surprise: 1 }).data).toStrictEqual({
      branch_id: B3,
      location_type: 1,
      effective_from: '2026-10-06',
      cells: [cell],
    });
  });

  it('location_type is 1 or 2; the date is a calendar date', () => {
    expect(write([{ price_amount: 1 }], { location_type: 2 }).success).toBe(true);
    expect(write([{ price_amount: 1 }], { location_type: 3 }).success).toBe(false);
    expect(
      write([{ price_amount: 1 }], { effective_from: '2026-10-06T00:00:00+06:30' }).success,
    ).toBe(false);
    expect(write([{ price_amount: 1 }], { effective_from: '2026-02-30' }).success).toBe(false);
  });
});

describe('add-service-prices · queries and the other bodies (task 2.1)', () => {
  it('the grid query defaults to the shop and has no date', () => {
    expect(priceGridQuerySchema.parse({ branch_id: B3 })).toStrictEqual({
      branch_id: B3,
      location_type: 1,
    });
    expect(
      priceGridQuerySchema.parse({ branch_id: B3, location_type: '2', as_of: '2026-10-06' }),
    ).toStrictEqual({ branch_id: B3, location_type: 2, as_of: '2026-10-06' });
    expect(priceGridQuerySchema.safeParse({}).success).toBe(false);
    expect(priceGridQuerySchema.safeParse({ branch_id: B3, location_type: '3' }).success).toBe(
      false,
    );
  });

  it('the history query: filters, the page size 1 – 100 (default 25) and the cursor', () => {
    expect(priceHistoryQuerySchema.parse({ branch_id: B3 })).toStrictEqual({
      branch_id: B3,
      location_type: 1,
      limit: 25,
    });
    expect(
      priceHistoryQuerySchema.parse({
        branch_id: B3,
        limit: '1',
        employee_id: KO_AUNG,
        cursor: 'x',
      }),
    ).toStrictEqual({
      branch_id: B3,
      location_type: 1,
      limit: 1,
      employee_id: KO_AUNG,
      cursor: 'x',
    });
    expect(priceHistoryQuerySchema.safeParse({ branch_id: B3, limit: '101' }).success).toBe(false);
  });

  it('the copy and withdraw bodies need their members', () => {
    expect(
      priceCopyRequestSchema.safeParse({
        from_branch_id: B3,
        to_branch_id: B3,
        location_type: 1,
        effective_from: '2026-10-06',
      }).success,
    ).toBe(true);
    expect(priceCopyRequestSchema.safeParse({ from_branch_id: B3 }).success).toBe(false);
    expect(
      priceWithdrawRequestSchema.safeParse({
        branch_id: B3,
        location_type: 2,
        effective_from: '2026-10-06',
      }).success,
    ).toBe(true);
    expect(priceWithdrawRequestSchema.safeParse({ branch_id: B3 }).success).toBe(false);
  });

  it('the picker query: a repeatable service_id, home true / false only, a calendar date', () => {
    expect(pickableQuerySchema.parse({})).toStrictEqual({ home: false });
    expect(pickableQuerySchema.parse({ service_id: VARIANT, home: 'true' })).toStrictEqual({
      service_id: [VARIANT],
      home: true,
    });
    expect(
      pickableQuerySchema.parse({ service_id: [VARIANT, B3], date: '2026-10-05' }),
    ).toStrictEqual({ service_id: [VARIANT, B3], home: false, date: '2026-10-05' });
    expect(pickableQuerySchema.safeParse({ home: 'yes' }).success).toBe(false);
    expect(pickableQuerySchema.safeParse({ service_id: 'nope' }).success).toBe(false);
  });

  it('the response DTOs are strict: PriceGrid and EmployeePick carry exactly their members', () => {
    const grid = {
      branch_id: B3,
      location_type: 1,
      as_of: '2026-10-05',
      effective_from: '2026-09-01',
      effective_to: null,
      cells: [
        {
          service_variant_id: null,
          employee_id: null,
          price_amount: 8000,
          duration_minutes: null,
          inherited_from_branch: false,
        },
      ],
      scheduled: [],
    };
    expect(priceGridSchema.safeParse(grid).success).toBe(true);
    expect(priceGridSchema.safeParse({ ...grid, extra: 1 }).success).toBe(false);
    const pick = {
      id: KO_AUNG,
      employee_code: 'E004',
      name_mm: 'ကိုအောင်',
      name_en: 'Ko Aung',
      photo_url: null,
      display_name: 'Ko Aung',
      branch_ids: [B3],
    };
    expect(employeePickSchema.safeParse(pick).success).toBe(true);
    expect(employeePickSchema.safeParse({ ...pick, display_name: undefined }).success).toBe(false);
  });
});
