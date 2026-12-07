import {
  type BranchStockSummary,
  type Mmk,
  type Product,
  type ProductListItem,
  ProductStatus,
  moneyToWire,
  toMmtIso,
  toMmtIsoMillis,
} from '@point/shared';

import type { ProductRow } from '../repositories/products.repository.js';

// The one mapper of the OpenAPI `ProductListItem` and `Product` (CG-API-04 · API-DATA-03 · design D5).
// Every member named, so a new column never leaks (`company_id` stays out); the price leaves as a JSON
// integer (moneyToWire — API-DATA-02); instants with their offset, `updated_at` with its milliseconds —
// the value a client echoes as `expected_updated_at` (design D4).

/** A stored price as the JSON integer of the wire; null stays null. */
export const priceOnWire = (amount: bigint | null): number | null =>
  amount === null ? null : moneyToWire(amount as Mmk);

export function toProductListItem(
  row: ProductRow,
  stock: BranchStockSummary | null,
): ProductListItem {
  return {
    id: row.id,
    category_id: row.category_id,
    name_mm: row.name_mm,
    name_en: row.name_en,
    sku: row.sku,
    is_sellable: row.is_sellable,
    sell_price_amount: priceOnWire(row.sell_price_amount),
    default_low_stock_threshold: row.default_low_stock_threshold,
    status: row.status === ProductStatus.ACTIVE ? ProductStatus.ACTIVE : ProductStatus.INACTIVE,
    archived_at: row.archived_at === null ? null : toMmtIso(row.archived_at),
    stock,
    updated_at: toMmtIsoMillis(row.updated_at),
  };
}

export function toProduct(
  row: ProductRow,
  branches: readonly BranchStockSummary[],
  inTransitQuantity: number,
  lastUnitCost: bigint | null,
): Product {
  return {
    ...toProductListItem(row, null),
    category: { id: row.category_id, name_mm: row.category_name_mm, name_en: row.category_name_en },
    branches: [...branches],
    in_transit_quantity: inTransitQuantity,
    // add-purchases D9 (PC4 ★): the latest posted purchase cost within the caller's `purchase` scope, else null.
    last_unit_cost_amount: priceOnWire(lastUnitCost),
    created_at: toMmtIso(row.created_at),
  };
}

/** `BranchStockSummary` without the product it came with (what the wire carries). */
export function summaryOf(
  summary: BranchStockSummary & { readonly product_id: string },
): BranchStockSummary {
  return {
    branch_id: summary.branch_id,
    quantity_on_hand: summary.quantity_on_hand,
    low_stock_threshold: summary.low_stock_threshold,
    effective_threshold: summary.effective_threshold,
    state: summary.state,
    incoming_quantity: summary.incoming_quantity,
    outgoing_in_transit_quantity: summary.outgoing_in_transit_quantity,
  };
}
