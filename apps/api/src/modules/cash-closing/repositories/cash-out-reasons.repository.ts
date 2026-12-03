import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';

// Table `cash_out_reasons` (DB Part 7 v1.2), written only by `cash-closing` (ADR-001 rule 1 ·
// add-finance-master-lists design D1): the base seed here; the P7.COR.01 – 06 reads and writes with A3.

/**
 * The members an insert stores. `system_code` (the system reason ④ — owner CM6) is stored once the
 * column exists: task 1.10, which waits for DB Part 7 v1.3 (proposal L1).
 */
export interface CashOutReasonInsert {
  readonly id: string;
  readonly company_id: string;
  readonly name_mm: string;
  readonly name_en: string | null;
  readonly accounting_type: number;
  readonly expense_category_id: string | null;
  readonly receivable_kind: number | null;
  readonly sort_order: number;
  readonly status: number;
}

@Injectable()
export class CashOutReasonsRepository {
  async insert(tx: Tx, row: CashOutReasonInsert, at: Date): Promise<void> {
    await tx.cash_out_reasons.create({ data: { ...row, created_at: at, updated_at: at } });
  }

  /** Every reason of the company, archived rows included — counted in SQL, no row list. */
  count(tx: Tx, companyId: string): Promise<number> {
    return tx.cash_out_reasons.count({ where: { company_id: companyId } });
  }

  /** The reason of an id, archived rows included; null when none. */
  byId(db: Tx, id: string) {
    return db.cash_out_reasons.findUnique({ where: { id } });
  }

  /** The reasons of several ids, archived rows included, in one statement. */
  byIds(db: Tx, ids: readonly string[]) {
    return db.cash_out_reasons.findMany({ where: { id: { in: [...ids] } } });
  }

  /** The reason row locked `FOR SHARE` until commit (a concurrent edit of the reason waits); null when none. */
  async lockShared(tx: Tx, id: string) {
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM cash_out_reasons WHERE id = ${id}::uuid FOR SHARE`;
    return locked.length === 0 ? null : this.byId(tx, id);
  }
}
