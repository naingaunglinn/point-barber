import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';
import type { ExistingCategory } from '../seed/category-presets.js';

// Table `expense_categories` (DB Part 7 v1.2), written only by `finance` (ADR-001 rule 1 ·
// add-finance-master-lists design D1): the base seed here; the P7.CAT.01 – 06 reads and writes with A2.

/** The members an insert stores. */
export interface ExpenseCategoryInsert {
  readonly id: string;
  readonly company_id: string;
  readonly name_mm: string;
  readonly name_en: string | null;
  readonly system_code: number | null;
  readonly sort_order: number;
  readonly status: number;
}

@Injectable()
export class ExpenseCategoriesRepository {
  async insert(tx: Tx, row: ExpenseCategoryInsert, at: Date): Promise<void> {
    await tx.expense_categories.create({ data: { ...row, created_at: at, updated_at: at } });
  }

  /** The `system_code` values the company holds, archived rows included (a system row is never archived). */
  async codes(tx: Tx, companyId: string): Promise<number[]> {
    const rows = await tx.expense_categories.findMany({
      where: { company_id: companyId, system_code: { not: null } },
      select: { system_code: true },
      take: 3,
    });
    return rows.flatMap((row) => (row.system_code === null ? [] : [row.system_code]));
  }

  /** The highest `sort_order` of the non-archived rows; 0 when there is none. */
  async highestSortOrder(tx: Tx, companyId: string): Promise<number> {
    const { _max: max } = await tx.expense_categories.aggregate({
      where: { company_id: companyId, archived_at: null },
      _max: { sort_order: true },
    });
    return max.sort_order ?? 0;
  }

  /** The non-archived rows with one of these Myanmar names (at most one each — the unique index). */
  byNames(tx: Tx, companyId: string, names: readonly string[]): Promise<ExistingCategory[]> {
    return tx.expense_categories.findMany({
      where: { company_id: companyId, archived_at: null, name_mm: { in: [...names] } },
      select: { id: true, name_mm: true, status: true, system_code: true },
      take: names.length,
    });
  }

  /** The id of the company's category with this `system_code`; null when there is none. */
  async idBySystemCode(tx: Tx, companyId: string, code: number): Promise<string | null> {
    const row = await tx.expense_categories.findFirst({
      where: { company_id: companyId, system_code: code },
      select: { id: true },
    });
    return row?.id ?? null;
  }
}
