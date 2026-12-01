import { describe, expect, it } from 'vitest';
import type { z } from 'zod';

import {
  myTransfersQuerySchema,
  transferCancelSchema,
  transferCreateSchema,
  transferItemsReplaceSchema,
  transferListQuerySchema,
  transferReceiveSchema,
  transferSendSchema,
  transferUpdateSchema,
} from './transfers.js';

// add-stock-transfers task 1.4 — the bounds of Part 6 §14 (design D4 · D5 · D13): quantity_sent 0 / 1 / 100,000 /
// 100,001, quantity_received −1 / 0 / 100,000 / 100,001, notes 2,000 / 2,001, reasons 500 / 501 and 1,000 / 1,001,
// an empty `items`, the receiver shape and the list queries. A failed bound is the Zod issue at the member.

const ID = '01939f5e-0000-7000-8000-000000000001';
const ID2 = '01939f5e-0000-7000-8000-000000000002';
const AT = '2026-10-05T10:00:00+06:30';
const item = (quantity: number) => ({ product_id: ID, quantity_sent: quantity });
const create = (over: Record<string, unknown> = {}) => ({
  from_branch_id: ID,
  to_branch_id: ID2,
  receiver_type: 2,
  items: [item(5)],
  ...over,
});

/** The `field:code` of every issue a body fails with. */
function issues(schema: z.ZodType, body: unknown): string[] {
  const result = schema.safeParse(body);
  return result.success
    ? []
    : result.error.issues.map((issue) => `${issue.path.join('.')}:${issue.code}`);
}

describe('transferCreateSchema', () => {
  it.each([
    [0, ['items.0.quantity_sent:too_small']],
    [1, []],
    [100_000, []],
    [100_001, ['items.0.quantity_sent:too_big']],
  ])('quantity_sent %i', (quantity, expected) => {
    expect(issues(transferCreateSchema, create({ items: [item(quantity)] }))).toStrictEqual(
      expected,
    );
  });

  it('refuses an empty items list', () => {
    expect(issues(transferCreateSchema, create({ items: [] }))).toStrictEqual(['items:too_small']);
  });

  it.each([
    [2_000, true],
    [2_001, false],
  ])('notes of %i characters', (length, ok) => {
    const result = transferCreateSchema.safeParse(create({ notes: 'a'.repeat(length) }));
    expect(result.success).toBe(ok);
  });

  it('stores blank notes as null and trims', () => {
    expect(transferCreateSchema.parse(create({ notes: '   ' })).notes).toBeNull();
    expect(transferCreateSchema.parse(create({ notes: ' For the weekend ' })).notes).toBe(
      'For the weekend',
    );
  });

  it('the receiver shape: type 1 needs the employee, type 2 carries none', () => {
    expect(issues(transferCreateSchema, create({ receiver_type: 1 }))).toStrictEqual([
      'receiver_employee_id:custom',
    ]);
    expect(
      issues(transferCreateSchema, create({ receiver_type: 1, receiver_employee_id: ID })),
    ).toStrictEqual([]);
    expect(
      issues(transferCreateSchema, create({ receiver_type: 2, receiver_employee_id: ID })),
    ).toStrictEqual(['receiver_employee_id:custom']);
    expect(
      issues(transferCreateSchema, create({ receiver_type: 2, receiver_employee_id: null })),
    ).toStrictEqual([]);
    expect(issues(transferCreateSchema, create({ receiver_type: 3 }))).toHaveLength(1);
  });
});

describe('transferUpdateSchema', () => {
  it('needs expected_updated_at', () => {
    expect(issues(transferUpdateSchema, { notes: 'x' })).toStrictEqual([
      'expected_updated_at:invalid_type',
    ]);
    expect(issues(transferUpdateSchema, { notes: 'x', expected_updated_at: AT })).toStrictEqual([]);
  });

  it('type 2 with a name is refused at once; type 1 alone is judged on the merged row', () => {
    const base = { expected_updated_at: AT };
    expect(
      issues(transferUpdateSchema, { ...base, receiver_type: 2, receiver_employee_id: ID }),
    ).toStrictEqual(['receiver_employee_id:custom']);
    expect(issues(transferUpdateSchema, { ...base, receiver_type: 1 })).toStrictEqual([]);
  });
});

