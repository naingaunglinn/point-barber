import { Injectable } from '@nestjs/common';
import type { BranchStockSummary } from '@point/shared';

import { type StockPairRow, StockReadsRepository } from '../repositories/stock-reads.repository.js';
import { stockState } from '../stock/stock-state.js';

// `StockSummary.of` — the `BranchStockSummary` of products at branches (P6.PRD.01 `stock`, P6.PRD.04
// `branches[]` · design D1 / D5 · P6-RULE-04). One query for the whole page. The public surface of
// `inventory` exports it for #56.

/** What a read needs of a database handle: the caller's transaction or the read client. */
type Db = Parameters<StockReadsRepository['pairs']>[0];

/** A summary with the product it describes. */
export type ProductStockSummary = BranchStockSummary & { readonly product_id: string };

const toSummary = (row: StockPairRow): ProductStockSummary => ({
  product_id: row.product_id,
  branch_id: row.branch_id,
  quantity_on_hand: row.quantity_on_hand,
  low_stock_threshold: row.low_stock_threshold,
  effective_threshold: row.effective_threshold,
  state: stockState(row.quantity_on_hand, row.effective_threshold),
  incoming_quantity: row.incoming_quantity,
  outgoing_in_transit_quantity: row.outgoing_in_transit_quantity,
});

@Injectable()
export class StockSummary {
  constructor(private readonly repository: StockReadsRepository) {}

  /**
   * One summary per (product, branch), 0 for a branch without a level row; ordered by product, then branch
   * code. A product or branch that does not exist gives no row.
   */
  async of(
    db: Db,
    scope: { readonly product_ids: readonly string[]; readonly branch_ids: readonly string[] },
  ): Promise<ProductStockSummary[]> {
    const rows = await this.repository.pairs(db, scope.product_ids, scope.branch_ids);
    return rows.map(toSummary);
  }
}
