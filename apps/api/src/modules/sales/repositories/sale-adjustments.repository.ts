import { Injectable } from '@nestjs/common';
import {
  EFFECTIVE_LEDGER_ROWS_MAX,
  SALE_ADJUSTMENTS_READ_MAX,
  SaleAdjustmentType,
} from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import type { LedgerRow } from '../effective/fold-ledger.js';
import type { PaymentMethodRef } from './payments.repository.js';

// The adjustment ledger `sale_adjustments` (Part 4 — the sales module owns it; design D3 / D5). A row is
// never updated or deleted (D-DAT-05). The reads are bounded: a sale's ledger grows only by Admin
// actions, so a longer result is a defect that answers 500, never a cut list (CG-PERF-02).

/** A ledger row as the readers need it: the fold's members and the text, the author, the new method. */
export interface AdjustmentRow extends LedgerRow {
  readonly sale_id: string;
  readonly reason: string;
  readonly adjusted_by_user_id: string;
  readonly new_method: PaymentMethodRef | null;
}

export interface NewAdjustment {
  readonly id: string;
  readonly sale_id: string;
  readonly adjustment_type: SaleAdjustmentType;
  readonly payment_id: string | null;
  readonly sale_item_id: string | null;
  readonly new_payment_method_id: string | null;
  readonly new_employee_id: string | null;
  readonly reason: string;
  readonly adjusted_by_user_id: string;
}

const ROW = {
  id: true,
  sale_id: true,
  adjustment_type: true,
  payment_id: true,
  sale_item_id: true,
  new_payment_method_id: true,
  new_employee_id: true,
  reason: true,
  adjusted_by_user_id: true,
  adjusted_at: true,
  payment_methods: {
    select: {
      id: true,
      code: true,
      name_mm: true,
      name_en: true,
      kind: true,
      is_cash: true,
      requires_verification: true,
    },
  },
} as const;

/** Oldest first — the order the ledger is folded in (P4-RULE-15). */
const OLDEST_FIRST = [{ adjusted_at: 'asc' }, { id: 'asc' }] as const;

function toRow({
  payment_methods,
  ...row
}: Omit<AdjustmentRow, 'new_method'> & {
  payment_methods: PaymentMethodRef | null;
}): AdjustmentRow {
  return { ...row, new_method: payment_methods };
}

@Injectable()
export class SaleAdjustmentsRepository {
  /**
   * One ledger row. `adjusted_at` is not written: the column default `now()` is what the database
   * check `payments_flag_copy_allowed` compares, so the injected Clock must not supply it (design D3
   * step 8).
   */
  async insert(tx: Tx, row: NewAdjustment): Promise<void> {
    await tx.sale_adjustments.create({ data: row });
  }

  /** The ledger of one sale, oldest first; more than SALE_ADJUSTMENTS_READ_MAX rows is a defect. */
  async ofSale(db: Tx, saleId: string): Promise<AdjustmentRow[]> {
    const rows = await db.sale_adjustments.findMany({
      where: { sale_id: saleId },
      orderBy: [...OLDEST_FIRST],
      take: SALE_ADJUSTMENTS_READ_MAX + 1,
      select: ROW,
    });
    if (rows.length > SALE_ADJUSTMENTS_READ_MAX) {
      throw new Error(`sale_adjustments of a sale: more than ${SALE_ADJUSTMENTS_READ_MAX} rows`);
    }
    return rows.map(toRow);
  }

  /** The ledger of a set of sales in one read; more than EFFECTIVE_LEDGER_ROWS_MAX rows is a defect. */
  async ofSales(db: Tx, saleIds: readonly string[]): Promise<AdjustmentRow[]> {
    const rows = await db.sale_adjustments.findMany({
      where: { sale_id: { in: [...saleIds] } },
      orderBy: [{ sale_id: 'asc' }, ...OLDEST_FIRST],
      take: EFFECTIVE_LEDGER_ROWS_MAX + 1,
      select: ROW,
    });
    if (rows.length > EFFECTIVE_LEDGER_ROWS_MAX) {
      throw new Error(`sale_adjustments of a set: more than ${EFFECTIVE_LEDGER_ROWS_MAX} rows`);
    }
    return rows.map(toRow);
  }

  /** The latest type 9 row of a sale — the natural-key replay of a note (design D4). */
  latestType9(
    db: Tx,
    saleId: string,
  ): Promise<{ id: string; reason: string; adjusted_by_user_id: string } | null> {
    return db.sale_adjustments.findFirst({
      where: { sale_id: saleId, adjustment_type: SaleAdjustmentType.OTHER },
      orderBy: [{ adjusted_at: 'desc' }, { id: 'desc' }],
      select: { id: true, reason: true, adjusted_by_user_id: true },
    });
  }
}
