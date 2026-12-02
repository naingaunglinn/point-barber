import { describe, expect, it } from 'vitest';
import type { z } from 'zod';

import {
  countCancelSchema,
  countCreateSchema,
  countItemAddSchema,
  countItemsUpdateSchema,
  countListQuerySchema,
  countPostSchema,
  countReviewQuerySchema,
  countReviewSchema,
  stockCountListItemSchema,
  stockCountSchema,
} from './counts.js';

// add-stock-counts task 1.4 — the bounds of Part 6 §14 (design D5 · D6 · D7 · D9 · D10): notes 2,000 / 2,001,
// note 500 / 501, counted_quantity −1 / 0 / 100,000 / 100,001, an empty `items`, the reason 1,000 / 1,001, the
// omitted-versus-null members of a line, the list and review queries and the response shapes.

const ID = '01939f5e-0000-7000-8000-000000000001';
const ID2 = '01939f5e-0000-7000-8000-000000000002';
const AT = '2026-10-05T10:00:00+06:30';
const line = (counted: number | null, over: Record<string, unknown> = {}) => ({
  item_id: ID,
  counted_quantity: counted,
  ...over,
});

/** The `field:code` of every issue a body fails with. */
function issues(schema: z.ZodType, body: unknown): string[] {
  const result = schema.safeParse(body);
  return result.success
    ? []
    : result.error.issues.map((issue) => `${issue.path.join('.')}:${issue.code}`);
}

describe('countCreateSchema', () => {
  it('needs a branch; the categories and notes are optional', () => {
    expect(issues(countCreateSchema, {})).toStrictEqual(['branch_id:invalid_type']);
    expect(issues(countCreateSchema, { branch_id: ID })).toStrictEqual([]);
  });

  it('keeps a repeated category id once', () => {
    const parsed = countCreateSchema.parse({ branch_id: ID, category_ids: [ID, ID2, ID] });
    expect(parsed.category_ids).toStrictEqual([ID, ID2]);
  });

  it('keeps an empty list as the whole branch and refuses a bad id', () => {
    expect(countCreateSchema.parse({ branch_id: ID, category_ids: [] }).category_ids).toStrictEqual(
      [],
    );
    expect(issues(countCreateSchema, { branch_id: ID, category_ids: ['x'] })).toStrictEqual([
      'category_ids.0:invalid_format',
    ]);
  });

  it.each([
    [2_000, true],
    [2_001, false],
  ])('notes of %i characters', (length, ok) => {
    expect(countCreateSchema.safeParse({ branch_id: ID, notes: 'a'.repeat(length) }).success).toBe(
      ok,
    );
  });

  it('trims the notes and stores blank ones as null', () => {
    expect(countCreateSchema.parse({ branch_id: ID, notes: '   ' }).notes).toBeNull();
    expect(countCreateSchema.parse({ branch_id: ID, notes: ' Quarter end ' }).notes).toBe(
      'Quarter end',
    );
  });
});

