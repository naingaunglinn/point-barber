import { describe, expect, it } from 'vitest';
import type { z } from 'zod';

import {
  REFUND_LIST_LIMIT_DEFAULT,
  REFUND_LIST_LIMIT_MAX,
  REFUND_REASON_MAX,
  REFUND_REFERENCE_MAX,
  SALE_REFUNDS_READ_MAX,
} from '../constants/refunds.js';
import { LIST_LIMIT_DEFAULT, LIST_LIMIT_MAX } from './list-query.js';
import { refundCreateSchema as create, refundListQuerySchema as listQuery } from './refunds.js';

// add-refunds task 1.4 — "Kind 1 refunds lines", "A manual overpayment return" and the list query at
// each bound (API-ERR-03 · CG-API-03). A failed bound is the Zod issue name.

/** The issues of a refused value as `<path>:<code>`. */
function fails(schema: z.ZodType, value: unknown): string[] {
  const result = schema.safeParse(value);
  if (result.success) throw new Error(`expected a failure for ${JSON.stringify(value)}`);
  return result.error.issues.map(({ code, path }) => `${path.join('.')}:${code}`);
}

const SALE = '0199b2a4-6c00-7000-8000-000000000001';
const METHOD = '0199b2a4-6c00-7000-8000-000000000002';
const LINE_A = '0199b2a4-6c00-7000-8000-0000000000a1';
const LINE_B = '0199b2a4-6c00-7000-8000-0000000000a2';
const kind1 = { sale_id: SALE, kind: 1, payment_method_id: METHOD, reason: 'Unhappy' };
const kind2 = { ...kind1, kind: 2, external_reference: 'KBZ0001234569' };
const item = { sale_item_id: LINE_A, amount: 3_000 };

describe('the constants and their sources', () => {
  it('state the limits of the contract', () => {
    expect(REFUND_REASON_MAX).toBe(1_000);
    expect(REFUND_REFERENCE_MAX).toBe(100);
    expect(SALE_REFUNDS_READ_MAX).toBe(500);
    expect([REFUND_LIST_LIMIT_DEFAULT, REFUND_LIST_LIMIT_MAX]).toStrictEqual([
      LIST_LIMIT_DEFAULT,
      LIST_LIMIT_MAX,
    ]);
  });
});

describe('refundCreateSchema, kind 1', () => {
  it('accepts one item and defaults quantity 1 and back_to_stock true', () => {
    const body = create.parse({ ...kind1, items: [item] });
    expect(body).toMatchObject({
      kind: 1,
      items: [{ sale_item_id: LINE_A, quantity: 1, amount: 3_000, back_to_stock: true }],
    });
  });

  it('refuses no items and an empty list at items as too_small', () => {
    expect(fails(create, kind1)).toStrictEqual(['items:too_small']);
    expect(fails(create, { ...kind1, items: [] })).toStrictEqual(['items:too_small']);
  });

  it('refuses two items of one line at items', () => {
    expect(fails(create, { ...kind1, items: [item, item] })).toStrictEqual(['items:custom']);
    expect(
      create.safeParse({ ...kind1, items: [item, { ...item, sale_item_id: LINE_B }] }).success,
    ).toBe(true);
  });

  it('accepts quantity 0 (price-only) and refuses -1 and 1.5', () => {
    expect(create.safeParse({ ...kind1, items: [{ ...item, quantity: 0 }] }).success).toBe(true);
    expect(fails(create, { ...kind1, items: [{ ...item, quantity: -1 }] })).toStrictEqual([
      'items.0.quantity:too_small',
    ]);
    expect(fails(create, { ...kind1, items: [{ ...item, quantity: 1.5 }] })).toStrictEqual([
      'items.0.quantity:invalid_type',
    ]);
  });

  it('refuses an amount of 0 and of 1.5', () => {
    expect(fails(create, { ...kind1, items: [{ ...item, amount: 0 }] })).toStrictEqual([
      'items.0.amount:too_small',
    ]);
    expect(fails(create, { ...kind1, items: [{ ...item, amount: 1.5 }] })).toStrictEqual([
      'items.0.amount:invalid_type',
    ]);
  });

  it('drops a sent amount: the server sums the items', () => {
    const body = create.parse({ ...kind1, items: [item], amount: 9_000 });
    expect(body).not.toHaveProperty('amount');
  });
});

describe('refundCreateSchema, kind 2', () => {
  it('accepts an amount with no items', () => {
    expect(create.parse({ ...kind2, amount: 10_000 })).toMatchObject({ kind: 2, amount: 10_000 });
  });

  it('refuses a missing amount at amount and items at items', () => {
    expect(fails(create, kind2)).toStrictEqual(['amount:invalid_type']);
    expect(fails(create, { ...kind2, items: [item] })).toStrictEqual([
      'amount:invalid_type',
      'items:custom',
    ]);
    expect(fails(create, { ...kind2, amount: 10_000, items: [item] })).toStrictEqual([
      'items:custom',
    ]);
  });

  it('refuses an amount of 0 and of 1.5', () => {
    expect(fails(create, { ...kind2, amount: 0 })).toStrictEqual(['amount:too_small']);
    expect(fails(create, { ...kind2, amount: 1.5 })).toStrictEqual(['amount:invalid_type']);
  });
});

describe('reason and reference', () => {
  const ok = { ...kind1, items: [item] };

  it('lets a blank reason through for the service (400 reason_required) and bounds 1,000', () => {
    expect(create.safeParse({ ...ok, reason: '' }).success).toBe(true);
    expect(create.safeParse({ ...ok, reason: '   ' }).success).toBe(true);
    expect(create.safeParse({ ...ok, reason: 'x'.repeat(1_000) }).success).toBe(true);
    expect(fails(create, { ...ok, reason: 'x'.repeat(1_001) })).toStrictEqual(['reason:too_big']);
  });

  it('bounds the reference at 100 and stores a blank one as null', () => {
    expect(create.safeParse({ ...ok, external_reference: 'x'.repeat(100) }).success).toBe(true);
    expect(fails(create, { ...ok, external_reference: 'x'.repeat(101) })).toStrictEqual([
      'external_reference:too_big',
    ]);
    expect(create.parse({ ...ok, external_reference: '   ' }).external_reference).toBeNull();
    expect(create.parse(ok).external_reference).toBeNull();
  });
});

describe('refundListQuerySchema', () => {
  it('defaults the limit to 25 and refuses 101', () => {
    expect(listQuery.parse({}).limit).toBe(25);
    expect(listQuery.parse({ limit: '100' }).limit).toBe(100);
    expect(fails(listQuery, { limit: '101' })).toStrictEqual(['limit:too_big']);
  });

  it('reads the filters, kind as a code', () => {
    const query = listQuery.parse({ kind: '1', from: '2026-10-05', to: '2026-10-05', q: 'b3-rf' });
    expect(query).toMatchObject({ kind: 1, from: '2026-10-05', to: '2026-10-05', q: 'b3-rf' });
    expect(fails(listQuery, { kind: '3' })).toStrictEqual(['kind:invalid_value']);
    expect(fails(listQuery, { from: '2026-10-06', to: '2026-10-05' })).toStrictEqual([
      'from:custom',
    ]);
  });
});
