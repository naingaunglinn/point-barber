import { SaleAdjustmentType, SaleItemLineType } from '@point/shared';

// The pure fold of EffectiveSale (P4-RULE-15 · design D4 / D5): the stored method, collector and
// performer after the ledger of `sale_adjustments`. No I/O, no clock. Per payment the latest type 1 row
// decides the method and the latest type 3 row the collector; per SERVICE line the latest type 2 row
// decides the performer; "latest" is the greatest (`adjusted_at`, `id`). A row of another payment or
// line, of type 9, or of a line that is not a SERVICE line changes nothing. The stored values are never
// modified. The consumers that read the ledger in SQL (`DISTINCT ON` / `LEFT JOIN LATERAL … ORDER BY
// adjusted_at DESC, id DESC`) must give the same result as this function on the shared test vector
// (apps/api/test/vectors/fold-ledger-vectors.ts).

export interface StoredPayment {
  readonly id: string;
  readonly payment_method_id: string;
  readonly collected_by_employee_id: string;
}

export interface StoredItem {
  readonly id: string;
  readonly line_type: number;
  readonly performed_by_employee_id: string | null;
}

/** The members of a `sale_adjustments` row the fold reads. */
export interface LedgerRow {
  readonly id: string;
  readonly adjustment_type: number;
  readonly payment_id: string | null;
  readonly sale_item_id: string | null;
  readonly new_payment_method_id: string | null;
  readonly new_employee_id: string | null;
  readonly adjusted_at: Date;
}

export interface EffectivePaymentIds {
  readonly payment_id: string;
  readonly payment_method_id: string;
  readonly collected_by_employee_id: string;
}

export interface EffectiveItemIds {
  readonly sale_item_id: string;
  readonly performed_by_employee_id: string | null;
}

export interface FoldedLedger {
  readonly payments: readonly EffectivePaymentIds[];
  readonly items: readonly EffectiveItemIds[];
}

/**
 * Oldest first: (`adjusted_at`, `id`). A JavaScript Date holds milliseconds while the column holds
 * microseconds, so a pair of rows in one millisecond is ordered by id here; the repositories read the
 * rows in the database's order and a pair of corrections of one payment is seconds apart in practice.
 */
export function ledgerOrder(a: LedgerRow, b: LedgerRow): number {
  const byTime = a.adjusted_at.getTime() - b.adjusted_at.getTime();
  if (byTime !== 0) return byTime;
  if (a.id === b.id) return 0;
  return a.id < b.id ? -1 : 1;
}

export function foldLedger(
  stored: { readonly payments: readonly StoredPayment[]; readonly items: readonly StoredItem[] },
  rows: readonly LedgerRow[],
): FoldedLedger {
  const methods = new Map<string, string>();
  const collectors = new Map<string, string>();
  const performers = new Map<string, string>();
  const serviceLines = new Set(
    stored.items
      .filter((item) => item.line_type === SaleItemLineType.SERVICE)
      .map((item) => item.id),
  );
  // A later row of the same target overwrites the earlier one, so the greatest (adjusted_at, id) wins.
  for (const row of [...rows].sort(ledgerOrder)) {
    if (row.adjustment_type === SaleAdjustmentType.PAYMENT_METHOD) {
      if (row.payment_id !== null && row.new_payment_method_id !== null)
        methods.set(row.payment_id, row.new_payment_method_id);
    } else if (row.adjustment_type === SaleAdjustmentType.COLLECTED_BY) {
      if (row.payment_id !== null && row.new_employee_id !== null)
        collectors.set(row.payment_id, row.new_employee_id);
    } else if (row.adjustment_type === SaleAdjustmentType.PERFORMER) {
      if (
        row.sale_item_id !== null &&
        row.new_employee_id !== null &&
        serviceLines.has(row.sale_item_id)
      )
        performers.set(row.sale_item_id, row.new_employee_id);
    }
  }
  return {
    payments: stored.payments.map((payment) => ({
      payment_id: payment.id,
      payment_method_id: methods.get(payment.id) ?? payment.payment_method_id,
      collected_by_employee_id: collectors.get(payment.id) ?? payment.collected_by_employee_id,
    })),
    items: stored.items.map((item) => ({
      sale_item_id: item.id,
      performed_by_employee_id: performers.get(item.id) ?? item.performed_by_employee_id,
    })),
  };
}
