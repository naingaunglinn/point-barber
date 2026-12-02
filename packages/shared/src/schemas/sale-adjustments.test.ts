import { describe, expect, it } from 'vitest';
import type { ZodType } from 'zod';

import {
  saleAdjustmentCreateSchema,
  customerCorrectionSchema,
  differenceSaleSchema,
  referenceCorrectionSchema,
} from './sale-adjustments.js';

// add-sale-adjustments task 1.4 — the four request bodies of P4.ADJ.01, P4.SAL.12, P4.SAL.13 and
// P4.PAY.07 (the refunds spec: "Each adjustment type carries exactly its own members", "An adjustment
// needs a reason and never carries an amount"; CG-API-03). A blank reason passes the schema: it is the
// service's 400 `reason_required` (API-DATA-11), not `validation`.
const PAYMENT = '3f9a2c1e-5b7d-4e8f-9a0b-1c2d3e4f5a6b';
const ITEM = '7c8d9e0f-1a2b-4c3d-8e4f-5a6b7c8d9e0f';
const METHOD = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const EMPLOYEE = '9e0f1a2b-3c4d-4e5f-8a6b-7c8d9e0f1a2b';
const REASON = 'Counter mistake';

/** The field that failed first, or null when the body parses. */
function failedField(schema: ZodType, body: unknown) {
  const result = schema.safeParse(body);
  return result.success ? null : String(result.error.issues[0]?.path[0]);
}

describe('saleAdjustmentCreateSchema — each type carries exactly its own members', () => {
  it.each([
    ['type 1', { adjustment_type: 1, payment_id: PAYMENT, new_payment_method_id: METHOD }],
    [
      'type 1 with a reference',
      {
        adjustment_type: 1,
        payment_id: PAYMENT,
        new_payment_method_id: METHOD,
        external_reference: 'KBZ0001234572',
      },
    ],
    ['type 2', { adjustment_type: 2, sale_item_id: ITEM, new_employee_id: EMPLOYEE }],
    ['type 3', { adjustment_type: 3, payment_id: PAYMENT, new_employee_id: EMPLOYEE }],
    ['type 9', { adjustment_type: 9 }],
  ])('%s with its own members parses', (_name, members) => {
    expect(saleAdjustmentCreateSchema.safeParse({ ...members, reason: REASON }).success).toBe(true);
  });

  it.each([
    [
      'type 1 without the new method',
      { adjustment_type: 1, payment_id: PAYMENT },
      'new_payment_method_id',
    ],
    [
      'type 1 without the payment',
      { adjustment_type: 1, new_payment_method_id: METHOD },
      'payment_id',
    ],
    [
      'type 2 that names a payment',
      { adjustment_type: 2, sale_item_id: ITEM, new_employee_id: EMPLOYEE, payment_id: PAYMENT },
      'payment_id',
    ],
    ['type 2 without the line', { adjustment_type: 2, new_employee_id: EMPLOYEE }, 'sale_item_id'],
    [
      'type 3 that names a line',
      { adjustment_type: 3, payment_id: PAYMENT, new_employee_id: EMPLOYEE, sale_item_id: ITEM },
      'sale_item_id',
    ],
    ['type 3 without the employee', { adjustment_type: 3, payment_id: PAYMENT }, 'new_employee_id'],
    [
      'type 9 that names an employee',
      { adjustment_type: 9, new_employee_id: EMPLOYEE },
      'new_employee_id',
    ],
    [
      'type 3 that carries a reference',
      {
        adjustment_type: 3,
        payment_id: PAYMENT,
        new_employee_id: EMPLOYEE,
        external_reference: 'x',
      },
      'external_reference',
    ],
  ])('%s is refused naming the member', (_name, members, field) => {
    expect(failedField(saleAdjustmentCreateSchema, { ...members, reason: REASON })).toBe(field);
  });

  it('an unknown member such as amount is refused (the body is a closed object)', () => {
    const body = { adjustment_type: 1, payment_id: PAYMENT, new_payment_method_id: METHOD };
    expect(
      saleAdjustmentCreateSchema.safeParse({ ...body, reason: REASON, amount: 5000 }).success,
    ).toBe(false);
  });

  it('type 4 and a non-integer type are refused naming adjustment_type', () => {
    expect(failedField(saleAdjustmentCreateSchema, { adjustment_type: 4, reason: REASON })).toBe(
      'adjustment_type',
    );
    expect(failedField(saleAdjustmentCreateSchema, { adjustment_type: '9', reason: REASON })).toBe(
      'adjustment_type',
    );
  });

  it('null members count as absent, as the OpenAPI body allows', () => {
    expect(
      saleAdjustmentCreateSchema.safeParse({
        adjustment_type: 9,
        payment_id: null,
        external_reference: null,
        reason: REASON,
      }).success,
    ).toBe(true);
  });

  it('reason: blank passes (the service answers reason_required), 1,000 passes, 1,001 fails on reason', () => {
    expect(saleAdjustmentCreateSchema.parse({ adjustment_type: 9, reason: '   ' }).reason).toBe('');
    expect(
      saleAdjustmentCreateSchema.safeParse({ adjustment_type: 9, reason: 'a'.repeat(1_000) })
        .success,
    ).toBe(true);
    expect(
      failedField(saleAdjustmentCreateSchema, { adjustment_type: 9, reason: 'a'.repeat(1_001) }),
    ).toBe('reason');
    expect(failedField(saleAdjustmentCreateSchema, { adjustment_type: 9 })).toBe('reason');
  });

  it('the reason is counted after trimming', () => {
    const reason = ` ${'a'.repeat(1_000)} `;
    expect(saleAdjustmentCreateSchema.safeParse({ adjustment_type: 9, reason }).success).toBe(true);
  });

  it('a reference of 100 characters fits, 101 does not', () => {
    const body = {
      adjustment_type: 1,
      payment_id: PAYMENT,
      new_payment_method_id: METHOD,
      reason: REASON,
    };
    expect(
      saleAdjustmentCreateSchema.safeParse({ ...body, external_reference: 'K'.repeat(100) })
        .success,
    ).toBe(true);
    expect(
      failedField(saleAdjustmentCreateSchema, { ...body, external_reference: 'K'.repeat(101) }),
    ).toBe('external_reference');
  });
});

