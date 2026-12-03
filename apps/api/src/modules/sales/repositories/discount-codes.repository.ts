import { Injectable } from '@nestjs/common';
import {
  DiscountCodeStatus,
  DiscountScope,
  type Mmk,
  SaleStatus,
  businessDateOf,
  moneyFromWire,
} from '@point/shared';
import { z } from 'zod';

import { Prisma } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../../common/database/prisma.service.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { TransactionScope } from '../../../common/database/transaction-scope.js';
import { READ_ROW_CEILING, assertWithinCeiling } from '../../../common/limits.js';

// The only file that reads or writes `discount_codes` and `discount_code_branches` (add-discount-codes
// design D1 / D6 · ADR-001 rule 1). Every read is bounded: a page asks `take: limit + 1`, the checkout
// list the ceiling (CG-PERF-02). The reads take the caller's client; locks and writes the transaction.

/** A stored code; the two validity dates are `YYYY-MM-DD` business dates (D-PLT-15). */
export interface DiscountCodeRow {
  readonly id: string;
  readonly code: string;
  readonly name_mm: string;
  readonly name_en: string | null;
  readonly discount_type: number;
  readonly discount_percent: number | null;
  readonly discount_amount: Mmk | null;
  readonly is_public: boolean;
  readonly once_per_customer: boolean;
  readonly max_uses: number | null;
  readonly scope_type: number;
  readonly valid_from: string | null;
  readonly valid_to: string | null;
  readonly status: number;
  readonly created_by_user_id: string;
  readonly created_at: Date;
  readonly updated_at: Date;
  readonly archived_at: Date | null;
}

/** The members a create or an edit writes (`valid_*` as dates, money as whole kyats). */
export interface DiscountCodeWrite {
  readonly code?: string;
  readonly name_mm?: string;
  readonly name_en?: string | null;
  readonly discount_type?: number;
  readonly discount_percent?: number | null;
  readonly discount_amount?: number | null;
  readonly is_public?: boolean;
  readonly once_per_customer?: boolean;
  readonly max_uses?: number | null;
  readonly scope_type?: number;
  readonly valid_from?: string | null;
  readonly valid_to?: string | null;
  readonly status?: number;
}

export interface DiscountCodeFilter {
  readonly statuses: readonly number[];
  readonly includeArchived: boolean;
  readonly isPublic?: boolean;
  readonly branchId?: string;
  readonly q?: string;
  /** The id after which the page continues (the cursor). */
  readonly after?: string;
  readonly take: number;
}

const SELECT = {
  id: true,
  code: true,
  name_mm: true,
  name_en: true,
  discount_type: true,
  discount_percent: true,
  discount_amount: true,
  is_public: true,
  once_per_customer: true,
  max_uses: true,
  scope_type: true,
  valid_from: true,
  valid_to: true,
  status: true,
  created_by_user_id: true,
  created_at: true,
  updated_at: true,
  archived_at: true,
} as const;
const COLUMNS = Prisma.raw(Object.keys(SELECT).join(', '));

const rowSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  name_mm: z.string(),
  name_en: z.string().nullable(),
  discount_type: z.int(),
  discount_percent: z.int().nullable(),
  discount_amount: z.bigint().nullable(),
  is_public: z.boolean(),
  once_per_customer: z.boolean(),
  max_uses: z.int().nullable(),
  scope_type: z.int(),
  valid_from: z.date().nullable(),
  valid_to: z.date().nullable(),
  status: z.int(),
  created_by_user_id: z.uuid(),
  created_at: z.date(),
  updated_at: z.date(),
  archived_at: z.date().nullable(),
});
type Stored = z.infer<typeof rowSchema>;

// A DATE column arrives as UTC midnight; its business date is the same calendar day (CG-TIME-02).
const rowOf = (row: Stored): DiscountCodeRow => ({
  ...row,
  discount_amount: row.discount_amount === null ? null : (row.discount_amount as Mmk),
  valid_from: row.valid_from === null ? null : businessDateOf(row.valid_from),
  valid_to: row.valid_to === null ? null : businessDateOf(row.valid_to),
});
const dateColumn = (value: string | null | undefined): Date | null | undefined =>
  value === null || value === undefined ? value : new Date(`${value}T00:00:00.000Z`);

