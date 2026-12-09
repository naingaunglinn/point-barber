import { Injectable } from '@nestjs/common';
import { SaleItemLineType } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { READ_ROW_CEILING, assertWithinCeiling } from '../../../common/limits.js';

// The lines of a sale (Part 4 — the sales module owns sale_items). A line is a snapshot: a later price
// or name change never alters it (D-SVC-08); a removed line keeps its row (D-DAT-05).

export interface ItemRow {
  readonly id: string;
  readonly sale_id: string;
  readonly sort_order: number;
  readonly line_type: number;
  readonly service_id: string | null;
  readonly service_variant_id: string | null;
  readonly product_id: string | null;
  readonly booking_item_id: string | null;
  readonly performed_by_employee_id: string | null;
  readonly description_mm: string;
  readonly description_en: string | null;
  readonly quantity: number;
  readonly list_price_amount: bigint;
  readonly unit_price_amount: bigint;
  readonly price_override_reason: string | null;
  readonly price_override_by_user_id: string | null;
  readonly line_discount_amount: bigint;
  readonly line_total_amount: bigint | null;
  readonly added_reason: string | null;
  readonly removed_at: Date | null;
  readonly removed_by_user_id: string | null;
  readonly removed_reason: string | null;
  /** Written once by the insert; `approvedLineIds` compares it with a decision time (P4-RULE-06). */
  readonly created_at: Date;
}

export interface NewServiceLine {
  readonly id: string;
  readonly sale_id: string;
  readonly service_id: string;
  /** The combination of an OPTIONS service's line (P4.SAL.04); null for a simple service. */
  readonly service_variant_id?: string | null;
  readonly performed_by_employee_id: string;
  readonly description_mm: string;
  readonly description_en: string | null;
  readonly price_amount: bigint;
  readonly added_reason: string | null;
  readonly at: Date;
}

/** The TRANSPORT_FEE line of a HOME visit (add-booking-visit-start design D11): no service, product, booking item or performer. */
export interface NewTransportLine {
  readonly id: string;
  readonly sale_id: string;
  readonly description_mm: string;
  readonly description_en: string;
  readonly fee_amount: bigint;
  readonly at: Date;
}

/** A PRODUCT line (add-product-lines design D5): no performer, list price = unit price = the product's. */
export interface NewProductLine {
  readonly id: string;
  readonly sale_id: string;
  readonly product_id: string;
  readonly quantity: number;
  readonly description_mm: string;
  readonly description_en: string | null;
  readonly price_amount: bigint;
  readonly at: Date;
}

const ITEM = {
  id: true,
  sale_id: true,
  sort_order: true,
  line_type: true,
  service_id: true,
  service_variant_id: true,
  product_id: true,
  booking_item_id: true,
  performed_by_employee_id: true,
  description_mm: true,
  description_en: true,
  quantity: true,
  list_price_amount: true,
  unit_price_amount: true,
  price_override_reason: true,
  price_override_by_user_id: true,
  line_discount_amount: true,
  line_total_amount: true,
  added_reason: true,
  removed_at: true,
  removed_by_user_id: true,
  removed_reason: true,
  created_at: true,
} as const;

@Injectable()
export class SaleItemsRepository {
  ofSale(db: Tx, saleId: string): Promise<ItemRow[]> {
    return db.sale_items.findMany({
      where: { sale_id: saleId },
      orderBy: { sort_order: 'asc' },
      select: ITEM,
    });
  }

  /** The lines of a set of sales in one read (EffectiveSale.ofMany — at most 500 ids, design D5). */
  ofSales(db: Tx, saleIds: readonly string[]): Promise<ItemRow[]> {
    return db.sale_items.findMany({
      where: { sale_id: { in: [...saleIds] } },
      orderBy: [{ sale_id: 'asc' }, { sort_order: 'asc' }],
      select: ITEM,
    });
  }

  /** The active SERVICE lines (line type 1, not removed) of the sales, by sale and position. */
  async activeServiceLines(
    db: Tx,
    saleIds: readonly string[],
  ): Promise<{ sale_id: string; service_id: string; service_variant_id: string | null }[]> {
    if (saleIds.length === 0) return [];
    const rows = await db.sale_items.findMany({
      where: {
        sale_id: { in: [...saleIds] },
        line_type: SaleItemLineType.SERVICE,
        removed_at: null,
      },
      orderBy: [{ sale_id: 'asc' }, { sort_order: 'asc' }],
      select: { sale_id: true, service_id: true, service_variant_id: true },
      take: READ_ROW_CEILING + 1,
    });
    return assertWithinCeiling(rows, 'SaleItemsRepository.activeServiceLines').flatMap((row) =>
      row.service_id === null
        ? []
        : [
            {
              sale_id: row.sale_id,
              service_id: row.service_id,
              service_variant_id: row.service_variant_id,
            },
          ],
    );
  }

