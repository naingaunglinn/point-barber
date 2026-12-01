import { Injectable } from '@nestjs/common';
import { SaleStatus } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';

// The reads behind `SalesStockPort` (add-stock-levels-usage design D1 · SL4): the open sales that hold a
// product line, and the receipt and RF numbers of the sale and refund items a stock movement points at.
// Reads only — `sales` writes none of the inventory tables.

@Injectable()
export class SalesStockRepository {
  /** OPEN sales with a product line that has not been removed (add-product-catalogue design D1 / D6). */
  openProductSales(db: Pick<Tx, 'sales'>, productId: string): Promise<number> {
    return db.sales.count({
      where: {
        status: SaleStatus.OPEN,
        sale_items: { some: { product_id: productId, removed_at: null } },
      },
    });
  }

  /** `sale_items.id` → the sale and its receipt number (null until the sale is FINISHED). */
  async saleLabels(
    db: Pick<Tx, 'sale_items'>,
    itemIds: readonly string[],
  ): Promise<{ item_id: string; sale_id: string; receipt_number: string | null }[]> {
    if (itemIds.length === 0) return [];
    const rows = await db.sale_items.findMany({
      where: { id: { in: [...itemIds] } },
      select: { id: true, sale_id: true, sales: { select: { receipt_number: true } } },
    });
    return rows.map((row) => ({
      item_id: row.id,
      sale_id: row.sale_id,
      receipt_number: row.sales.receipt_number,
    }));
  }

  /** `refund_items.id` → the refund and its RF number. */
  async refundLabels(
    db: Pick<Tx, 'refund_items'>,
    itemIds: readonly string[],
  ): Promise<{ item_id: string; refund_id: string; refund_receipt_number: string }[]> {
    if (itemIds.length === 0) return [];
    const rows = await db.refund_items.findMany({
      where: { id: { in: [...itemIds] } },
      select: { id: true, refund_id: true, refunds: { select: { refund_receipt_number: true } } },
    });
    return rows.map((row) => ({
      item_id: row.id,
      refund_id: row.refund_id,
      refund_receipt_number: row.refunds.refund_receipt_number,
    }));
  }
}