/** `\`, `%` and `_` are plain characters in a search (API-DATA-08). */
export const escapeLike = (text: string): string => text.replace(/[\\%_]/g, (char) => `\\${char}`);

/** The Prisma `data` of the members given; money as bigint. */
function dataOf(write: DiscountCodeWrite) {
  const { valid_from: from, valid_to: to, discount_amount: amount, ...rest } = write;
  return {
    ...rest,
    ...(from === undefined ? {} : { valid_from: dateColumn(from) }),
    ...(to === undefined ? {} : { valid_to: dateColumn(to) }),
    ...(amount === undefined
      ? {}
      : { discount_amount: amount === null ? null : moneyFromWire(amount) }),
  };
}

@Injectable()
export class DiscountCodesRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** The caller's transaction when one is open, else the read client. */
  private get db() {
    return TransactionScope.current()?.tx ?? this.prisma;
  }

  /** P4.DSC.01 in the one order `(code, id)` with a keyset cursor; `take` rows at most. */
  async list(companyId: string, filter: DiscountCodeFilter): Promise<DiscountCodeRow[]> {
    const where = [
      Prisma.sql`company_id = ${companyId}::uuid`,
      Prisma.sql`status = ANY(${[...filter.statuses]}::smallint[])`,
    ];
    if (!filter.includeArchived) where.push(Prisma.sql`archived_at IS NULL`);
    if (filter.isPublic !== undefined) where.push(Prisma.sql`is_public = ${filter.isPublic}`);
    if (filter.branchId !== undefined) {
      where.push(Prisma.sql`(scope_type = ${DiscountScope.ALL_BRANCHES} OR id IN (
        SELECT discount_code_id FROM discount_code_branches WHERE branch_id = ${filter.branchId}::uuid))`);
    }
    if (filter.q !== undefined && filter.q !== '') {
      const like = `%${escapeLike(filter.q)}%`;
      where.push(
        Prisma.sql`(code ILIKE ${like} OR name_mm ILIKE ${like} OR name_en ILIKE ${like})`,
      );
    }
    if (filter.after !== undefined) {
      where.push(Prisma.sql`(code COLLATE "C", id) > (
        SELECT code COLLATE "C", id FROM discount_codes WHERE id = ${filter.after}::uuid)`);
    }
    const rows = await this.prisma.$queryRaw<unknown[]>`
      SELECT ${COLUMNS} FROM discount_codes
      WHERE ${Prisma.join(where, ' AND ')}
      ORDER BY code COLLATE "C", id
      LIMIT ${filter.take}`;
    return rows.map((row) => rowOf(rowSchema.parse(row)));
  }

  /** One code of the company, archived or not; null when there is none. */
  async byId(companyId: string, id: string): Promise<DiscountCodeRow | null> {
    const row = await this.db.discount_codes.findFirst({
      where: { id, company_id: companyId },
      select: SELECT,
    });
    return row === null ? null : rowOf(row);
  }

  /** The company's code locked FOR UPDATE until commit (design D3); null when there is none. */
  async lockById(tx: Tx, companyId: string, id: string): Promise<DiscountCodeRow | null> {
    const rows = await tx.$queryRaw<unknown[]>`
      SELECT ${COLUMNS} FROM discount_codes
      WHERE id = ${id}::uuid AND company_id = ${companyId}::uuid FOR UPDATE`;
    return rows.length === 0 ? null : rowOf(rowSchema.parse(rows[0]));
  }

  /** The number of FINISHED sales of each code (design D6), one grouped read over `ids`. */
  async usedCounts(ids: readonly string[]): Promise<Map<string, number>> {
    if (ids.length === 0) return new Map();
    const rows = await this.db.$queryRaw<{ discount_code_id: string; used: number }[]>`
      SELECT discount_code_id, count(*)::int AS used FROM sales
      WHERE status = ${SaleStatus.FINISHED} AND discount_code_id = ANY(${[...ids]}::uuid[])
      GROUP BY discount_code_id`;
    return new Map(rows.map((row) => [row.discount_code_id, row.used]));
  }

  /** The branch ids of each code, sorted. */
  async branchIdsOf(ids: readonly string[]): Promise<Map<string, string[]>> {
    const result = new Map<string, string[]>();
    if (ids.length === 0) return result;
    const rows = await this.db.discount_code_branches.findMany({
      where: { discount_code_id: { in: [...ids] } },
      select: { discount_code_id: true, branch_id: true },
      orderBy: [{ discount_code_id: 'asc' }, { branch_id: 'asc' }],
      take: READ_ROW_CEILING + 1,
    });
    for (const row of assertWithinCeiling(rows, 'DiscountCodesRepository.branchIdsOf')) {
      result.set(row.discount_code_id, [
        ...(result.get(row.discount_code_id) ?? []),
        row.branch_id,
      ]);
    }
    return result;
  }

  async insert(
    tx: Tx,
    row: DiscountCodeWrite & {
      readonly id: string;
      readonly company_id: string;
      readonly created_by_user_id: string;
      readonly at: Date;
    },
  ): Promise<DiscountCodeRow> {
    const { at, ...members } = row;
    const created = await tx.discount_codes.create({
      data: {
        ...(dataOf(members) as Prisma.discount_codesUncheckedCreateInput),
        created_at: at,
        updated_at: at,
      },
      select: SELECT,
    });
    return rowOf(created);
  }

  /** Writes exactly the given members and `updated_at`. */
  async update(tx: Tx, id: string, write: DiscountCodeWrite, at: Date): Promise<DiscountCodeRow> {
    const row = await tx.discount_codes.update({
      where: { id },
      data: { ...dataOf(write), updated_at: at },
      select: SELECT,
    });
    return rowOf(row);
  }

  /** P4.DSC.06 / 07 — sets or clears `archived_at`; nothing is deleted (D-DAT-05). */
  async setArchived(
    tx: Tx,
    id: string,
    archivedAt: Date | null,
    at: Date,
  ): Promise<DiscountCodeRow> {
    const row = await tx.discount_codes.update({
      where: { id },
      data: { archived_at: archivedAt, updated_at: at },
      select: SELECT,
    });
    return rowOf(row);
  }

  /** The branch set of a code becomes `ids`: the rows left out are deleted, the new ones added. */
  async replaceBranches(
    tx: Tx,
    codeId: string,
    ids: readonly string[],
    newRowIds: () => string,
    at: Date,
  ): Promise<void> {
    // hard-delete: D-DAT-05 — `discount_code_branches` is configuration, not a transactional row (owner 19/Nov/2026, point-sdd #40 comment 6999872108, item 5)
    await tx.discount_code_branches.deleteMany({
      where: { discount_code_id: codeId, branch_id: { notIn: [...ids] } },
    });
    await tx.discount_code_branches.createMany({
      data: ids.map((branchId) => ({
        id: newRowIds(),
        discount_code_id: codeId,
        branch_id: branchId,
        created_at: at,
      })),
      skipDuplicates: true,
    });
  }

  /** P4.DSC.02 — the internal codes valid on `date` at the branch; the service drops the exhausted. */
  async available(companyId: string, branchId: string, date: string): Promise<DiscountCodeRow[]> {
    const rows = await this.prisma.$queryRaw<unknown[]>`
      SELECT ${COLUMNS} FROM discount_codes
      WHERE company_id = ${companyId}::uuid AND status = ${DiscountCodeStatus.ACTIVE} AND archived_at IS NULL
        AND is_public = false
        AND (valid_from IS NULL OR valid_from <= ${date}::date)
        AND (valid_to IS NULL OR valid_to >= ${date}::date)
        AND (scope_type = ${DiscountScope.ALL_BRANCHES} OR id IN (
          SELECT discount_code_id FROM discount_code_branches WHERE branch_id = ${branchId}::uuid))
      ORDER BY code COLLATE "C", id
      LIMIT ${READ_ROW_CEILING + 1}`;
    return assertWithinCeiling(rows, 'DiscountCodesRepository.available').map((row) =>
      rowOf(rowSchema.parse(row)),
    );
  }
}
