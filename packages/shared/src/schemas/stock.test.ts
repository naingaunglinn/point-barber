import { describe, expect, it } from 'vitest';
import type { z } from 'zod';

import {
  StockLimits,
  adjustmentCreateSchema,
  ownUsagesQuerySchema,
  productPickerQuerySchema,
  recomputeBodySchema,
  stockLevelUpdateSchema,
  stockLevelsQuerySchema,
  stockMovementsQuerySchema,
  usageCreateSchema,
} from './stock.js';

// add-stock-levels-usage task 1.5 — the bounds of Part 6 §14 (design D9 · D10 · D13 · D16): quantity 0 / 1 / 99
// / 100, quantity_delta −100,001 / −1 / 0 / 1 / 100,000 / 100,001, notes 500 / 501 and 1,000 / 1,001, threshold
// −1 / 0, `to` before `from`, `limit` and `purpose`. A failed bound is the Zod issue at the member (API-ERR-03).

interface Issue {
  readonly code: string;
  readonly path: readonly PropertyKey[];
  readonly [member: string]: unknown;
}

function issuesOf(schema: z.ZodType, value: unknown): Issue[] {
  const result = schema.safeParse(value);
  if (result.success) throw new Error(`expected a failure for ${JSON.stringify(value)}`);
  return result.error.issues.map((issue) => ({ ...issue }));
}

const passes = (schema: z.ZodType, value: unknown) => schema.safeParse(value).success;
const text = (length: number) => 'က'.repeat(length);

const POMADE = '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e71';
const B3 = '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e72';
const DAMAGED = '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e73';

describe('usageCreateSchema (P6.STK.05)', () => {
  it('quantity: 1 and 99 pass, 0 and 100 are refused at the member', () => {
    for (const quantity of [1, 99])
      expect(usageCreateSchema.parse({ product_id: POMADE, quantity }).quantity).toBe(quantity);
    expect(issuesOf(usageCreateSchema, { product_id: POMADE, quantity: 0 })).toMatchObject([
      { code: 'too_small', minimum: 1, path: ['quantity'] },
    ]);
    expect(issuesOf(usageCreateSchema, { product_id: POMADE, quantity: 100 })).toMatchObject([
      { code: 'too_big', maximum: 99, path: ['quantity'] },
    ]);
    expect(StockLimits.USAGE_QUANTITY_MAX).toBe(99);
  });

  it('quantity defaults to 1; a half bottle is not an integer', () => {
    expect(usageCreateSchema.parse({ product_id: POMADE })).toStrictEqual({
      product_id: POMADE,
      quantity: 1,
    });
    expect(passes(usageCreateSchema, { product_id: POMADE, quantity: 1.5 })).toBe(false);
  });

  it('the branch and the reason are optional and may be null; the product is required', () => {
    expect(passes(usageCreateSchema, { product_id: POMADE, branch_id: null })).toBe(true);
    expect(
      passes(usageCreateSchema, {
        product_id: POMADE,
        branch_id: B3,
        adjustment_reason_id: DAMAGED,
      }),
    ).toBe(true);
    expect(issuesOf(usageCreateSchema, {})).toMatchObject([
      { code: 'invalid_type', path: ['product_id'] },
    ]);
  });

  it('note: trimmed, 500 pass, 501 are too_big, blank is null', () => {
    expect(passes(usageCreateSchema, { product_id: POMADE, note: text(500) })).toBe(true);
    expect(issuesOf(usageCreateSchema, { product_id: POMADE, note: text(501) })).toMatchObject([
      { code: 'too_big', maximum: 500, path: ['note'] },
    ]);
    expect(usageCreateSchema.parse({ product_id: POMADE, note: '   ' }).note).toBeNull();
    expect(usageCreateSchema.parse({ product_id: POMADE, note: ' box ' }).note).toBe('box');
  });
});