describe('countItemsUpdateSchema', () => {
  const body = (...items: unknown[]) => ({ items });

  it.each([
    [-1, ['items.0.counted_quantity:too_small']],
    [0, []],
    [100_000, []],
    [100_001, ['items.0.counted_quantity:too_big']],
  ])('counted_quantity %i', (quantity, expected) => {
    expect(issues(countItemsUpdateSchema, body(line(quantity)))).toStrictEqual(expected);
  });

  it('accepts null (not counted) and refuses a fraction', () => {
    expect(issues(countItemsUpdateSchema, body(line(null)))).toStrictEqual([]);
    expect(issues(countItemsUpdateSchema, body(line(1.5)))).toStrictEqual([
      'items.0.counted_quantity:invalid_type',
    ]);
  });

  it('needs counted_quantity and an item_id on every line', () => {
    expect(issues(countItemsUpdateSchema, body({ item_id: ID }))).toStrictEqual([
      'items.0.counted_quantity:invalid_type',
    ]);
    expect(issues(countItemsUpdateSchema, body({ counted_quantity: 1 }))).toStrictEqual([
      'items.0.item_id:invalid_type',
    ]);
  });

  it('refuses an empty items list', () => {
    expect(issues(countItemsUpdateSchema, body())).toStrictEqual(['items:too_small']);
  });

  it.each([
    [500, true],
    [501, false],
  ])('a note of %i characters', (length, ok) => {
    const result = countItemsUpdateSchema.safeParse(body(line(1, { note: 'a'.repeat(length) })));
    expect(result.success).toBe(ok);
  });

  it('keeps an omitted reason and note apart from a null one (CN4)', () => {
    const omitted = countItemsUpdateSchema.parse(body(line(4))).items[0];
    expect(omitted).toStrictEqual({ item_id: ID, counted_quantity: 4 });
    expect('adjustment_reason_id' in (omitted ?? {})).toBe(false);
    expect('note' in (omitted ?? {})).toBe(false);

    const cleared = countItemsUpdateSchema.parse(
      body(line(4, { adjustment_reason_id: null, note: null })),
    ).items[0];
    expect(cleared).toMatchObject({ adjustment_reason_id: null, note: null });
  });

  it('trims a note and turns a blank one into a clear (null)', () => {
    expect(countItemsUpdateSchema.parse(body(line(1, { note: '  ' }))).items[0]?.note).toBeNull();
    expect(
      countItemsUpdateSchema.parse(body(line(1, { note: ' One box missing ' }))).items[0]?.note,
    ).toBe('One box missing');
  });
});

describe('countItemAddSchema', () => {
  it('needs a product; the quantity is optional, null or 0 – 100,000', () => {
    expect(issues(countItemAddSchema, {})).toStrictEqual(['product_id:invalid_type']);
    expect(issues(countItemAddSchema, { product_id: ID })).toStrictEqual([]);
    expect(issues(countItemAddSchema, { product_id: ID, counted_quantity: null })).toStrictEqual(
      [],
    );
    expect(issues(countItemAddSchema, { product_id: ID, counted_quantity: 0 })).toStrictEqual([]);
    expect(issues(countItemAddSchema, { product_id: ID, counted_quantity: 100_001 })).toStrictEqual(
      ['counted_quantity:too_big'],
    );
    expect(issues(countItemAddSchema, { product_id: ID, counted_quantity: -1 })).toStrictEqual([
      'counted_quantity:too_small',
    ]);
  });
});

describe('countPostSchema and countCancelSchema', () => {
  it('post: expected_updated_at is optional and must be a date-time', () => {
    expect(issues(countPostSchema, {})).toStrictEqual([]);
    expect(issues(countPostSchema, { expected_updated_at: AT })).toStrictEqual([]);
    expect(issues(countPostSchema, { expected_updated_at: 'yesterday' })).toHaveLength(1);
  });

  it.each([
    [1, true],
    [1_000, true],
    [1_001, false],
  ])('cancel: a reason of %i characters', (length, ok) => {
    expect(countCancelSchema.safeParse({ reason: 'a'.repeat(length) }).success).toBe(ok);
  });

  it('cancel: trims the reason; a blank one reaches the service (400 reason_required there)', () => {
    expect(countCancelSchema.parse({ reason: '  Started by mistake  ' }).reason).toBe(
      'Started by mistake',
    );
    expect(countCancelSchema.parse({ reason: '   ' }).reason).toBe('');
    expect(issues(countCancelSchema, {})).toStrictEqual(['reason:invalid_type']);
  });
});

