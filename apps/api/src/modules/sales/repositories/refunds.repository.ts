import { Injectable } from '@nestjs/common';
import { type Mmk, RefundKind, SALE_REFUNDS_READ_MAX } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import type { Prisma } from '../../../generated/prisma/client.js';

// The refunds of a sale (Part 4 — the sales module owns refunds). The automatic change of an
// over-transfer is written at FINISH (add-walkin-visit-checkout); add-refunds adds the reads: the list,
// the detail with its items, and the sums per line (design D1 · D8).

export interface RefundRow {
  readonly id: string;
  readonly kind: number;
  readonly amount: bigint;
  readonly refund_receipt_number: string;
  readonly refunded_at: Date;
  readonly reason: string;
}

/** A refund as its receipt prints it (P4.RCP.02). */
export interface RefundDetail extends RefundRow {
  readonly sale_id: string;
  readonly branch_id: string;
  readonly external_reference: string | null;
  readonly refunded_by_user_id: string;
  readonly method: { readonly name_mm: string; readonly name_en: string | null };
}

/** A refund of the list and of the detail: the method, the original receipt number, who refunded. */
export interface RefundReadRow {
  readonly id: string;
  readonly sale_id: string;
  readonly branch_id: string;
  readonly kind: number;
  readonly amount: bigint;
  readonly external_reference: string | null;
  readonly reason: string;
  readonly refund_receipt_number: string;
  readonly business_date: Date;
  readonly refunded_at: Date;
  readonly refunded_by_user_id: string;
  readonly created_at: Date;
  readonly original_receipt_number: string | null;
  /** The sale's `finished_at`, for the automatic change rule (recorded reading 6). */
  readonly sale_finished_at: Date | null;
  readonly method: {
    readonly id: string;
    readonly code: string;
    readonly name_mm: string;
    readonly name_en: string | null;
    readonly kind: number;
  };
}

/** One refunded line of a refund. */
export interface RefundItemRow {
  readonly id: string;
  readonly sale_item_id: string;
  readonly line_type: number;
  readonly description_mm: string;
  readonly description_en: string | null;
  readonly performed_by_employee_id: string | null;
  readonly quantity: number;
  readonly amount: bigint;
}

/** What earlier refunds took from one line. */
export interface ItemSum {
  readonly sale_item_id: string;
  readonly amount: Mmk;
  readonly quantity: number;
}

/** The place after which a page continues: the last item of the page before (`refunded_at`, `id`). */
export interface RefundPosition {
  readonly refunded_at: Date;
  readonly id: string;
}

export interface RefundListFilter {
  /** The branches to read; null = every branch (company scope, no `branch_id` filter). */
  readonly branch_ids: readonly string[] | null;
  readonly from?: string;
  readonly to?: string;
  readonly kind?: number;
  readonly sale_id?: string;
  /** The RF number or the original receipt number, exact or prefix, any case. */
  readonly q?: string;
  readonly after?: RefundPosition;
  readonly take: number;
}

const day = (date: string): Date => new Date(`${date}T00:00:00Z`);

const READ_SELECT = {
  id: true,
  sale_id: true,
  branch_id: true,
  kind: true,
  amount: true,
  external_reference: true,
  reason: true,
  refund_receipt_number: true,
  business_date: true,
  refunded_at: true,
  refunded_by_user_id: true,
  created_at: true,
  payment_methods: {
    select: { id: true, code: true, name_mm: true, name_en: true, kind: true },
  },
  sales: { select: { receipt_number: true, finished_at: true } },
} as const satisfies Prisma.refundsSelect;

type ReadSelected = Prisma.refundsGetPayload<{ select: typeof READ_SELECT }>;

function toReadRow(row: ReadSelected): RefundReadRow {
  const { payment_methods: method, sales: sale, ...refund } = row;
  return {
    ...refund,
    original_receipt_number: sale.receipt_number,
    sale_finished_at: sale.finished_at,
    method,
  };
}

