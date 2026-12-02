import { Injectable } from '@nestjs/common';
import { EFFECTIVE_SALES_BATCH_MAX } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import {
  type PaymentMethodRef,
  type PaymentRow,
  PaymentsRepository,
} from '../repositories/payments.repository.js';
import { type ItemRow, SaleItemsRepository } from '../repositories/sale-items.repository.js';
import {
  type AdjustmentRow,
  SaleAdjustmentsRepository,
} from '../repositories/sale-adjustments.repository.js';
import { foldLedger } from './fold-ledger.js';

// EffectiveSale — the sale after its ledger (P4-RULE-15 · cross-part contract 8 · design D5): the one
// reader of the effective method, collector and performer for the sale view, the refund limits, the
// closing, the commission and the reports. The stored columns are never changed; this only reads.
// `of` runs three bounded reads (payments, lines, ledger rows); `ofMany` runs the same three for up to
// EFFECTIVE_SALES_BATCH_MAX sales, grouped in memory — never one query per sale.

export interface EffectivePayment extends PaymentRow {
  /** The method after the latest type 1 row; `method` stays the stored one. */
  readonly effective_method: PaymentMethodRef;
  /** The collector after the latest type 3 row; `collected_by_employee_id` stays the stored one. */
  readonly effective_collected_by_employee_id: string;
}

export interface EffectiveItem extends ItemRow {
  /** The performer after the latest type 2 row of a SERVICE line; `performed_by_employee_id` stays. */
  readonly effective_performed_by_employee_id: string | null;
}

export interface EffectiveSaleFigures {
  readonly sale_id: string;
  readonly payments: readonly EffectivePayment[];
  readonly items: readonly EffectiveItem[];
  /** The ledger of the sale, oldest first (`adjusted_at`, `id`). */
  readonly adjustments: readonly AdjustmentRow[];
}

function assemble(
  saleId: string,
  payments: readonly PaymentRow[],
  items: readonly ItemRow[],
  adjustments: readonly AdjustmentRow[],
): EffectiveSaleFigures {
  const folded = foldLedger(
    {
      payments: payments.map((payment) => ({
        id: payment.id,
        payment_method_id: payment.method.id,
        collected_by_employee_id: payment.collected_by_employee_id,
      })),
      items,
    },
    adjustments,
  );
  const methods = new Map<string, PaymentMethodRef>();
  for (const payment of payments) methods.set(payment.method.id, payment.method);
  for (const row of adjustments) {
    if (row.new_method !== null) methods.set(row.new_method.id, row.new_method);
  }
  const foldedPayments = new Map(folded.payments.map((entry) => [entry.payment_id, entry]));
  const foldedItems = new Map(folded.items.map((entry) => [entry.sale_item_id, entry]));
  return {
    sale_id: saleId,
    payments: payments.map((payment) => {
      const effective = foldedPayments.get(payment.id);
      return {
        ...payment,
        effective_method: methods.get(effective?.payment_method_id ?? '') ?? payment.method,
        effective_collected_by_employee_id:
          effective?.collected_by_employee_id ?? payment.collected_by_employee_id,
      };
    }),
    items: items.map((item) => ({
      ...item,
      effective_performed_by_employee_id:
        foldedItems.get(item.id)?.performed_by_employee_id ?? item.performed_by_employee_id,
    })),
    adjustments,
  };
}

/** The rows of `rows` per sale id, in the order given. */
function groupBySale<T extends { readonly sale_id: string }>(rows: readonly T[]): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const group = groups.get(row.sale_id);
    if (group === undefined) groups.set(row.sale_id, [row]);
    else group.push(row);
  }
  return groups;
}

@Injectable()
export class EffectiveSale {
  constructor(
    private readonly payments: PaymentsRepository,
    private readonly items: SaleItemsRepository,
    private readonly ledger: SaleAdjustmentsRepository,
  ) {}

  async of(db: Tx, saleId: string): Promise<EffectiveSaleFigures> {
    const payments = await this.payments.ofSale(db, saleId);
    const items = await this.items.ofSale(db, saleId);
    const adjustments = await this.ledger.ofSale(db, saleId);
    return assemble(saleId, payments, items, adjustments);
  }

  /**
   * A set of sales in three reads. More than EFFECTIVE_SALES_BATCH_MAX ids is a programming error: it
   * throws before any query and the caller chunks. The result holds one entry per distinct id.
   */
  async ofMany(db: Tx, saleIds: readonly string[]): Promise<Map<string, EffectiveSaleFigures>> {
    if (saleIds.length > EFFECTIVE_SALES_BATCH_MAX) {
      throw new Error(
        `EffectiveSale.ofMany: ${saleIds.length} ids, at most ${EFFECTIVE_SALES_BATCH_MAX} per call`,
      );
    }
    const ids = [...new Set(saleIds)];
    const result = new Map<string, EffectiveSaleFigures>();
    if (ids.length === 0) return result;
    const payments = await this.payments.ofSales(db, ids);
    const items = await this.items.ofSales(db, ids);
    const adjustments = await this.ledger.ofSales(db, ids);
    const paymentsOf = groupBySale(payments);
    const itemsOf = groupBySale(items);
    const adjustmentsOf = groupBySale(adjustments);
    for (const id of ids) {
      result.set(
        id,
        assemble(id, paymentsOf.get(id) ?? [], itemsOf.get(id) ?? [], adjustmentsOf.get(id) ?? []),
      );
    }
    return result;
  }
}