describe('adjustmentCreateSchema (P6.STK.07)', () => {
  const body = { branch_id: B3, product_id: POMADE, reason_id: DAMAGED };

  it('quantity_delta: ±1 and ±100,000 pass, ±100,001 are refused, 0 is refused', () => {
    for (const quantity_delta of [-100_000, -1, 1, 100_000])
      expect(passes(adjustmentCreateSchema, { ...body, quantity_delta })).toBe(true);
    expect(issuesOf(adjustmentCreateSchema, { ...body, quantity_delta: -100_001 })).toMatchObject([
      { code: 'too_small', minimum: -100_000, path: ['quantity_delta'] },
    ]);
    expect(issuesOf(adjustmentCreateSchema, { ...body, quantity_delta: 100_001 })).toMatchObject([
      { code: 'too_big', maximum: 100_000, path: ['quantity_delta'] },
    ]);
    expect(issuesOf(adjustmentCreateSchema, { ...body, quantity_delta: 0 })).toMatchObject([
      { code: 'custom', path: ['quantity_delta'] },
    ]);
  });

  it('the branch, the product and the reason are required', () => {
    expect(
      issuesOf(adjustmentCreateSchema, { quantity_delta: 1 }).map((i) => i.path[0]),
    ).toStrictEqual(['branch_id', 'product_id', 'reason_id']);
  });

  it('note: 1,000 pass, 1,001 are too_big, blank is null', () => {
    expect(passes(adjustmentCreateSchema, { ...body, quantity_delta: 2, note: text(1000) })).toBe(
      true,
    );
    expect(
      issuesOf(adjustmentCreateSchema, { ...body, quantity_delta: 2, note: text(1001) }),
    ).toMatchObject([{ code: 'too_big', maximum: 1000, path: ['note'] }]);
    expect(adjustmentCreateSchema.parse({ ...body, quantity_delta: 2, note: ' ' }).note).toBeNull();
  });
});

describe('stockLevelUpdateSchema (P6.STK.02)', () => {
  it('threshold: −1 is too_small, 0 and null pass, a fraction is refused', () => {
    expect(issuesOf(stockLevelUpdateSchema, { low_stock_threshold: -1 })).toMatchObject([
      { code: 'too_small', minimum: 0, path: ['low_stock_threshold'] },
    ]);
    expect(passes(stockLevelUpdateSchema, { low_stock_threshold: 0 })).toBe(true);
    expect(passes(stockLevelUpdateSchema, { low_stock_threshold: null })).toBe(true);
    expect(passes(stockLevelUpdateSchema, { low_stock_threshold: 1.5 })).toBe(false);
  });

  it('the threshold is required (null is a value); expected_updated_at is optional and may be null', () => {
    expect(issuesOf(stockLevelUpdateSchema, {})).toMatchObject([
      { code: 'invalid_type', path: ['low_stock_threshold'] },
    ]);
    expect(
      passes(stockLevelUpdateSchema, { low_stock_threshold: 6, expected_updated_at: null }),
    ).toBe(true);
    expect(
      passes(stockLevelUpdateSchema, {
        low_stock_threshold: 6,
        expected_updated_at: '2026-10-05T10:00:00.000+06:30',
      }),
    ).toBe(true);
    expect(
      passes(stockLevelUpdateSchema, { low_stock_threshold: 6, expected_updated_at: 'yesterday' }),
    ).toBe(false);
  });
});

describe('recomputeBodySchema (P6.STK.08)', () => {
  it('an empty body, a null branch and a branch id pass; a non-id is refused', () => {
    expect(passes(recomputeBodySchema, {})).toBe(true);
    expect(passes(recomputeBodySchema, { branch_id: null })).toBe(true);
    expect(passes(recomputeBodySchema, { branch_id: B3 })).toBe(true);
    expect(passes(recomputeBodySchema, { branch_id: 'B3' })).toBe(false);
  });
});

