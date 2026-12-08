import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { READ_ROW_CEILING, assertWithinCeiling } from '../../../common/limits.js';

// The table `payroll_line_categories` (Part 5 · D-PAYR-03 · F-P5-03), owned by `payroll`. A category is
// never deleted: archive sets `archived_at` (P5.CAT.04). Names are company master data, not pay amounts.

export interface PayrollCategoryRow {
  readonly id: string;
  readonly name_mm: string;
  readonly name_en: string | null;
  readonly kind: number;
  readonly system_code: number | null;
  readonly sort_order: number;
  readonly status: number;
  readonly archived_at: Date | null;
  readonly updated_at: Date;
}

export interface PayrollCategoryInsert {
  readonly id: string;
  readonly company_id: string;
  readonly name_mm: string;
  readonly name_en: string | null;
  readonly kind: number;
  readonly sort_order: number;
}

/** A system row of the seed (codes 1 – 8, design D8); ACTIVE. */
export interface PayrollSystemCategoryInsert extends PayrollCategoryInsert {
  readonly system_code: number;
}

/** The members a PATCH, an archive or a restore may write (P5.CAT.03 – 05); `kind` is never among them. */
export interface PayrollCategoryMembers {
  readonly name_mm?: string;
  readonly name_en?: string | null;
  readonly status?: number;
  readonly sort_order?: number;
  readonly archived_at?: Date | null;
}

const SELECT = {
  id: true,
  name_mm: true,
  name_en: true,
  kind: true,
  system_code: true,
  sort_order: true,
  status: true,
  archived_at: true,
  updated_at: true,
} as const;

@Injectable()
export class PayrollCategoriesRepository {
  find(db: Tx, id: string): Promise<PayrollCategoryRow | null> {
    return db.payroll_line_categories.findUnique({ where: { id }, select: SELECT });
  }

  /** The category when it is ACTIVE and not archived — the one a new payroll line may use; else null. */
  findActive(db: Tx, id: string): Promise<PayrollCategoryRow | null> {
    return db.payroll_line_categories.findFirst({
      where: { id, status: 1, archived_at: null },
      select: SELECT,
    });
  }

  /** The system category with this code (1 – 8); the DB keeps it ACTIVE and not archived. Null when unseeded. */
  findBySystemCode(db: Tx, systemCode: number): Promise<PayrollCategoryRow | null> {
    return db.payroll_line_categories.findFirst({
      where: { system_code: systemCode },
      select: SELECT,
    });
  }

  /**
   * P5.CAT.01 — `sort_order`, then `name_mm`, then `id`. One row past the ceiling is read, so a set over
   * `READ_ROW_CEILING` throws instead of being cut (CG-PERF-02).
   */
  async list(
    db: Tx,
    filter: {
      readonly kind: number | undefined;
      readonly statuses: readonly number[];
      readonly includeArchived: boolean;
    },
  ): Promise<PayrollCategoryRow[]> {
    const rows = await db.payroll_line_categories.findMany({
      where: {
        status: { in: [...filter.statuses] },
        ...(filter.kind === undefined ? {} : { kind: filter.kind }),
        ...(filter.includeArchived ? {} : { archived_at: null }),
      },
      orderBy: [{ sort_order: 'asc' }, { name_mm: 'asc' }, { id: 'asc' }],
      take: READ_ROW_CEILING + 1,
      select: SELECT,
    });
    return assertWithinCeiling(rows, 'payroll categories list');
  }

  /** The category locked `FOR UPDATE` until commit (design D1 — update, archive, restore); null when none. */
  async lockById(tx: Tx, id: string): Promise<PayrollCategoryRow | null> {
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM payroll_line_categories WHERE id = ${id}::uuid FOR UPDATE`;
    return locked.length === 0 ? null : this.find(tx, id);
  }

  /** A non-archived category with this Myanmar name, other than `exceptId` (SA5). */
  async nameTaken(tx: Tx, nameMm: string, exceptId?: string): Promise<boolean> {
    const found = await tx.payroll_line_categories.findFirst({
      where: {
        name_mm: nameMm,
        archived_at: null,
        ...(exceptId === undefined ? {} : { id: { not: exceptId } }),
      },
      select: { id: true },
    });
    return found !== null;
  }

  /** The highest `sort_order` of the non-archived categories, or 0 (a new one goes last — SA4). */
  async maxSortOrder(tx: Tx): Promise<number> {
    const { _max: max } = await tx.payroll_line_categories.aggregate({
      where: { archived_at: null },
      _max: { sort_order: true },
    });
    return max.sort_order ?? 0;
  }

  async insert(tx: Tx, row: PayrollCategoryInsert, at: Date): Promise<void> {
    await tx.payroll_line_categories.create({
      data: { ...row, system_code: null, status: 1, created_at: at, updated_at: at },
    });
  }

  /** The system codes the company already has (the DB keeps a system row from being archived). */
  async systemCodes(tx: Tx, companyId: string): Promise<Set<number>> {
    const rows = await tx.payroll_line_categories.findMany({
      where: { company_id: companyId, system_code: { not: null } },
      select: { system_code: true },
    });
    return new Set(rows.map((row) => row.system_code).filter((code) => code !== null));
  }

  async insertSystem(tx: Tx, row: PayrollSystemCategoryInsert, at: Date): Promise<void> {
    await tx.payroll_line_categories.create({
      data: { ...row, status: 1, created_at: at, updated_at: at },
    });
  }

  /** The members given and `updated_at` = `at`; returns the whole row. */
  update(
    tx: Tx,
    id: string,
    members: PayrollCategoryMembers,
    at: Date,
  ): Promise<PayrollCategoryRow> {
    return tx.payroll_line_categories.update({
      where: { id },
      data: { ...members, updated_at: at },
      select: SELECT,
    });
  }
}
