import { Injectable } from '@nestjs/common';
import { z } from 'zod';

import type { Tx } from '../../../common/database/transaction-runner.js';

// Table `stock_adjustment_reasons` (DB Part 6 v1.2 — D-STK-05), written only by `inventory` (ADR-001 rule 1
// · add-product-lines design D1): the base-seed step of the write-off reason and its row lock. The
// reasons endpoints of add-product-catalogue (#55) read and write it through their own repository.

const idRow = z.object({ id: z.uuid() });
const statusRow = z.object({ status: z.number() });

/** The row the base seed writes (add-product-lines design D3). */
export interface WriteOffReasonSeed {
  readonly id: string;
  readonly company_id: string;
  readonly name_mm: string;
  readonly name_en: string;
}

@Injectable()
export class StockAdjustmentReasonsRepository {
  /**
   * Inserts the write-off reason, ACTIVE, `sort_order` = the company's highest + 1 — **no conflict
   * target**, so neither the id nor the unique (company, `name_mm`) can fail the start (Dev 2's review of
   * #51). True when a row was written.
   */
  async insertWriteOff(tx: Tx, seed: WriteOffReasonSeed, at: Date): Promise<boolean> {
    const rows = await tx.$queryRaw<unknown[]>`
      INSERT INTO stock_adjustment_reasons (id, company_id, name_mm, name_en, sort_order, status, created_at, updated_at)
      SELECT ${seed.id}::uuid, ${seed.company_id}::uuid, ${seed.name_mm}, ${seed.name_en},
             COALESCE(MAX(sort_order), 0) + 1, 1, ${at}, ${at}
      FROM stock_adjustment_reasons WHERE company_id = ${seed.company_id}::uuid
      ON CONFLICT DO NOTHING
      RETURNING id`;
    return rows.length > 0;
  }

  /** The id of the company's reason with this id, or null. */
  async findId(tx: Tx, companyId: string, id: string): Promise<string | null> {
    const rows = await tx.$queryRaw<unknown[]>`
      SELECT id FROM stock_adjustment_reasons WHERE id = ${id}::uuid AND company_id = ${companyId}::uuid`;
    return rows[0] === undefined ? null : idRow.parse(rows[0]).id;
  }

  /** The id of the company's reason that holds this Myanmar name, or null. */
  async findIdByName(tx: Tx, companyId: string, nameMm: string): Promise<string | null> {
    const rows = await tx.$queryRaw<unknown[]>`
      SELECT id FROM stock_adjustment_reasons WHERE company_id = ${companyId}::uuid AND name_mm = ${nameMm}`;
    return rows[0] === undefined ? null : idRow.parse(rows[0]).id;
  }

  /**
   * The reason row `FOR SHARE` (design D4): true only when it is the company's and ACTIVE (status 1). The
   * lock is held to the end of the caller's transaction, so a disable — which takes the row `FOR UPDATE` —
   * waits for the write that is checking it.
   */
  async lockActiveShared(tx: Tx, companyId: string, id: string): Promise<boolean> {
    const rows = await tx.$queryRaw<unknown[]>`
      SELECT status FROM stock_adjustment_reasons
      WHERE id = ${id}::uuid AND company_id = ${companyId}::uuid FOR SHARE`;
    return rows[0] !== undefined && statusRow.parse(rows[0]).status === 1;
  }
}
