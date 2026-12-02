import { Injectable } from '@nestjs/common';
import { AdjustmentReasonStatus } from '@point/shared';
import { z } from 'zod';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { READ_ROW_CEILING, assertWithinCeiling } from '../../../common/limits.js';

// Table `stock_adjustment_reasons` (DB Part 6 v1.2 — D-STK-05), written only by `inventory` (ADR-001 rule 1
// · add-product-lines design D1): the base-seed step of the write-off reason and its row lock, and the
// reads and writes of the reasons endpoints of add-product-catalogue (P6.RSN.01 – 05, design D4 / D5 / D7).
// A reason is never archived or deleted: it is disabled (D-STK-05), so no query here filters on `archived_at`.

const idRow = z.object({ id: z.uuid() });
const statusRow = z.object({ status: z.number() });

/** A stored reason; `used_by_setting` is null until `add-product-lines` (#57 — PC8 ★). */
export interface AdjustmentReasonRow {
  readonly id: string;
  readonly name_mm: string;
  readonly name_en: string | null;
  readonly sort_order: number;
  /** `stock_adjustment_reasons_status_chk`: 0 INACTIVE · 1 ACTIVE. */
  readonly status: number;
  readonly updated_at: Date;
}

/** The members a create or an edit writes; a member left out is not written. */
export interface AdjustmentReasonWrite {
  readonly name_mm?: string;
  readonly name_en?: string | null;
  readonly sort_order?: number;
  readonly status?: number;
}

/** What a read needs of a database handle: the caller's transaction or the read client. */
type Db = Pick<Tx, '$queryRaw'>;

const reasonRow = z.object({
  id: z.uuid(),
  name_mm: z.string(),
  name_en: z.string().nullable(),
  sort_order: z.int(),
  status: z.int(),
  updated_at: z.date(),
});
const nextRow = z.object({ next: z.int() });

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

  /**
   * P6.RSN.01 in the one order of design D5: `sort_order`, `name_mm` (Myanmar collation, AD-L10N-08), `id`.
   * A short master list: no paging, a ceiling read (CG-PERF-02).
   */
  async list(
    db: Db,
    companyId: string,
    statuses: readonly number[],
  ): Promise<AdjustmentReasonRow[]> {
    const rows = await db.$queryRaw<unknown[]>`
      SELECT id, name_mm, name_en, sort_order, status, updated_at FROM stock_adjustment_reasons
      WHERE company_id = ${companyId}::uuid AND status = ANY(${[...statuses]}::smallint[])
      ORDER BY sort_order, name_mm COLLATE "my-x-icu", id
      LIMIT ${READ_ROW_CEILING + 1}`;
    return assertWithinCeiling(rows, 'StockAdjustmentReasonsRepository.list').map((row) =>
      reasonRow.parse(row),
    );
  }

  /** The company's reason; null when there is none. */
  async find(db: Db, companyId: string, id: string): Promise<AdjustmentReasonRow | null> {
    const rows = await db.$queryRaw<unknown[]>`
      SELECT id, name_mm, name_en, sort_order, status, updated_at FROM stock_adjustment_reasons
      WHERE id = ${id}::uuid AND company_id = ${companyId}::uuid`;
    return rows.length === 0 ? null : reasonRow.parse(rows[0]);
  }

  /** The company's reason locked FOR UPDATE until commit (design D4); null when there is none. */
  async lockById(tx: Tx, companyId: string, id: string): Promise<AdjustmentReasonRow | null> {
    const rows = await tx.$queryRaw<unknown[]>`
      SELECT id, name_mm, name_en, sort_order, status, updated_at FROM stock_adjustment_reasons
      WHERE id = ${id}::uuid AND company_id = ${companyId}::uuid FOR UPDATE`;
    return rows.length === 0 ? null : reasonRow.parse(rows[0]);
  }

  /**
   * Every reason of the company, disabled ones included, locked FOR UPDATE in `id` order (design D4 —
   * reorder), returned in list order; ceiling read.
   */
  async lockAll(tx: Tx, companyId: string): Promise<AdjustmentReasonRow[]> {
    const rows = await tx.$queryRaw<unknown[]>`
      SELECT id, name_mm, name_en, sort_order, status, updated_at FROM stock_adjustment_reasons
      WHERE company_id = ${companyId}::uuid
      ORDER BY id LIMIT ${READ_ROW_CEILING + 1} FOR UPDATE`;
    return assertWithinCeiling(rows, 'StockAdjustmentReasonsRepository.lockAll')
      .map((row) => reasonRow.parse(row))
      .sort((a, b) => a.sort_order - b.sort_order || (a.name_mm < b.name_mm ? -1 : 1));
  }

  /** PC1 · D7: the highest `sort_order` of all the company's reasons + 1 (no archive), or 1 when none. */
  async nextSortOrder(tx: Tx, companyId: string): Promise<number> {
    const rows = await tx.$queryRaw<unknown[]>`
      SELECT (coalesce(max(sort_order), 0) + 1)::int AS next FROM stock_adjustment_reasons
      WHERE company_id = ${companyId}::uuid`;
    return nextRow.parse(rows[0]).next;
  }

  /** Any reason of the company, disabled ones included, with this Myanmar name, other than `exceptId`. */
  async nameTaken(tx: Tx, companyId: string, nameMm: string, exceptId?: string): Promise<boolean> {
    const found = await tx.stock_adjustment_reasons.findFirst({
      where: {
        company_id: companyId,
        name_mm: nameMm,
        ...(exceptId === undefined ? {} : { id: { not: exceptId } }),
      },
      select: { id: true },
    });
    return found !== null;
  }

  /** A new ACTIVE reason; a taken Myanmar name violates `stock_adjustment_reasons_name` (→ 409). */
  async insert(
    tx: Tx,
    row: Required<Omit<AdjustmentReasonWrite, 'status'>> & {
      readonly id: string;
      readonly company_id: string;
      readonly at: Date;
    },
  ): Promise<void> {
    const { at, ...members } = row;
    await tx.stock_adjustment_reasons.create({
      data: { ...members, status: AdjustmentReasonStatus.ACTIVE, created_at: at, updated_at: at },
    });
  }

  /** Writes exactly the given members and `updated_at`. */
  async updateMembers(
    tx: Tx,
    id: string,
    members: AdjustmentReasonWrite,
    at: Date,
  ): Promise<void> {
    await tx.stock_adjustment_reasons.update({ where: { id }, data: { ...members, updated_at: at } });
  }
}
