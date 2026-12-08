import { SaleItemLineType } from '@point/shared';

// The order of a sale's lines in its views (add-home-service-visits design D4 · AD-RCPT-01 #5 · AD-POS-04 ·
// recorded reading 9): the SERVICE and PRODUCT lines in `sort_order`, then the active TRANSPORT_FEE line,
// whatever its `sort_order` (it is written at START, before any service). A stable partition — no
// `sort_order` is rewritten (the unique index `(sale_id, sort_order)` makes a rewrite needless). `SaleView`
// and the receipt use this one function so the two cannot differ.

interface Line {
  readonly line_type: number;
  readonly removed_at: Date | null;
}

const isActiveFee = (line: Line): boolean =>
  line.line_type === SaleItemLineType.TRANSPORT_FEE && line.removed_at === null;

export function feeLast<T extends Line>(lines: readonly T[]): T[] {
  return [...lines.filter((line) => !isActiveFee(line)), ...lines.filter(isActiveFee)];
}