describe('countListQuerySchema', () => {
  it('defaults: limit 25, no status, no range', () => {
    expect(countListQuerySchema.parse({})).toStrictEqual({ limit: 25 });
  });

  it.each([
    ['0', false],
    ['1', true],
    ['100', true],
    ['101', false],
  ])('limit %s', (limit, ok) => {
    expect(countListQuerySchema.safeParse({ limit }).success).toBe(ok);
  });

  it('status: one value or a list, 0 – 2 only', () => {
    expect(countListQuerySchema.parse({ status: '1' }).status).toStrictEqual([1]);
    expect(countListQuerySchema.parse({ status: ['0', '2'] }).status).toStrictEqual([0, 2]);
    expect(countListQuerySchema.safeParse({ status: '3' }).success).toBe(false);
    expect(countListQuerySchema.safeParse({ status: 'x' }).success).toBe(false);
  });

  it('the range: to before from is refused at `to` with end_before_start', () => {
    expect(countListQuerySchema.safeParse({ from: '2026-10-05', to: '2026-10-05' }).success).toBe(
      true,
    );
    const result = countListQuerySchema.safeParse({ from: '2026-10-05', to: '2026-10-04' });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toStrictEqual(['to']);
    expect(result.error?.issues[0]?.message).toContain('end_before_start');
  });

  it('refuses a branch that is not an id', () => {
    expect(countListQuerySchema.safeParse({ branch_id: 'B3' }).success).toBe(false);
  });
});

describe('countReviewQuerySchema', () => {
  it('filter: all by default; uncounted and different; nothing else', () => {
    expect(countReviewQuerySchema.parse({}).filter).toBe('all');
    expect(countReviewQuerySchema.parse({ filter: 'uncounted' }).filter).toBe('uncounted');
    expect(countReviewQuerySchema.parse({ filter: 'different' }).filter).toBe('different');
    expect(countReviewQuerySchema.safeParse({ filter: 'short' }).success).toBe(false);
  });
});

describe('the response shapes', () => {
  const product = {
    id: ID,
    name_mm: 'ပိုမိတ်',
    name_en: 'Pomade',
    sku: null,
    is_sellable: true,
    category_id: ID2,
  };
  const count = {
    id: ID,
    branch_id: ID2,
    status: 1,
    category_ids: [ID2],
    started_at: AT,
    started_by: { user_id: ID, display_name: 'Ma Hnin' },
    posted_at: null,
    posted_by: null,
    cancelled_at: null,
    notes: null,
    progress: { counted: 0, total: 1 },
    items: [
      {
        id: ID,
        product,
        counted_quantity: null,
        expected_quantity: null,
        difference_quantity: null,
        adjustment_reason: null,
        note: null,
        updated_at: AT,
      },
    ],
    updated_at: AT,
  };

  it('a blind count has null expected and difference quantities on every line', () => {
    expect(stockCountSchema.safeParse(count).success).toBe(true);
  });

  it('a status outside 0 – 2 is refused', () => {
    expect(stockCountSchema.safeParse({ ...count, status: 3 }).success).toBe(false);
  });

  it('a list item carries different_count for a POSTED count and null otherwise', () => {
    const item = {
      id: ID,
      branch_id: ID2,
      status: 2,
      started_at: AT,
      started_by: count.started_by,
      posted_at: AT,
      progress: { counted: 3, total: 3 },
      different_count: 3,
    };
    expect(stockCountListItemSchema.safeParse(item).success).toBe(true);
    expect(stockCountListItemSchema.safeParse({ ...item, different_count: null }).success).toBe(
      true,
    );
  });

  it('the review holds a null cost until add-purchases and a whole-kyat amount after', () => {
    const review = {
      count_id: ID,
      status: 1,
      items: [
        {
          item_id: ID,
          product,
          expected_quantity: 5,
          counted_quantity: 4,
          difference_quantity: -1,
          adjustment_reason: null,
          note: null,
          last_unit_cost_amount: null,
        },
      ],
      summary: {
        total: 3,
        counted: 3,
        uncounted: 0,
        different: 1,
        short_quantity: 1,
        over_quantity: 0,
        approx_cost_amount: null,
      },
    };
    expect(countReviewSchema.safeParse(review).success).toBe(true);
    const priced = {
      ...review,
      summary: { ...review.summary, approx_cost_amount: 12_000 },
    };
    expect(countReviewSchema.safeParse(priced).success).toBe(true);
    expect(
      countReviewSchema.safeParse({
        ...review,
        summary: { ...review.summary, approx_cost_amount: 1.5 },
      }).success,
    ).toBe(false);
  });
});
