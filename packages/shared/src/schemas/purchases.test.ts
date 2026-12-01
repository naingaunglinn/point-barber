import { describe, expect, it } from 'vitest';
import type { z } from 'zod';

import {
  PurchaseLimits,
  purchaseCancelSchema,
  purchaseCreateSchema,
  purchaseItemsReplaceSchema,
  purchaseListQuerySchema,
  purchasePostSchema,
  purchaseUpdateSchema,
} from './purchases.js';

// add-purchases task 1.4 — the bounds of Part 6 §14 (design D4 · D14 · reading 7): quantity 0 / 1 / 100,000 /
// 100,001, unit cost −1 / 0 / the wire's largest whole number / one more, invoice 100 / 101, notes 2,000 / 2,001,
// the cancel reason, empty `items`, `to` before `from` and the wire limit of a line total. A failed bound is the
// Zod issue at the member (API-ERR-03).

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

const B3 = '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e72';
const SHAMPOO = '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e73';
const AT = '2026-10-05T08:30:00+06:30';

const line = (over: Record<string, unknown> = {}) => ({
  branch_id: B3,
  product_id: SHAMPOO,
  quantity: 8,
  unit_cost_amount: 5_000,
  ...over,
});
const create = (over: Record<string, unknown> = {}) => ({
  purchased_at: AT,
  items: [line()],
  ...over,
});

describe('purchaseCreateSchema (P6.PUR.02)', () => {
  it('quantity: 1 and 100,000 pass; 0 and 100,001 are refused at items[0].quantity', () => {
    for (const quantity of [1, 100_000])
      expect(passes(purchaseCreateSchema, create({ items: [line({ quantity })] }))).toBe(true);
    expect(
      issuesOf(purchaseCreateSchema, create({ items: [line({ quantity: 0 })] })),
    ).toMatchObject([{ code: 'too_small', path: ['items', 0, 'quantity'] }]);
    expect(
      issuesOf(purchaseCreateSchema, create({ items: [line({ quantity: 100_001 })] })),
    ).toMatchObject([{ code: 'too_big', path: ['items', 0, 'quantity'] }]);
    expect(PurchaseLimits.QUANTITY_MAX).toBe(100_000);
  });

  it('unit cost: 0 (a free sample) passes; -1 is refused at items[0].unit_cost_amount', () => {
    expect(passes(purchaseCreateSchema, create({ items: [line({ unit_cost_amount: 0 })] }))).toBe(
      true,
    );
    expect(
      issuesOf(purchaseCreateSchema, create({ items: [line({ unit_cost_amount: -1 })] })),
    ).toMatchObject([{ code: 'too_small', path: ['items', 0, 'unit_cost_amount'] }]);
  });

  it('a fraction is not a whole number of kyats or pieces', () => {
    expect(
      passes(purchaseCreateSchema, create({ items: [line({ unit_cost_amount: 10.5 })] })),
    ).toBe(false);
    expect(passes(purchaseCreateSchema, create({ items: [line({ quantity: 1.5 })] }))).toBe(false);
  });

  it('the wire limit: a line total and a purchase total above 9,007,199,254,740,991 are refused', () => {
    const max = Number.MAX_SAFE_INTEGER;
    expect(
      passes(
        purchaseCreateSchema,
        create({ items: [line({ quantity: 1, unit_cost_amount: max })] }),
      ),
    ).toBe(true);
    expect(
      issuesOf(
        purchaseCreateSchema,
        create({ items: [line({ quantity: 2, unit_cost_amount: max })] }),
      ),
    ).toMatchObject([{ path: ['items', 0, 'unit_cost_amount'] }]);
    const two = [line({ quantity: 1, unit_cost_amount: max }), line({ quantity: 1 })];
    expect(issuesOf(purchaseCreateSchema, create({ items: two }))).toMatchObject([
      { path: ['items', 1, 'unit_cost_amount'] },
    ]);
  });

  it('items: an empty list is refused at items; the id of a line is optional', () => {
    expect(issuesOf(purchaseCreateSchema, create({ items: [] }))).toMatchObject([
      { code: 'too_small', path: ['items'] },
    ]);
    expect(passes(purchaseCreateSchema, create({ items: [line({ id: null })] }))).toBe(true);
  });

  it('invoice reference: 100 passes, 101 is refused; blank becomes null', () => {
    expect(passes(purchaseCreateSchema, create({ invoice_reference: text(100) }))).toBe(true);
    expect(issuesOf(purchaseCreateSchema, create({ invoice_reference: text(101) }))).toMatchObject([
      { code: 'too_big', path: ['invoice_reference'] },
    ]);
    expect(purchaseCreateSchema.parse(create({ invoice_reference: '  ' })).invoice_reference).toBe(
      null,
    );
  });

  it('notes: 2,000 pass, 2,001 are refused; blank becomes null', () => {
    expect(passes(purchaseCreateSchema, create({ notes: text(2_000) }))).toBe(true);
    expect(issuesOf(purchaseCreateSchema, create({ notes: text(2_001) }))).toMatchObject([
      { code: 'too_big', path: ['notes'] },
    ]);
    expect(purchaseCreateSchema.parse(create({ notes: '' })).notes).toBe(null);
  });

  it('purchased_at needs an offset; the supplier is optional and may be null', () => {
    expect(passes(purchaseCreateSchema, create({ purchased_at: '2026-10-05T08:30:00' }))).toBe(
      false,
    );
    expect(passes(purchaseCreateSchema, create({ supplier_id: null }))).toBe(true);
    expect(passes(purchaseCreateSchema, create({ supplier_id: 'shwe' }))).toBe(false);
  });
});

