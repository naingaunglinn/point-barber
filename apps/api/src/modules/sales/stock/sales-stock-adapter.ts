import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';
import type { ReferenceLabel, ReferenceLabelQuery, SalesStockPort } from '../../inventory/index.js';
import { SalesStockRepository } from '../repositories/sales-stock.repository.js';

// `SalesStockPort` of `inventory`, implemented by `sales` (add-stock-levels-usage design D1 · SL4 ★): the
// open product sales of the archive guard and the receipt / RF numbers of a movement's reference.
// `SalesModule.onModuleInit` registers it, so `inventory` never imports `sales`.
@Injectable()
export class SalesStockAdapter implements SalesStockPort {
  constructor(private readonly repository: SalesStockRepository) {}

  openProductSales(db: Tx, productId: string): Promise<number> {
    return this.repository.openProductSales(db, productId);
  }

  /** A sale item gives its sale and the receipt number; a refund item its refund and the RF number. */
  async referenceLabels(
    db: Tx,
    query: ReferenceLabelQuery,
  ): Promise<ReadonlyMap<string, ReferenceLabel>> {
    const [sales, refunds] = await Promise.all([
      this.repository.saleLabels(db, query.sale_item_ids),
      this.repository.refundLabels(db, query.refund_item_ids),
    ]);
    const labels = new Map<string, ReferenceLabel>();
    for (const row of sales)
      labels.set(row.item_id, { id: row.sale_id, label: row.receipt_number });
    for (const row of refunds)
      labels.set(row.item_id, { id: row.refund_id, label: row.refund_receipt_number });
    return labels;
  }
}
