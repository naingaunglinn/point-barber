import { Injectable } from '@nestjs/common';
import { SupplierStatus } from '@point/shared';
import { z } from 'zod';

import { likeText } from '../../../common/database/like-text.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { Prisma } from '../../../generated/prisma/client.js';

// The only writer of `suppliers` (ADR-001 rule 1 · module map · add-product-catalogue design D1 / D4 / D5).
// The list and the detail read with the read client or the caller's transaction; locks and writes take the
// caller's transaction. The list is raw SQL: Myanmar order needs the ICU collation `my-x-icu` (AD-L10N-08).

/** A stored supplier (`company_id` stays out of every answer). */
export interface SupplierRow {
  readonly id: string;
  readonly name: string;
  readonly phone: string | null;
  readonly address: string | null;
  readonly notes: string | null;
  /** `suppliers_status_chk`: 0 INACTIVE · 1 ACTIVE. */
  readonly status: number;
  readonly archived_at: Date | null;
  readonly created_at: Date;
  readonly updated_at: Date;
}

/** What a read needs of a database handle: the caller's transaction or the read client. */
type Db = Pick<Tx, '$queryRaw'>;

const COLUMNS = Prisma.sql`s.id, s.name, s.phone, s.address, s.notes, s.status, s.archived_at,
  s.created_at, s.updated_at`;

const rowSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  phone: z.string().nullable(),
  address: z.string().nullable(),
  notes: z.string().nullable(),
  status: z.int(),
  archived_at: z.date().nullable(),
  created_at: z.date(),
  updated_at: z.date(),
});
const countSchema = z.object({ n: z.int() });

/** The members a create or an edit writes; a member left out is not written. */
export interface SupplierWrite {
  readonly name?: string;
  readonly phone?: string | null;
  readonly address?: string | null;
  readonly notes?: string | null;
  readonly status?: number;
}

export interface SupplierListFilter {
  /** `status` of the request (default `[1]`). */
  readonly statuses: readonly number[];
  /** Archived rows are added when they match `statuses`. */
  readonly includeArchived: boolean;
  readonly q?: string;
  /** The id of the last row of the previous page (the keys are read from that row). */
  readonly after?: string;
  /** Rows wanted: the page size + 1, to know whether another page follows. */
  readonly take: number;
}

@Injectable()
export class SuppliersRepository {
  /**
   * P6.SUP.01 in the order of design D5 — `name` (collation `my-x-icu`), `id` — one page. The page after
   * `filter.after` starts after that row's keys, read in the same statement (keyset — API-DATA-05).
   */
  async list(db: Db, companyId: string, filter: SupplierListFilter): Promise<SupplierRow[]> {
    const after =
      filter.after === undefined
        ? Prisma.empty
        : Prisma.sql`AND EXISTS (
            SELECT 1 FROM suppliers a
            WHERE a.id = ${filter.after}::uuid AND a.company_id = ${companyId}::uuid
              AND (s.name COLLATE "my-x-icu", s.id) > (a.name, a.id))`;
    const rows = await db.$queryRaw<unknown[]>`
      SELECT ${COLUMNS} FROM suppliers s
      WHERE ${this.where(companyId, filter)} ${after}
      ORDER BY s.name COLLATE "my-x-icu", s.id
      LIMIT ${filter.take}`;
    return rows.map((row) => rowSchema.parse(row));
  }

  /** The `total` of a list: the rows of the filter, ignoring the cursor and the page size. */
  async count(db: Db, companyId: string, filter: SupplierListFilter): Promise<number> {
    const rows = await db.$queryRaw<unknown[]>`
      SELECT count(*)::int AS n FROM suppliers s WHERE ${this.where(companyId, filter)}`;
    return countSchema.parse(rows[0]).n;
  }

  /** The company's supplier; null when there is none (archived rows too). */
  async find(db: Db, companyId: string, id: string): Promise<SupplierRow | null> {
    const rows = await db.$queryRaw<unknown[]>`
      SELECT ${COLUMNS} FROM suppliers s WHERE s.id = ${id}::uuid AND s.company_id = ${companyId}::uuid`;
    return rows.length === 0 ? null : rowSchema.parse(rows[0]);
  }

  /** The company's supplier locked FOR UPDATE until commit (design D4); null when there is none. */
  async lockById(tx: Tx, companyId: string, id: string): Promise<SupplierRow | null> {
    const rows = await tx.$queryRaw<unknown[]>`
      SELECT ${COLUMNS} FROM suppliers s
      WHERE s.id = ${id}::uuid AND s.company_id = ${companyId}::uuid FOR UPDATE`;
    return rows.length === 0 ? null : rowSchema.parse(rows[0]);
  }

  /** A non-archived supplier of the company with exactly this name, other than `exceptId` (design D4). */
  async nameTaken(tx: Tx, companyId: string, name: string, exceptId?: string): Promise<boolean> {
    const found = await tx.suppliers.findFirst({
      where: {
        company_id: companyId,
        name,
        archived_at: null,
        ...(exceptId === undefined ? {} : { id: { not: exceptId } }),
      },
      select: { id: true },
    });
    return found !== null;
  }

  /** A new ACTIVE supplier; a taken name violates `suppliers_name_active` (→ 409). */
  async insert(
    tx: Tx,
    row: Required<Omit<SupplierWrite, 'status'>> & {
      readonly id: string;
      readonly company_id: string;
      readonly at: Date;
    },
  ): Promise<void> {
    const { at, ...members } = row;
    await tx.suppliers.create({
      data: { ...members, status: SupplierStatus.ACTIVE, created_at: at, updated_at: at },
    });
  }

  /** Writes exactly the given members and `updated_at`. */
  async updateMembers(tx: Tx, id: string, members: SupplierWrite, at: Date): Promise<void> {
    await tx.suppliers.update({ where: { id }, data: { ...members, updated_at: at } });
  }

  /** P6.SUP.06 sets `archived_at`; P6.SUP.07 clears it — nothing is deleted (D-DAT-05). */
  async setArchivedAt(tx: Tx, id: string, archivedAt: Date | null, at: Date): Promise<void> {
    await tx.suppliers.update({ where: { id }, data: { archived_at: archivedAt, updated_at: at } });
  }

  /** The filters of P6.SUP.01 (design D5): own status, archive, search text on name and phone. */
  private where(companyId: string, filter: SupplierListFilter): Prisma.Sql {
    const conditions = [
      Prisma.sql`s.company_id = ${companyId}::uuid`,
      Prisma.sql`s.status = ANY(${[...filter.statuses]}::smallint[])`,
      Prisma.sql`(${filter.includeArchived}::boolean OR s.archived_at IS NULL)`,
    ];
    const text = filter.q?.trim() ?? '';
    if (text !== '') {
      // `%` and `_` of the text are data, not pattern syntax (CG-SEC-01).
      const pattern = `%${likeText(text)}%`;
      conditions.push(Prisma.sql`(s.name ILIKE ${pattern} OR s.phone ILIKE ${pattern})`);
    }
    return Prisma.join(conditions, ' AND ');
  }
}
