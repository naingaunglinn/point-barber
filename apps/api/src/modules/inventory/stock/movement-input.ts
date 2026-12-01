import { MovementType } from '@point/shared';

// `MovementInput` — the one shape every caller of `StockLedger.post` passes (add-stock-levels-usage
// design D1 · D5 step 2 · task 2.1): one movement of one product at one branch. `assertMovementShape`
// checks it against the type ⇔ sign ⇔ single-reference table of the DB constraint
// `stock_movements_type_refs_chk` before anything is written; a mismatch is a programming error of the
// caller (500), never an answer to a client.

/** The one reference a movement carries — the table holds exactly one of these five (or none). */
export type MovementRef =
  | { readonly purchase_item_id: string }
  | { readonly stock_transfer_item_id: string }
  | { readonly sale_item_id: string }
  | { readonly refund_item_id: string }
  | { readonly stock_count_item_id: string };

export type MovementRefColumn =
  | 'purchase_item_id'
  | 'stock_transfer_item_id'
  | 'sale_item_id'
  | 'refund_item_id'
  | 'stock_count_item_id';

export interface MovementInput {
  readonly branch_id: string;
  readonly product_id: string;
  readonly movement_type: MovementType;
  readonly quantity_delta: number;
  readonly ref?: MovementRef;
  readonly adjustment_reason_id?: string | null;
  readonly note?: string | null;
  readonly occurred_at: Date;
  readonly client_request_id?: string | null;
}

/** A movement the DB would refuse (23514); thrown before the insert. */
export class MovementShapeError extends Error {
  constructor(message: string) {
    super(`stock movement shape: ${message}`);
    this.name = 'MovementShapeError';
  }
}

type Sign = 'in' | 'out' | 'any';
type ReasonRule = 'forbidden' | 'optional' | 'required';

interface TypeRule {
  readonly sign: Sign;
  /** The one reference column, or null when the type carries none. */
  readonly ref: MovementRefColumn | null;
  readonly reason: ReasonRule;
}

/** The eight rows of `stock_movements_type_refs_chk` (DB Part 6 v1.2). */
export const TYPE_RULES: Readonly<Record<MovementType, TypeRule>> = {
  [MovementType.PURCHASE_IN]: { sign: 'in', ref: 'purchase_item_id', reason: 'forbidden' },
  [MovementType.TRANSFER_OUT]: { sign: 'out', ref: 'stock_transfer_item_id', reason: 'forbidden' },
  [MovementType.TRANSFER_IN]: { sign: 'in', ref: 'stock_transfer_item_id', reason: 'forbidden' },
  [MovementType.SALE_OUT]: { sign: 'out', ref: 'sale_item_id', reason: 'forbidden' },
  [MovementType.SALE_RETURN_IN]: { sign: 'in', ref: 'refund_item_id', reason: 'forbidden' },
  [MovementType.USAGE_OUT]: { sign: 'out', ref: null, reason: 'optional' },
  [MovementType.COUNT_ADJUST]: { sign: 'any', ref: 'stock_count_item_id', reason: 'forbidden' },
  [MovementType.MANUAL_ADJUST]: { sign: 'any', ref: null, reason: 'required' },
};

const hasValue = (value: string | null | undefined): boolean =>
  value !== undefined && value !== null && value !== '';

/** The reference columns the input names (more than one is a shape error of its own). */
function refColumns(ref: MovementRef | undefined): MovementRefColumn[] {
  if (ref === undefined) return [];
  return Object.entries(ref).flatMap(([column, value]) =>
    typeof value === 'string' && value !== '' ? [column as MovementRefColumn] : [],
  );
}

/**
 * Throws `MovementShapeError` when the movement breaks `stock_movements_type_refs_chk` or
 * `stock_movements_delta_chk`: a non-integer or zero delta, the wrong sign for the type, a missing or
 * foreign reference, more than one reference, or a reason where the type has none (or none where it needs one).
 */
export function assertMovementShape(input: MovementInput): void {
  const rule = TYPE_RULES[input.movement_type] as TypeRule | undefined;
  if (rule === undefined) throw new MovementShapeError(`unknown type ${input.movement_type}`);
  if (!Number.isInteger(input.quantity_delta) || input.quantity_delta === 0) {
    throw new MovementShapeError('quantity_delta must be a non-zero integer');
  }
  if (rule.sign === 'in' && input.quantity_delta < 0) {
    throw new MovementShapeError(`type ${input.movement_type} adds stock (delta > 0)`);
  }
  if (rule.sign === 'out' && input.quantity_delta > 0) {
    throw new MovementShapeError(`type ${input.movement_type} takes stock (delta < 0)`);
  }
  const columns = refColumns(input.ref);
  if (rule.ref === null) {
    if (columns.length > 0) {
      throw new MovementShapeError(`type ${input.movement_type} carries no reference`);
    }
  } else if (columns.length !== 1 || columns[0] !== rule.ref) {
    throw new MovementShapeError(`type ${input.movement_type} carries exactly ${rule.ref}`);
  }
  const reason = hasValue(input.adjustment_reason_id);
  if (rule.reason === 'forbidden' && reason) {
    throw new MovementShapeError(`type ${input.movement_type} carries no reason`);
  }
  if (rule.reason === 'required' && !reason) {
    throw new MovementShapeError(`type ${input.movement_type} needs a reason`);
  }
}

/** The kind of a call's first movement, as `stock.changed` names it (D5 step 6). */
export const CHANGE_SOURCE = {
  [MovementType.PURCHASE_IN]: 'purchase',
  [MovementType.TRANSFER_OUT]: 'transfer',
  [MovementType.TRANSFER_IN]: 'transfer',
  [MovementType.SALE_OUT]: 'sale',
  [MovementType.SALE_RETURN_IN]: 'refund',
  [MovementType.USAGE_OUT]: 'usage',
  [MovementType.COUNT_ADJUST]: 'count',
  [MovementType.MANUAL_ADJUST]: 'adjustment',
} as const satisfies Record<MovementType, string>;

export type ChangeSource = (typeof CHANGE_SOURCE)[MovementType];