/** The rows of a bounded read; a plain Error naming the read when they pass `SALE_REFUNDS_READ_MAX` (D8). */
function assertWithinReadMax<T>(rows: T[], read: string): T[] {
  if (rows.length > SALE_REFUNDS_READ_MAX) {
    throw new Error(`${read}: more than ${SALE_REFUNDS_READ_MAX} rows (SALE_REFUNDS_READ_MAX)`);
  }
  return rows;
}

@Injectable()
export class RefundsRepository {
  async insert(
    tx: Tx,
    row: {
      id: string;
      client_request_id: string;
      sale_id: string;
      branch_id: string;
      kind: number;
      payment_method_id: string;
      amount: bigint;
      reason: string;
      external_reference?: string | null;
      receipt: { number: string; year: number; month: number; seq: number };
      business_date: string;
      refunded_at: Date;
      refunded_by_user_id: string;
      /** Now; later than `refunded_at` only for a late entry's change return. */
      recorded_at: Date;
    },
  ): Promise<void> {
    await tx.refunds.create({
      data: {
        id: row.id,
        client_request_id: row.client_request_id,
        sale_id: row.sale_id,
        branch_id: row.branch_id,
        kind: row.kind,
        payment_method_id: row.payment_method_id,
        amount: row.amount,
        reason: row.reason,
        external_reference: row.external_reference ?? null,
        refund_receipt_number: row.receipt.number,
        receipt_year: row.receipt.year,
        receipt_month: row.receipt.month,
        receipt_seq: row.receipt.seq,
        business_date: new Date(`${row.business_date}T00:00:00Z`),
        refunded_at: row.refunded_at,
        refunded_by_user_id: row.refunded_by_user_id,
        created_at: row.recorded_at,
      },
    });
  }

  /** The lines of a kind 1 refund (D3 step 7); `amount` is at least 1, `quantity` 0 is a price-only refund. */
  async insertItems(
    tx: Tx,
    refundId: string,
    items: readonly { id: string; sale_item_id: string; quantity: number; amount: bigint }[],
  ): Promise<void> {
    await tx.refund_items.createMany({
      data: items.map((item) => ({ ...item, refund_id: refundId })),
    });
  }

  /** The refund stored under a client request id, with what a replay compares (design D3). */
  findByClientRequestId(
    db: Tx,
    key: string,
  ): Promise<{
    id: string;
    sale_id: string;
    kind: number;
    amount: bigint;
    refunded_by_user_id: string;
  } | null> {
    return db.refunds.findUnique({
      where: { client_request_id: key },
      select: { id: true, sale_id: true, kind: true, amount: true, refunded_by_user_id: true },
    });
  }

  /** A sale's refunds, oldest first; more than `SALE_REFUNDS_READ_MAX` is a defect, never a cut list (D8). */
  async ofSale(db: Tx, saleId: string): Promise<RefundRow[]> {
    const rows = await db.refunds.findMany({
      where: { sale_id: saleId },
      orderBy: [{ refunded_at: 'asc' }, { id: 'asc' }],
      take: SALE_REFUNDS_READ_MAX + 1,
      select: {
        id: true,
        kind: true,
        amount: true,
        refund_receipt_number: true,
        refunded_at: true,
        reason: true,
      },
    });
    return assertWithinReadMax(rows, 'RefundsRepository.ofSale');
  }

  /** The lines of a refund in the order of the sale's lines. */
  async itemsOfRefund(db: Tx, refundId: string): Promise<RefundItemRow[]> {
    const rows = await db.refund_items.findMany({
      where: { refund_id: refundId },
      orderBy: [{ sale_items: { sort_order: 'asc' } }, { id: 'asc' }],
      take: SALE_REFUNDS_READ_MAX + 1,
      select: {
        id: true,
        sale_item_id: true,
        quantity: true,
        amount: true,
        sale_items: {
          select: {
            line_type: true,
            description_mm: true,
            description_en: true,
            performed_by_employee_id: true,
          },
        },
      },
    });
    return assertWithinReadMax(rows, 'RefundsRepository.itemsOfRefund').map((row) => ({
      id: row.id,
      sale_item_id: row.sale_item_id,
      quantity: row.quantity,
      amount: row.amount,
      ...row.sale_items,
    }));
  }