  /** The next `sort_order` of the sale: its highest + 1 (removed lines keep theirs). */
  private async nextSortOrder(tx: Tx, saleId: string): Promise<number> {
    const last = await tx.sale_items.aggregate({
      where: { sale_id: saleId },
      _max: { sort_order: true },
    });
    return (last._max.sort_order ?? 0) + 1;
  }

  /** A SERVICE line, quantity 1, list price = unit price (no override in this change). */
  async insertServiceLine(tx: Tx, line: NewServiceLine): Promise<ItemRow> {
    return tx.sale_items.create({
      data: {
        id: line.id,
        sale_id: line.sale_id,
        sort_order: await this.nextSortOrder(tx, line.sale_id),
        line_type: SaleItemLineType.SERVICE,
        service_id: line.service_id,
        service_variant_id: line.service_variant_id ?? null,
        performed_by_employee_id: line.performed_by_employee_id,
        description_mm: line.description_mm,
        description_en: line.description_en,
        quantity: 1,
        list_price_amount: line.price_amount,
        unit_price_amount: line.price_amount,
        added_reason: line.added_reason,
        created_at: line.at,
        updated_at: line.at,
      },
      select: ITEM,
    });
  }

  /** A PRODUCT line: the product's price and names as they are now, never a client value (D-STK-01). */
  async insertProductLine(tx: Tx, line: NewProductLine): Promise<ItemRow> {
    return tx.sale_items.create({
      data: {
        id: line.id,
        sale_id: line.sale_id,
        sort_order: await this.nextSortOrder(tx, line.sale_id),
        line_type: SaleItemLineType.PRODUCT,
        product_id: line.product_id,
        performed_by_employee_id: null,
        description_mm: line.description_mm,
        description_en: line.description_en,
        quantity: line.quantity,
        list_price_amount: line.price_amount,
        unit_price_amount: line.price_amount,
        line_discount_amount: 0n,
        created_at: line.at,
        updated_at: line.at,
      },
      select: ITEM,
    });
  }

  /**
   * The one TRANSPORT_FEE row (`line_type` 3): quantity 1, list = unit = the fee (0 stays a line), no discount, no performer,
   * so it enters no commission base (D-COM-02). Only `Sales.addTransportLine` calls it.
   */
  async insertTransportLine(tx: Tx, line: NewTransportLine): Promise<ItemRow> {
    return tx.sale_items.create({
      data: {
        id: line.id,
        sale_id: line.sale_id,
        sort_order: await this.nextSortOrder(tx, line.sale_id),
        line_type: SaleItemLineType.TRANSPORT_FEE,
        performed_by_employee_id: null,
        description_mm: line.description_mm,
        description_en: line.description_en,
        quantity: 1,
        list_price_amount: line.fee_amount,
        unit_price_amount: line.fee_amount,
        line_discount_amount: 0n,
        created_at: line.at,
        updated_at: line.at,
      },
      select: ITEM,
    });
  }

  /** The quantity of a PRODUCT line; the stored prices stay (P4.SAL.05). */
  async setQuantity(tx: Tx, id: string, quantity: number, at: Date): Promise<void> {
    await tx.sale_items.update({ where: { id }, data: { quantity, updated_at: at } });
  }

  /** The option change of a SERVICE line (P4.SAL.05): the variant, both prices and the snapshot text together. */
  async setVariant(
    tx: Tx,
    id: string,
    change: {
      readonly service_variant_id: string;
      readonly price_amount: bigint;
      readonly description_mm: string;
      readonly description_en: string;
      readonly at: Date;
    },
  ): Promise<void> {
    await tx.sale_items.update({
      where: { id },
      data: {
        service_variant_id: change.service_variant_id,
        list_price_amount: change.price_amount,
        unit_price_amount: change.price_amount,
        description_mm: change.description_mm,
        description_en: change.description_en,
        updated_at: change.at,
      },
    });
  }

  /**
   * The charged price of a line (P4.SAL.07 · add-price-override design D1 step 7): the price, the reason and the
   * person in one `UPDATE`, so `sale_items_override_chk` sees the three together. A reset (price = list price)
   * passes NULL reason and person; the list price and the description are never touched (D-SVC-04).
   */
  async setPrice(
    tx: Tx,
    id: string,
    change: {
      readonly unit_price_amount: bigint;
      readonly reason: string | null;
      readonly by_user_id: string | null;
      readonly at: Date;
    },
  ): Promise<void> {
    await tx.sale_items.update({
      where: { id },
      data: {
        unit_price_amount: change.unit_price_amount,
        price_override_reason: change.reason,
        price_override_by_user_id: change.by_user_id,
        updated_at: change.at,
      },
    });
  }

  async markRemoved(
    tx: Tx,
    id: string,
    removal: { at: Date; by_user_id: string; reason: string },
  ): Promise<void> {
    await tx.sale_items.update({
      where: { id },
      data: {
        removed_at: removal.at,
        removed_by_user_id: removal.by_user_id,
        removed_reason: removal.reason,
        updated_at: removal.at,
      },
    });
  }
}