describe('purchaseUpdateSchema (P6.PUR.04)', () => {
  it('expected_updated_at is required', () => {
    expect(issuesOf(purchaseUpdateSchema, { notes: 'x' })).toMatchObject([
      { path: ['expected_updated_at'] },
    ]);
    expect(passes(purchaseUpdateSchema, { expected_updated_at: AT })).toBe(true);
  });

  it('the four header members are optional and bounded', () => {
    expect(
      passes(purchaseUpdateSchema, { expected_updated_at: AT, invoice_reference: text(101) }),
    ).toBe(false);
    expect(passes(purchaseUpdateSchema, { expected_updated_at: AT, notes: text(2_001) })).toBe(
      false,
    );
    expect(passes(purchaseUpdateSchema, { expected_updated_at: AT, supplier_id: null })).toBe(true);
  });
});

describe('purchaseItemsReplaceSchema (P6.PUR.05)', () => {
  it('needs at least one line and expected_updated_at', () => {
    expect(passes(purchaseItemsReplaceSchema, { items: [], expected_updated_at: AT })).toBe(false);
    expect(passes(purchaseItemsReplaceSchema, { items: [line()] })).toBe(false);
    expect(passes(purchaseItemsReplaceSchema, { items: [line()], expected_updated_at: AT })).toBe(
      true,
    );
  });
});

describe('purchasePostSchema (P6.PUR.07)', () => {
  it('needs both the reviewed total and the reviewed version', () => {
    expect(
      passes(purchasePostSchema, { expected_total_amount: 85_000, expected_updated_at: AT }),
    ).toBe(true);
    expect(passes(purchasePostSchema, { expected_total_amount: 85_000 })).toBe(false);
    expect(passes(purchasePostSchema, { expected_updated_at: AT })).toBe(false);
    expect(passes(purchasePostSchema, { expected_total_amount: -1, expected_updated_at: AT })).toBe(
      false,
    );
  });
});

describe('purchaseCancelSchema (P6.PUR.08)', () => {
  it('the reason is trimmed: 1,000 characters pass, 1,001 are refused, blank stays "" for the service', () => {
    expect(purchaseCancelSchema.parse({ reason: '  Entered twice ' }).reason).toBe('Entered twice');
    expect(passes(purchaseCancelSchema, { reason: text(1_000) })).toBe(true);
    expect(issuesOf(purchaseCancelSchema, { reason: text(1_001) })).toMatchObject([
      { code: 'too_big', path: ['reason'] },
    ]);
    expect(purchaseCancelSchema.parse({ reason: '   ' }).reason).toBe('');
  });
});

describe('purchaseListQuerySchema (P6.PUR.01)', () => {
  it('defaults: limit 25 and the sort -purchased_at', () => {
    const query = purchaseListQuerySchema.parse({});
    expect([query.limit, query.sort]).toStrictEqual([25, '-purchased_at']);
  });

  it('status is repeatable and 0 – 2; post_requested is a boolean word', () => {
    expect(purchaseListQuerySchema.parse({ status: ['1', '2'] }).status).toStrictEqual([1, 2]);
    expect(purchaseListQuerySchema.parse({ status: '0' }).status).toStrictEqual([0]);
    expect(passes(purchaseListQuerySchema, { status: '3' })).toBe(false);
    expect(purchaseListQuerySchema.parse({ post_requested: 'true' }).post_requested).toBe(true);
  });

  it('`to` before `from` is refused at `to`; the same day passes', () => {
    expect(passes(purchaseListQuerySchema, { from: '2026-09-30', to: '2026-09-30' })).toBe(true);
    expect(
      issuesOf(purchaseListQuerySchema, { from: '2026-09-30', to: '2026-09-29' }),
    ).toMatchObject([{ path: ['to'] }]);
  });

  it('limit 100 passes, 101 is refused; q has at most 100 characters', () => {
    expect(passes(purchaseListQuerySchema, { limit: '100' })).toBe(true);
    expect(passes(purchaseListQuerySchema, { limit: '101' })).toBe(false);
    expect(passes(purchaseListQuerySchema, { q: text(101) })).toBe(false);
  });
});
