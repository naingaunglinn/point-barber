import {
  type Mmk,
  type ReceiptLineDto,
  allocateLargestRemainder,
  moneyToWire,
} from '@point/shared';

import type { RefundItemRow } from '../repositories/refunds.repository.js';

const wire = (amount: bigint): number => moneyToWire(amount as Mmk);

/** The amount per unit through the money helper (the first share); a quantity of 0 or 1 prints the amount. */
const unitPrice = (item: RefundItemRow): bigint =>
  item.quantity > 1
    ? (allocateLargestRemainder(
        item.amount as Mmk,
        Array.from({ length: item.quantity }, () => 1n as Mmk),
      )[0] ?? item.amount)
    : item.amount;

/**
 * The item lines of a refund receipt (P4.RCP.02 · AD-RCPT-01 item 5): the snapshot descriptions (the
 * template falls back from `description_en` to `description_mm`), the refunded quantity and amount. A
 * refund names no performer and no option. The unit price is the amount per unit; a price-only line
 * (`quantity` 0) prints its amount as the price.
 */
export function refundReceiptLines(items: readonly RefundItemRow[]): ReceiptLineDto[] {
  return items.map((item) => ({
    description_en: item.description_en,
    description_mm: item.description_mm,
    option: null,
    performer: null,
    quantity: item.quantity,
    unit_price_amount: wire(unitPrice(item)),
    amount: wire(item.amount),
  }));
}
