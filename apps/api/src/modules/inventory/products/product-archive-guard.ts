import { Injectable } from '@nestjs/common';
import { ErrorCode } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { SalesStockRegistry } from '../ports/sales-stock-port.js';
import { StockReadsRepository } from '../repositories/stock-reads.repository.js';

// P6.PRD.06 — what stops a product from being archived (design D6 · P6-RULE-05 · research E8): stock left
// at a branch (negative included) or in transit first, then the open documents that hold it.

/** The refusal the guard answers: the problem code and its `context`. */
export type ArchiveRefusal =
  | {
      readonly code: typeof ErrorCode.PRODUCT_HAS_STOCK;
      readonly context: {
        readonly branches: readonly { branch_id: string; quantity: number }[];
        readonly in_transit_quantity: number;
      };
    }
  | {
      readonly code: typeof ErrorCode.PRODUCT_IN_OPEN_DOCUMENTS;
      readonly context: {
        readonly purchases: number;
        readonly transfers: number;
        readonly counts: number;
        readonly sales: number;
      };
    };

@Injectable()
export class ProductArchiveGuard {
  constructor(
    private readonly stock: StockReadsRepository,
    private readonly registry: SalesStockRegistry,
  ) {}

  /**
   * `null` when the product may be archived. The caller holds the product row FOR UPDATE; the level rows are
   * locked here FOR SHARE in `branch_id` order (design D4) and reported in branch-code order.
   */
  async check(tx: Tx, productId: string): Promise<ArchiveRefusal | null> {
    const branches = await this.stock.lockHeldLevels(tx, productId);
    const inTransit = await this.stock.inTransit(tx, productId, null);
    if (branches.length > 0 || inTransit > 0) {
      return {
        code: ErrorCode.PRODUCT_HAS_STOCK,
        context: { branches, in_transit_quantity: inTransit },
      };
    }
    const documents = await this.stock.openDocuments(tx, productId);
    const sales = await this.registry.sales.openProductSales(tx, productId);
    if (documents.purchases + documents.transfers + documents.counts + sales > 0) {
      return {
        code: ErrorCode.PRODUCT_IN_OPEN_DOCUMENTS,
        context: { ...documents, sales },
      };
    }
    return null;
  }
}
