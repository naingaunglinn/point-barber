import { Injectable } from '@nestjs/common';
import { PaymentMethodStatus } from '@point/shared';

import { READ_ROW_CEILING, assertWithinCeiling } from '../../../common/limits.js';
import { PrismaService } from '../../../common/database/prisma.service.js';
import { TransactionScope } from '../../../common/database/transaction-scope.js';
import type { Tx } from '../../../common/database/transaction-runner.js';

// Table `payment_methods` (Part 4 · P4-RULE-19 · D-PAY-01 / 02), owned by `sales`.
export interface PaymentMethodRow {
  readonly id: string;
  readonly company_id: string;
  readonly code: string;
  readonly name_mm: string;
  readonly name_en: string | null;
  readonly kind: number;
  readonly is_cash: boolean;
  readonly requires_reference: boolean;
  readonly requires_verification: boolean;
  readonly reference_regex: string | null;
  readonly sort_order: number;
}

export interface PaymentMethodListRow {
  readonly id: string;
  readonly code: string;
  readonly name_mm: string;
  readonly name_en: string | null;
  readonly kind: number;
  readonly is_cash: boolean;
  readonly requires_reference: boolean;
  readonly requires_verification: boolean;
  readonly reference_regex: string | null;
  readonly sort_order: number;
  readonly status: number;
  readonly archived_at: Date | null;
  readonly updated_at: Date;
}

/** The members a PATCH may change (P4.PMT.03). */
export interface PaymentMethodMembers {
  readonly name_mm?: string;
  readonly name_en?: string | null;
  readonly requires_reference?: boolean;
  readonly requires_verification?: boolean;
  readonly reference_regex?: string | null;
  readonly status?: number;
  /** Written by archive / restore (P4.PMT.04 / 05) and reorder (P4.PMT.06), never by a PATCH. */
  readonly archived_at?: Date | null;
  readonly sort_order?: number;
}

const LIST = {
  id: true,
  code: true,
  name_mm: true,
  name_en: true,
  kind: true,
  is_cash: true,
  requires_reference: true,
  requires_verification: true,
  reference_regex: true,
  sort_order: true,
  status: true,
  archived_at: true,
  updated_at: true,
} as const;

@Injectable()
export class PaymentMethodsRepository {
  constructor(private readonly prisma: PrismaService) {}

  private db(tx?: Tx) {
    return tx ?? TransactionScope.current()?.tx ?? this.prisma;
  }

  /** The codes the company already has, archived rows included. */
  async codes(tx: Tx, companyId: string): Promise<Set<string>> {
    const rows = await this.db(tx).payment_methods.findMany({
      where: { company_id: companyId },
      select: { code: true },
    });
    return new Set(rows.map((row) => row.code));
  }

  /** P4.PMT.01 — the ACTIVE, not archived methods in `sort_order` (Cash first). */
  active(db: Tx): Promise<PaymentMethodListRow[]> {
    return db.payment_methods.findMany({
      where: { status: PaymentMethodStatus.ACTIVE, archived_at: null },
      orderBy: [{ sort_order: 'asc' }, { code: 'asc' }],
      select: LIST,
    });
  }

  /** The method with a code (the base seed's CASH, for the change of an over-transfer). */
  byCode(db: Tx, code: string): Promise<PaymentMethodListRow | null> {
    return db.payment_methods.findFirst({ where: { code }, select: LIST });
  }

  find(db: Tx, id: string): Promise<PaymentMethodListRow | null> {
    return db.payment_methods.findUnique({ where: { id }, select: LIST });
  }

  async insert(tx: Tx, row: PaymentMethodRow, at: Date): Promise<void> {
    await tx.payment_methods.create({ data: { ...row, created_at: at, updated_at: at } });
  }

  /**
   * P4.PMT.01, management side — the company's methods with one of the statuses, archived rows only
   * when asked, by `sort_order` then `code`. Kind C of add-ci-lint-api D3: one row past the ceiling
   * is read, so a set over `READ_ROW_CEILING` throws instead of being cut (CG-PERF-02).
   */
  async list(
    db: Tx,
    filter: { readonly statuses: readonly number[]; readonly includeArchived: boolean },
  ): Promise<PaymentMethodListRow[]> {
    const rows = await db.payment_methods.findMany({
      where: {
        status: { in: [...filter.statuses] },
        ...(filter.includeArchived ? {} : { archived_at: null }),
      },
      orderBy: [{ sort_order: 'asc' }, { code: 'asc' }],
      take: READ_ROW_CEILING + 1,
      select: LIST,
    });
    return assertWithinCeiling(rows, 'payment methods list');
  }

  /** The method locked `FOR UPDATE` until commit (design D4); null when there is none. */
  async lockById(tx: Tx, id: string): Promise<PaymentMethodListRow | null> {
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM payment_methods WHERE id = ${id}::uuid FOR UPDATE`;
    return locked.length === 0 ? null : this.find(tx, id);
  }

  /**
   * Every non-archived method locked `FOR UPDATE` in `id` order (design D4 — reorder), in list order.
   * One row past the ceiling is read and the set goes through `assertWithinCeiling`.
   */
  async lockNonArchived(tx: Tx): Promise<PaymentMethodListRow[]> {
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM payment_methods WHERE archived_at IS NULL
      ORDER BY id LIMIT ${READ_ROW_CEILING + 1} FOR UPDATE`;
    const rows = await tx.payment_methods.findMany({
      where: { id: { in: locked.map((row) => row.id) } },
      orderBy: [{ sort_order: 'asc' }, { code: 'asc' }],
      select: LIST,
    });
    return assertWithinCeiling(rows, 'payment methods lock');
  }

  /** A non-archived method with this Myanmar name, other than `exceptId` (design D4). */
  async nameTaken(tx: Tx, nameMm: string, exceptId?: string): Promise<boolean> {
    const found = await tx.payment_methods.findFirst({
      where: {
        name_mm: nameMm,
        archived_at: null,
        ...(exceptId === undefined ? {} : { id: { not: exceptId } }),
      },
      select: { id: true },
    });
    return found !== null;
  }

  /** The members given and `updated_at` = `at` (P4.PMT.03); returns the whole row. */
  update(
    tx: Tx,
    id: string,
    members: PaymentMethodMembers,
    at: Date,
  ): Promise<PaymentMethodListRow> {
    return tx.payment_methods.update({
      where: { id },
      data: { ...members, updated_at: at },
      select: LIST,
    });
  }

  /** The highest `sort_order` of the non-archived methods, or 0 (a new method goes last — PM7). */
  async maxSortOrder(tx: Tx): Promise<number> {
    const { _max: max } = await tx.payment_methods.aggregate({
      where: { archived_at: null },
      _max: { sort_order: true },
    });
    return max.sort_order ?? 0;
  }
}
