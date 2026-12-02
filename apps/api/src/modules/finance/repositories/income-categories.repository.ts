import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';
import type { ExistingCategory } from '../seed/category-presets.js';

// Table `income_categories` (DB Part 7 v1.2), written only by `finance` (ADR-001 rule 1): the base seed
// here; the P7.CAT.07 – 12 reads and writes with A2.

/** The members an insert stores. */
export interface IncomeCategoryInsert {
  readonly id: string;
  readonly company_id: string;
  readonly name_mm: string;
  readonly name_en: string | null;
  readonly sort_order: number;
  readonly status: number;
}

@Injectable()
export class IncomeCategoriesRepository {
  async insert(tx: Tx, row: IncomeCategoryInsert, at: Date): Promise<void> {
    await tx.income_categories.create({ data: { ...row, created_at: at, updated_at: at } });
  }

  /** The highest `sort_order` of the non-archived rows; 0 when there is none. */
  async highestSortOrder(tx: Tx, companyId: string): Promise<number> {
    const { _max: max } = await tx.income_categories.aggregate({
      where: { company_id: companyId, archived_at: null },
      _max: { sort_order: true },
    });
    return max.sort_order ?? 0;
  }

  /** The non-archived rows with one of these Myanmar names (at most one each — the unique index). */
  async byName(tx: Tx, companyId: string, names: readonly string[]): Promise<ExistingCategory[]> {
    const rows = await tx.income_categories.findMany({
      where: { company_id: companyId, archived_at: null, name_mm: { in: [...names] } },
      select: { id: true, name_mm: true, status: true },
      take: names.length,
    });
    return rows.map((row) => ({ ...row, system_code: null }));
  }
}