describe('stockLevelsQuerySchema (P6.STK.01)', () => {
  it('defaults: limit 25, sort name, include_zero true', () => {
    expect(stockLevelsQuerySchema.parse({})).toMatchObject({
      limit: 25,
      sort: 'name',
      include_zero: true,
    });
  });

  it('limit: 100 passes, 101 is too_big, 0 is too_small', () => {
    expect(passes(stockLevelsQuerySchema, { limit: '100' })).toBe(true);
    expect(issuesOf(stockLevelsQuerySchema, { limit: '101' })).toMatchObject([
      { code: 'too_big', maximum: 100, path: ['limit'] },
    ]);
    expect(issuesOf(stockLevelsQuerySchema, { limit: '0' })).toMatchObject([
      { code: 'too_small', path: ['limit'] },
    ]);
  });

  it('state is repeatable, one value or a list; an unknown state is refused', () => {
    expect(stockLevelsQuerySchema.parse({ state: 'low' }).state).toStrictEqual(['low']);
    expect(stockLevelsQuerySchema.parse({ state: ['negative', 'low'] }).state).toStrictEqual([
      'negative',
      'low',
    ]);
    expect(passes(stockLevelsQuerySchema, { state: 'empty' })).toBe(false);
  });

  it('include_zero=false, sellable, q trimmed, sort quantity | state', () => {
    const query = stockLevelsQuerySchema.parse({
      include_zero: 'false',
      sellable: 'true',
      q: ' hc-blk ',
      sort: 'state',
      branch_id: B3,
    });
    expect(query).toMatchObject({
      include_zero: false,
      sellable: true,
      q: 'hc-blk',
      sort: 'state',
      branch_id: B3,
    });
    expect(passes(stockLevelsQuerySchema, { sort: 'quantity' })).toBe(true);
    expect(passes(stockLevelsQuerySchema, { sort: 'price' })).toBe(false);
  });
});

describe('stockMovementsQuerySchema (P6.STK.03)', () => {
  it('type is repeatable 1 – 8 as numbers; 9 and 0 are refused', () => {
    expect(stockMovementsQuerySchema.parse({ type: '6' }).type).toStrictEqual([6]);
    expect(stockMovementsQuerySchema.parse({ type: ['6', '8'] }).type).toStrictEqual([6, 8]);
    expect(passes(stockMovementsQuerySchema, { type: '9' })).toBe(false);
    expect(passes(stockMovementsQuerySchema, { type: '0' })).toBe(false);
  });

  it('to before from is end_before_start on to; the same day and a missing end pass', () => {
    expect(
      issuesOf(stockMovementsQuerySchema, { from: '2026-10-05', to: '2026-10-04' }),
    ).toMatchObject([{ code: 'custom', message: 'code:end_before_start', path: ['to'] }]);
    expect(passes(stockMovementsQuerySchema, { from: '2026-10-05', to: '2026-10-05' })).toBe(true);
    expect(passes(stockMovementsQuerySchema, { from: '2026-10-05' })).toBe(true);
  });

  it('sort defaults to -occurred_at; limit 100 / 101', () => {
    expect(stockMovementsQuerySchema.parse({}).sort).toBe('-occurred_at');
    expect(passes(stockMovementsQuerySchema, { sort: 'occurred_at' })).toBe(true);
    expect(passes(stockMovementsQuerySchema, { limit: '100' })).toBe(true);
    expect(passes(stockMovementsQuerySchema, { limit: '101' })).toBe(false);
  });
});

describe('ownUsagesQuerySchema (P6.STK.06)', () => {
  it('both dates are optional; to before from is refused on to', () => {
    expect(passes(ownUsagesQuerySchema, {})).toBe(true);
    expect(issuesOf(ownUsagesQuerySchema, { from: '2026-09-06', to: '2026-09-05' })).toMatchObject([
      { message: 'code:end_before_start', path: ['to'] },
    ]);
  });
});

describe('productPickerQuerySchema (P6.PRD.02)', () => {
  it('branch_id and purpose are required; limit defaults to 100', () => {
    expect(issuesOf(productPickerQuerySchema, {}).map((issue) => issue.path[0])).toStrictEqual([
      'branch_id',
      'purpose',
    ]);
    expect(productPickerQuerySchema.parse({ branch_id: B3, purpose: 'usage' }).limit).toBe(100);
  });

  it('the six purposes pass, another is refused', () => {
    for (const purpose of ['sale', 'usage', 'purchase', 'transfer', 'adjust', 'count'])
      expect(passes(productPickerQuerySchema, { branch_id: B3, purpose })).toBe(true);
    expect(passes(productPickerQuerySchema, { branch_id: B3, purpose: 'refund' })).toBe(false);
  });

  it('limit: 200 passes, 201 is too_big', () => {
    expect(passes(productPickerQuerySchema, { branch_id: B3, purpose: 'sale', limit: '200' })).toBe(
      true,
    );
    expect(
      issuesOf(productPickerQuerySchema, { branch_id: B3, purpose: 'sale', limit: '201' }),
    ).toMatchObject([{ code: 'too_big', maximum: 200, path: ['limit'] }]);
  });
});
