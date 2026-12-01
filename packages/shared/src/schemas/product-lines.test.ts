import { describe, expect, it } from 'vitest';

import {
  PRODUCT_LINE_QUANTITY_MAX,
  productItemCreateSchema,
  productSaleCreateSchema,
  saleCancelSchema,
  saleItemUpdateSchema,
  saleLineCreateSchema,
} from './sales.js';

// add-product-lines task 1.5 — the request schemas of P4.SAL.03 / 04 / 05 / 11 (design D5 / D6 / D8 ·
// owner PL11 = A: a product line holds 1 … 100,000 · API-ERR-03). Each bound is tested at, below and above.
const B3 = '3f9a2c1e-5b7d-4e8f-9a0b-1c2d3e4f5a6b';
const POMADE = '7c8d9e0f-1a2b-4c3d-8e4f-5a6b7c8d9e0f';
const HAIRCUT = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';

const issueOf = (result: { success: boolean; error?: { issues: { code: string }[] } }) =>
  result.error?.issues[0]?.code;

describe('PRODUCT_LINE_QUANTITY_MAX', () => {
  it('is 100,000 (owner PL11 = A)', () => {
    expect(PRODUCT_LINE_QUANTITY_MAX).toBe(100_000);
  });
});

describe('productItemCreateSchema — line type 2 (P4.SAL.04)', () => {
  it('product_id alone → quantity 1', () => {
    expect(productItemCreateSchema.parse({ line_type: 2, product_id: POMADE })).toStrictEqual({
      line_type: 2,
      product_id: POMADE,
      quantity: 1,
    });
  });

  it.each([1, 2, 99_999, 100_000])('quantity %i is accepted', (quantity) => {
    expect(
      productItemCreateSchema.parse({ line_type: 2, product_id: POMADE, quantity }).quantity,
    ).toBe(quantity);
  });

  it.each([
    [0, 'too_small'],
    [-1, 'too_small'],
    [100_001, 'too_big'],
    [1.5, 'invalid_type'],
    ['2', 'invalid_type'],
    [null, 'invalid_type'],
  ])('quantity %j is refused as %s', (quantity, code) => {
    expect(
      issueOf(productItemCreateSchema.safeParse({ line_type: 2, product_id: POMADE, quantity })),
    ).toBe(code);
  });

  it('product_id is required and must be a UUID', () => {
    expect(productItemCreateSchema.safeParse({ line_type: 2 }).success).toBe(false);
    expect(productItemCreateSchema.safeParse({ line_type: 2, product_id: 'pomade' }).success).toBe(
      false,
    );
  });

  it('a client price, total or service member is dropped — the server prices the line (P4-RULE-05)', () => {
    expect(
      productItemCreateSchema.parse({
        line_type: 2,
        product_id: POMADE,
        quantity: 2,
        unit_price_amount: 1,
        list_price_amount: 1,
        service_id: HAIRCUT,
      }),
    ).toStrictEqual({ line_type: 2, product_id: POMADE, quantity: 2 });
  });
});

describe('saleLineCreateSchema — either line type', () => {
  it('routes line_type 1 to the service line and 2 to the product line', () => {
    expect(saleLineCreateSchema.parse({ line_type: 1, service_id: HAIRCUT })).toMatchObject({
      line_type: 1,
      service_id: HAIRCUT,
    });
    expect(saleLineCreateSchema.parse({ line_type: 2, product_id: POMADE })).toMatchObject({
      line_type: 2,
      quantity: 1,
    });
  });

  it('refuses a transport line and an unknown line type', () => {
    expect(saleLineCreateSchema.safeParse({ line_type: 3 }).success).toBe(false);
    expect(saleLineCreateSchema.safeParse({ line_type: 9, product_id: POMADE }).success).toBe(
      false,
    );
  });
});

describe('saleItemUpdateSchema — P4.SAL.05 quantity', () => {
  it.each([1, 3, 100_000])('quantity %i is accepted', (quantity) => {
    expect(saleItemUpdateSchema.parse({ quantity })).toStrictEqual({ quantity });
  });

  it.each([
    [0, 'too_small'],
    [100_001, 'too_big'],
    [2.5, 'invalid_type'],
  ])('quantity %j is refused as %s', (quantity, code) => {
    expect(issueOf(saleItemUpdateSchema.safeParse({ quantity }))).toBe(code);
  });

  it('an empty body is refused — exactly one member is required', () => {
    expect(issueOf(saleItemUpdateSchema.safeParse({}))).toBe('invalid_type');
  });
});

describe('productSaleCreateSchema — P4.SAL.03', () => {
  it('branch_id alone is an empty product-only sale (reading 9)', () => {
    expect(productSaleCreateSchema.parse({ branch_id: B3 })).toStrictEqual({ branch_id: B3 });
    expect(productSaleCreateSchema.parse({ branch_id: B3, items: [] }).items).toStrictEqual([]);
  });

  it('an item defaults to quantity 1 and keeps its bounds', () => {
    expect(
      productSaleCreateSchema.parse({ branch_id: B3, items: [{ product_id: POMADE }] }).items,
    ).toStrictEqual([{ product_id: POMADE, quantity: 1 }]);
    expect(
      productSaleCreateSchema.safeParse({
        branch_id: B3,
        items: [{ product_id: POMADE, quantity: 100_001 }],
      }).success,
    ).toBe(false);
    expect(
      productSaleCreateSchema.safeParse({
        branch_id: B3,
        items: [{ product_id: POMADE, quantity: 0 }],
      }).success,
    ).toBe(false);
  });

  it('has no limit on the number of items (the OpenAPI schema has no maxItems)', () => {
    const items = Array.from({ length: 500 }, () => ({ product_id: POMADE }));
    expect(productSaleCreateSchema.parse({ branch_id: B3, items }).items).toHaveLength(500);
  });

  it('branch_id is required and a UUID', () => {
    expect(productSaleCreateSchema.safeParse({}).success).toBe(false);
    expect(productSaleCreateSchema.safeParse({ branch_id: 'B3' }).success).toBe(false);
  });
});

describe('saleCancelSchema — P4.SAL.11', () => {
  it('trims the reason', () => {
    expect(saleCancelSchema.parse({ reason: '  Customer left  ' })).toStrictEqual({
      reason: 'Customer left',
    });
  });

  it('1,000 characters pass and 1,001 are too_big', () => {
    expect(saleCancelSchema.parse({ reason: 'a'.repeat(1000) }).reason).toHaveLength(1000);
    expect(issueOf(saleCancelSchema.safeParse({ reason: 'a'.repeat(1001) }))).toBe('too_big');
  });

  it('a blank reason parses — the service answers 400 reason_required (design D8)', () => {
    expect(saleCancelSchema.parse({ reason: '   ' })).toStrictEqual({ reason: '' });
  });

  it('a missing reason is refused', () => {
    expect(issueOf(saleCancelSchema.safeParse({}))).toBe('invalid_type');
  });
});
