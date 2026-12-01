import {
  type Mmk,
  RefundKind,
  SaleItemLineType,
  maxMoney,
  subtractMoney,
  sumMoney,
} from '@point/shared';

// The pure refund rules (add-refunds design D4 · P4-RULE-14 · D-PAY-05 · API-DATA-02): no I/O, money
// is `Mmk` (bigint) end to end (CG-MONEY-01). The service reads the sale under its lock and passes the
// figures in; this file only decides.

/** One active line of the sale with what earlier kind 1 refunds already took from it. */
export interface RefundLine {
  readonly id: string;
  readonly line_type: SaleItemLineType;
  readonly quantity: number;
  /** The line net: its total after its share of the discount (P4-RULE-14). */
  readonly net: Mmk;
  /** Σ `refund_items.amount` of the line. */
  readonly refunded_amount: Mmk;
  /** Σ `refund_items.quantity` of the line. */
  readonly refunded_quantity: number;
}

/** One requested item of a kind 1 refund; the service has checked the line belongs to the sale. */
export interface RefundItemRequest {
  readonly sale_item_id: string;
  readonly quantity: number;
  readonly amount: Mmk;
}

export interface RefundCapsInput {
  readonly kind: RefundKind;
  readonly lines: readonly RefundLine[];
  /** Kind 1: the requested items. Kind 2: none. */
  readonly items: readonly RefundItemRequest[];
  readonly total_amount: Mmk;
  /** Σ kind 1 refunds of the sale made before this one (kind 2 and the automatic change never count). */
  readonly kind1_refunded: Mmk;
  /** Σ non-voided non-cash payments of the sale; a caller may pass an effective figure (design D9). */
  readonly non_cash_paid: Mmk;
  /** Kind 2 only: the requested amount. */
  readonly amount?: Mmk;
}

export interface RefundCapsItem extends RefundItemRequest {
  /** Only a PRODUCT item with quantity 1 or more moves stock; quantity 0 is a price-only refund. */
  readonly moves_stock: boolean;
}

export type RefundCapsResult =
  | { readonly ok: true; readonly amount: Mmk; readonly items: readonly RefundCapsItem[] }
  | {
      readonly ok: false;
      /** The line that breaks its limit; null for the sale-level and the kind 2 limit. */
      readonly sale_item_id: string | null;
      readonly remaining_amount: Mmk;
    };

const ZERO = 0n as Mmk;

/** What is left of one line's amount; never below 0. */
function remainingOf(line: RefundLine): Mmk {
  return maxMoney(subtractMoney(line.net, line.refunded_amount), ZERO);
}

export const RefundCaps = {
  /**
   * Kind 1: each item within its line's remaining amount, a PRODUCT item with quantity 1 or more also
   * within the remaining quantity, then the sum within the sale's remaining total. Kind 2: the amount
   * within the larger of the sale total and the non-cash payments; it uses none of kind 1's limits and
   * kind 1 none of its own (F-P4-06). A refusal names the line and its remaining amount.
   */
  check(input: RefundCapsInput): RefundCapsResult {
    if (input.kind === RefundKind.OVERPAYMENT_RETURN) return checkOverpayment(input);

    const checked: RefundCapsItem[] = [];
    for (const item of input.items) {
      const line = input.lines.find((candidate) => candidate.id === item.sale_item_id);
      if (line === undefined)
        throw new Error(`Refund item of an unknown line ${item.sale_item_id}`);
      const remaining = remainingOf(line);
      const isProduct = line.line_type === SaleItemLineType.PRODUCT;
      const moves_stock = isProduct && item.quantity >= 1;
      const quantityLeft = line.quantity - line.refunded_quantity;
      if (item.amount > remaining || (moves_stock && item.quantity > quantityLeft)) {
        return { ok: false, sale_item_id: line.id, remaining_amount: remaining };
      }
      // A SERVICE or TRANSPORT_FEE line has quantity 1 whatever was sent (recorded reading 3).
      checked.push({
        sale_item_id: item.sale_item_id,
        quantity: isProduct ? item.quantity : 1,
        amount: item.amount,
        moves_stock,
      });
    }

    const amount = sumMoney(checked.map((item) => item.amount));
    const saleRemaining = subtractMoney(input.total_amount, input.kind1_refunded);
    if (amount > saleRemaining) {
      return { ok: false, sale_item_id: null, remaining_amount: maxMoney(saleRemaining, ZERO) };
    }
    return { ok: true, amount, items: checked };
  },
};

function checkOverpayment(input: RefundCapsInput): RefundCapsResult {
  const amount = input.amount ?? ZERO;
  const limit = maxMoney(input.total_amount, input.non_cash_paid);
  if (amount > limit) return { ok: false, sale_item_id: null, remaining_amount: limit };
  return { ok: true, amount, items: [] };
}