describe('transferItemsReplaceSchema', () => {
  it('needs a line and the token; a line may carry its id', () => {
    expect(
      issues(transferItemsReplaceSchema, { items: [], expected_updated_at: AT }),
    ).toStrictEqual(['items:too_small']);
    expect(
      issues(transferItemsReplaceSchema, {
        items: [{ id: ID2, ...item(4) }],
        expected_updated_at: AT,
      }),
    ).toStrictEqual([]);
    expect(issues(transferItemsReplaceSchema, { items: [item(4)] })).toStrictEqual([
      'expected_updated_at:invalid_type',
    ]);
  });
});

describe('transferSendSchema and transferCancelSchema', () => {
  it('send needs expected_updated_at', () => {
    expect(issues(transferSendSchema, {})).toStrictEqual(['expected_updated_at:invalid_type']);
    expect(issues(transferSendSchema, { expected_updated_at: AT })).toStrictEqual([]);
  });

  it.each([
    [1_000, true],
    [1_001, false],
  ])('cancel reason of %i characters', (length, ok) => {
    expect(transferCancelSchema.safeParse({ reason: 'a'.repeat(length) }).success).toBe(ok);
  });

  it('cancel trims the reason (a blank one is the service’s reason_required)', () => {
    expect(transferCancelSchema.parse({ reason: '  Wrong branch ' }).reason).toBe('Wrong branch');
    expect(transferCancelSchema.parse({ reason: '  ' }).reason).toBe('');
    expect(issues(transferCancelSchema, {})).toStrictEqual(['reason:invalid_type']);
  });
});

describe('transferReceiveSchema', () => {
  const line = (quantity: number, reason?: string) => ({
    items: [{ item_id: ID, quantity_received: quantity, difference_reason: reason }],
  });

  it.each([
    [-1, ['items.0.quantity_received:too_small']],
    [0, []],
    [100_000, []],
    [100_001, ['items.0.quantity_received:too_big']],
  ])('quantity_received %i', (quantity, expected) => {
    expect(issues(transferReceiveSchema, line(quantity))).toStrictEqual(expected);
  });

  it.each([
    [500, true],
    [501, false],
  ])('difference_reason of %i characters', (length, ok) => {
    expect(transferReceiveSchema.safeParse(line(4, 'a'.repeat(length))).success).toBe(ok);
  });

  it('a blank reason is null; an empty items list is refused', () => {
    expect(transferReceiveSchema.parse(line(5, '  ')).items[0]?.difference_reason).toBeNull();
    expect(issues(transferReceiveSchema, { items: [] })).toStrictEqual(['items:too_small']);
  });
});

describe('the list queries', () => {
  it('status is repeatable and optional, direction defaults to any, limit to 25', () => {
    const query = transferListQuerySchema.parse({ status: ['2', '3'] });
    expect(query).toMatchObject({ status: [2, 3], direction: 'any', limit: 25 });
    expect(transferListQuerySchema.parse({}).status).toBeUndefined();
    expect(transferListQuerySchema.parse({ status: '0' }).status).toStrictEqual([0]);
  });

  it('refuses a status outside 0 – 3, a flag outside the list, limit 101 and `to` before `from`', () => {
    expect(transferListQuerySchema.safeParse({ status: '4' }).success).toBe(false);
    expect(transferListQuerySchema.safeParse({ flag: 'late' }).success).toBe(false);
    expect(transferListQuerySchema.safeParse({ limit: '101' }).success).toBe(false);
    const range = transferListQuerySchema.safeParse({ from: '2026-10-05', to: '2026-10-04' });
    expect(
      range.success ? [] : range.error.issues.map((i) => `${i.path.join('.')}:${i.message}`),
    ).toStrictEqual(['to:code:end_before_start']);
  });

  it('my transfers: status optional, repeatable', () => {
    expect(myTransfersQuerySchema.parse({}).status).toBeUndefined();
    expect(myTransfersQuerySchema.parse({ status: ['1', '2'] }).status).toStrictEqual([1, 2]);
  });
});