describe('customerCorrectionSchema', () => {
  it('phone null detaches; a phone with a name attaches', () => {
    expect(customerCorrectionSchema.parse({ phone: null, reason: REASON }).phone).toBeNull();
    expect(
      customerCorrectionSchema.safeParse({ phone: '09 7712 3456', name: 'Ko Phyo', reason: REASON })
        .success,
    ).toBe(true);
  });

  it('a blank phone passes (the service answers phone_invalid); 50 characters pass, 51 fail', () => {
    expect(customerCorrectionSchema.safeParse({ phone: '', reason: REASON }).success).toBe(true);
    expect(
      customerCorrectionSchema.safeParse({ phone: '9'.repeat(50), reason: REASON }).success,
    ).toBe(true);
    expect(failedField(customerCorrectionSchema, { phone: '9'.repeat(51), reason: REASON })).toBe(
      'phone',
    );
  });

  it('name: absent or null passes, 255 pass, 256 fail', () => {
    const body = { phone: '0977123456', reason: REASON };
    expect(customerCorrectionSchema.safeParse({ ...body, name: null }).success).toBe(true);
    expect(customerCorrectionSchema.safeParse({ ...body, name: 'n'.repeat(255) }).success).toBe(
      true,
    );
    expect(failedField(customerCorrectionSchema, { ...body, name: 'n'.repeat(256) })).toBe('name');
  });

  it('phone is required (null is a value, absent is not) and so is reason', () => {
    expect(failedField(customerCorrectionSchema, { reason: REASON })).toBe('phone');
    expect(failedField(customerCorrectionSchema, { phone: null })).toBe('reason');
  });
});

describe('differenceSaleSchema', () => {
  const body = { sale_item_id: ITEM, reason: REASON };

  it('amount is whole kyats of at least 1: 0, 1.5 and -1 fail on amount, 1 parses', () => {
    expect(differenceSaleSchema.parse({ ...body, amount: 1 }).amount).toBe(1);
    for (const amount of [0, 1.5, -1])
      expect(failedField(differenceSaleSchema, { ...body, amount })).toBe('amount');
  });

  it('a sale_item_id that is not a UUID fails on sale_item_id', () => {
    expect(
      failedField(differenceSaleSchema, { ...body, sale_item_id: 'nope', amount: 3_000 }),
    ).toBe('sale_item_id');
  });

  it('a sent member the contract does not have is stripped', () => {
    expect(differenceSaleSchema.parse({ ...body, amount: 3_000, total_amount: 1 })).toStrictEqual({
      ...body,
      amount: 3_000,
    });
  });
});

describe('referenceCorrectionSchema', () => {
  it('a reference of 100 characters fits, 101 does not, blank fails on external_reference', () => {
    expect(
      referenceCorrectionSchema.safeParse({ external_reference: 'K'.repeat(100), reason: REASON })
        .success,
    ).toBe(true);
    expect(
      failedField(referenceCorrectionSchema, {
        external_reference: 'K'.repeat(101),
        reason: REASON,
      }),
    ).toBe('external_reference');
    expect(failedField(referenceCorrectionSchema, { external_reference: '', reason: REASON })).toBe(
      'external_reference',
    );
  });

  it('the reference is trimmed and the reason is required', () => {
    expect(
      referenceCorrectionSchema.parse({ external_reference: ' KBZ0001234570 ', reason: REASON })
        .external_reference,
    ).toBe('KBZ0001234570');
    expect(failedField(referenceCorrectionSchema, { external_reference: 'KBZ0001234570' })).toBe(
      'reason',
    );
  });
});