  /** Σ `refund_items` per line of a sale, aggregated in SQL (`GROUP BY sale_item_id`, no row read). */
  async itemSums(db: Tx, saleId: string): Promise<ItemSum[]> {
    const rows = await db.$queryRaw<{ sale_item_id: string; amount: bigint; quantity: number }[]>`
      SELECT ri.sale_item_id::text AS sale_item_id,
             sum(ri.amount)::bigint AS amount,
             sum(ri.quantity)::int AS quantity
        FROM refund_items ri
        JOIN refunds r ON r.id = ri.refund_id
       WHERE r.sale_id = ${saleId}::uuid
         AND r.kind = ${RefundKind.SALE_REFUND}
       GROUP BY ri.sale_item_id`;
    return rows.map((row) => ({
      sale_item_id: row.sale_item_id,
      amount: row.amount as Mmk,
      quantity: row.quantity,
    }));
  }

  /** The branch of a refund, for the access guard's loader; null when none. */
  async branchOf(db: Tx, id: string): Promise<string | null> {
    const row = await db.refunds.findUnique({ where: { id }, select: { branch_id: true } });
    return row?.branch_id ?? null;
  }

  /** One refund with the method and the original receipt number; null when none. */
  async findRead(db: Tx, id: string): Promise<RefundReadRow | null> {
    const row = await db.refunds.findUnique({ where: { id }, select: READ_SELECT });
    return row === null ? null : toReadRow(row);
  }

  /** The refunds of the filter, newest first (`refunded_at`, then `id`, descending); at most `take` rows. */
  async list(db: Tx, filter: RefundListFilter): Promise<RefundReadRow[]> {
    const and: Prisma.refundsWhereInput[] = [];
    if (filter.q !== undefined) {
      const prefix = { startsWith: filter.q, mode: 'insensitive' } as const;
      and.push({ OR: [{ refund_receipt_number: prefix }, { sales: { receipt_number: prefix } }] });
    }
    if (filter.after !== undefined) {
      const { refunded_at, id } = filter.after;
      and.push({ OR: [{ refunded_at: { lt: refunded_at } }, { refunded_at, id: { lt: id } }] });
    }
    const rows = await db.refunds.findMany({
      where: {
        ...(filter.branch_ids === null ? {} : { branch_id: { in: [...filter.branch_ids] } }),
        ...(filter.from === undefined && filter.to === undefined
          ? {}
          : {
              business_date: {
                ...(filter.from === undefined ? {} : { gte: day(filter.from) }),
                ...(filter.to === undefined ? {} : { lte: day(filter.to) }),
              },
            }),
        ...(filter.kind === undefined ? {} : { kind: filter.kind }),
        ...(filter.sale_id === undefined ? {} : { sale_id: filter.sale_id }),
        ...(and.length === 0 ? {} : { AND: and }),
      },
      orderBy: [{ refunded_at: 'desc' }, { id: 'desc' }],
      take: filter.take,
      select: READ_SELECT,
    });
    return rows.map(toReadRow);
  }

  /** The refund a user made with a request key, for `GET /v1/me/requests/{key}` (P4.REQ.01). */
  createdBy(db: Tx, userId: string, key: string): Promise<{ id: string; sale_id: string } | null> {
    return db.refunds.findFirst({
      where: { client_request_id: key, refunded_by_user_id: userId },
      select: { id: true, sale_id: true },
    });
  }

  async find(db: Tx, id: string): Promise<RefundDetail | null> {
    const row = await db.refunds.findUnique({
      where: { id },
      select: {
        id: true,
        kind: true,
        amount: true,
        refund_receipt_number: true,
        refunded_at: true,
        reason: true,
        sale_id: true,
        branch_id: true,
        external_reference: true,
        refunded_by_user_id: true,
        payment_methods: { select: { name_mm: true, name_en: true } },
      },
    });
    if (row === null) return null;
    const { payment_methods: method, ...refund } = row;
    return { ...refund, method };
  }
}
