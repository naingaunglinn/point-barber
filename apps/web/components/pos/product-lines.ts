import { z } from 'zod';

import { type SaleDto, type SaleItemDto, SaleItemLineType } from '@point/shared';

// The product lines of a sale on screen (add-product-lines design D14 · tasks 7.1 / 7.2 · PL5 ★ · PL6 ★):
// which line a picked product raises, and what the `negative_stock` warning says. Pure functions.

/** The active (not removed) PRODUCT line of a product, if the sale has one — "pick again" raises it. */
export function activeProductLine(sale: SaleDto, productId: string): SaleItemDto | undefined {
  return sale.items.find(
    (item) =>
      item.line_type === SaleItemLineType.PRODUCT &&
      item.product_id === productId &&
      item.removed_at === null,
  );
}

const negativeStockParams = z.object({
  branch_id: z.string(),
  product_id: z.string(),
  quantity_on_hand: z.int(),
});

/**
 * The shelf the first `negative_stock` warning of an answer speaks about: `quantity` is what the branch
 * holds ("Only 5 in stock"). The warning carries the projected level — the shelf minus every active line of
 * the product on this sale (PL5 ★ · P6-RULE-03: 6 from 5 → −1) — so the shelf is that level plus the
 * quantities of those lines in the same answer. Null when the answer holds no such warning.
 */
export function shelfOfNegativeStock(sale: SaleDto): { readonly quantity: number } | null {
  for (const warning of sale.warnings) {
    if (warning.code !== 'negative_stock') continue;
    const params = negativeStockParams.safeParse(warning.params);
    if (!params.success) continue;
    const wanted = sale.items
      .filter(
        (item) =>
          item.line_type === SaleItemLineType.PRODUCT &&
          item.product_id === params.data.product_id &&
          item.removed_at === null,
      )
      .reduce((sum, item) => sum + item.quantity, 0);
    return { quantity: params.data.quantity_on_hand + wanted };
  }
  return null;
}
