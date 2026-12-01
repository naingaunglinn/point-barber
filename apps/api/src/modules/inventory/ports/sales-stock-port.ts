import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';

// The port `SalesStockPort` (add-stock-levels-usage design D1 · SL4 ★ · ADR-001 rule 1 · CG-ARCH-04):
// what `inventory` reads from `sales` — the open sales that hold a product (the archive guard of
// P6.PRD.06) and the receipt and RF numbers a movement's reference shows (P6.STK.03 / 04). It is declared
// here and implemented by `sales` (`SalesStockAdapter`), registered at start-up as `VisitsPort` is, so
// `inventory` never imports `sales`: `add-product-lines` (#57) makes `sales` call `StockLedger.post`.

/** The item ids of the references to label: sale items (receipts) and refund items (RF numbers). */
export interface ReferenceLabelQuery {
  readonly sale_item_ids: readonly string[];
  readonly refund_item_ids: readonly string[];
}

/** A reference's document id (the sale or the refund) and its printed number. */
export interface ReferenceLabel {
  readonly id: string;
  readonly label: string | null;
}

export interface SalesStockPort {
  /**
   * How many OPEN sales hold a line of the product that has not been removed (P6.PRD.06 — a product in an
   * open sale cannot be archived).
   */
  openProductSales(db: Tx, productId: string): Promise<number>;

  /** `Map<item_id, { id, label }>` for the sale items (receipt number) and refund items (RF number) asked. */
  referenceLabels(db: Tx, query: ReferenceLabelQuery): Promise<ReadonlyMap<string, ReferenceLabel>>;
}

/** Where `sales` registers its port at start-up (the `VisitsRegistry` pattern of #4). */
@Injectable()
export class SalesStockRegistry {
  private port: SalesStockPort | undefined;

  use(port: SalesStockPort): void {
    this.port = port;
  }

  get sales(): SalesStockPort {
    if (this.port === undefined)
      throw new Error('No SalesStockPort registered (SalesModule not loaded)');
    return this.port;
  }
}
