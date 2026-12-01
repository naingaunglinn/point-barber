import { MovementType } from '@point/shared';
import { describe, expect, it } from 'vitest';

import {
  CHANGE_SOURCE,
  type MovementInput,
  MovementShapeError,
  TYPE_RULES,
  assertMovementShape,
} from './movement-input.js';

// add-stock-levels-usage task 2.1 — `MovementInput` against the type ⇔ sign ⇔ reference table of
// `stock_movements_type_refs_chk` (design D1 · D5 step 2): 8 types × sign × the five references and the reason.
// The same table is compared with the database itself in stock-ledger.int.test.ts.
const ID = '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e70';
const base = {
  branch_id: ID,
  product_id: ID,
  occurred_at: new Date('2026-10-05T10:00:00+06:30'),
} as const;

const REFS = [
  'purchase_item_id',
  'stock_transfer_item_id',
  'sale_item_id',
  'refund_item_id',
  'stock_count_item_id',
] as const;

/** A movement that meets the table for `type`, with the sign the type allows. */
function valid(type: MovementType): MovementInput {
  const rule = TYPE_RULES[type];
  const delta = rule.sign === 'out' ? -2 : 2;
  return {
    ...base,
    movement_type: type,
    quantity_delta: delta,
    ...(rule.ref === null ? {} : { ref: { [rule.ref]: ID } as MovementInput['ref'] }),
    ...(rule.reason === 'required' ? { adjustment_reason_id: ID } : {}),
  };
}

describe('assertMovementShape — the eight types', () => {
  it.each(Object.values(MovementType))('type %i: its own shape passes', (type) => {
    expect(() => assertMovementShape(valid(type))).not.toThrow();
  });

  it('PURCHASE_IN, TRANSFER_IN, SALE_RETURN_IN add stock; TRANSFER_OUT, SALE_OUT, USAGE_OUT take it', () => {
    for (const type of [1, 3, 5] as const) {
      expect(() => assertMovementShape({ ...valid(type), quantity_delta: -2 })).toThrow(
        MovementShapeError,
      );
    }
    for (const type of [2, 4, 6] as const) {
      expect(() => assertMovementShape({ ...valid(type), quantity_delta: 2 })).toThrow(
        MovementShapeError,
      );
    }
  });

  it('COUNT_ADJUST and MANUAL_ADJUST take either sign', () => {
    for (const type of [7, 8] as const) {
      for (const quantity_delta of [-4, 4]) {
        expect(() => assertMovementShape({ ...valid(type), quantity_delta })).not.toThrow();
      }
    }
  });

  it('a zero or fractional delta is refused (stock_movements_delta_chk)', () => {
    expect(() => assertMovementShape({ ...valid(8), quantity_delta: 0 })).toThrow(/non-zero/);
    expect(() => assertMovementShape({ ...valid(8), quantity_delta: 1.5 })).toThrow(/integer/);
  });

  it('each reference type takes exactly its one reference, no other and not two', () => {
    for (const type of Object.values(MovementType)) {
      const rule = TYPE_RULES[type];
      for (const ref of REFS) {
        const input: MovementInput = {
          ...valid(type),
          ref: { [ref]: ID } as MovementInput['ref'],
        };
        const ok = ref === rule.ref;
        if (ok) expect(() => assertMovementShape(input)).not.toThrow();
        else expect(() => assertMovementShape(input), `${type} with ${ref}`).toThrow();
      }
    }
    expect(() =>
      assertMovementShape({
        ...valid(4),
        ref: { sale_item_id: ID, refund_item_id: ID } as unknown as MovementInput['ref'],
      }),
    ).toThrow(MovementShapeError);
  });

  it('a type that needs a reference refuses none', () => {
    for (const type of [1, 2, 3, 4, 5, 7] as const) {
      const { ref: _ref, ...without } = valid(type);
      expect(() => assertMovementShape(without as MovementInput)).toThrow(/exactly/);
    }
  });

  it('USAGE_OUT and MANUAL_ADJUST carry no reference', () => {
    for (const type of [6, 8] as const) {
      expect(() => assertMovementShape({ ...valid(type), ref: { sale_item_id: ID } })).toThrow(
        /no reference/,
      );
    }
  });

  it('the reason: required on MANUAL_ADJUST, optional on USAGE_OUT, forbidden on the other six', () => {
    expect(() => assertMovementShape({ ...valid(8), adjustment_reason_id: null })).toThrow(
      /needs a reason/,
    );
    expect(() => assertMovementShape({ ...valid(6), adjustment_reason_id: ID })).not.toThrow();
    expect(() => assertMovementShape({ ...valid(6), adjustment_reason_id: null })).not.toThrow();
    for (const type of [1, 2, 3, 4, 5, 7] as const) {
      expect(() => assertMovementShape({ ...valid(type), adjustment_reason_id: ID })).toThrow(
        /no reason/,
      );
    }
  });

  it('an unknown type is refused', () => {
    expect(() => assertMovementShape({ ...valid(8), movement_type: 9 as MovementType })).toThrow(
      MovementShapeError,
    );
  });
});

describe('CHANGE_SOURCE — the `source` of stock.changed (design D5 step 6)', () => {
  it('names the kind of the first movement', () => {
    expect(CHANGE_SOURCE).toStrictEqual({
      1: 'purchase',
      2: 'transfer',
      3: 'transfer',
      4: 'sale',
      5: 'refund',
      6: 'usage',
      7: 'count',
      8: 'adjustment',
    });
  });
});
