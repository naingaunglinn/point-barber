import { Injectable } from '@nestjs/common';
import type { TransferDirection, TransferFlag } from '@point/shared';

import type { ReadScope } from '../../../common/access/read-scope.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { Prisma } from '../../../generated/prisma/client.js';
import type { stock_transfers } from '../../../generated/prisma/client.js';

// The only code that writes `stock_transfers` and `stock_transfer_items` (add-stock-transfers design D1 · D3 ·
// D5 · D8; module-map "Table ownership"). Every write runs inside the caller's `TransactionRunner.run`, after
// `lock` (the header row `FOR UPDATE`) — the one lock order of P6-RULE-02.

export type TransferRow = stock_transfers;

export type TransferItemRow = Prisma.stock_transfer_itemsGetPayload<{
  include: { products: true };
}>;

/** A list row: the header and the values one query derives from its lines (D8). */
export interface TransferListRow extends TransferRow {
  readonly line_count: number;
  readonly qty_sent: number;
  readonly qty_received: number | null;
  readonly short_lines: number;
  readonly over_lines: number;
}

export interface TransferPageFilter {
  readonly scope: ReadScope;
  readonly statuses: readonly number[];
  readonly branch_id?: string;
  readonly direction: TransferDirection;
  readonly from?: string;
  readonly to?: string;
  readonly flag?: TransferFlag;
  /** The id of the last row of the previous page. */
  readonly after?: string;
  readonly limit: number;
}

export interface NewTransfer {
  readonly id: string;
  readonly from_branch_id: string;
  readonly to_branch_id: string;
  readonly receiver_type: number;
  readonly receiver_employee_id: string | null;
  readonly notes: string | null;
  readonly created_by_user_id: string;
  readonly at: Date;
}

export interface NewTransferItem {
  readonly id: string;
  readonly product_id: string;
  readonly quantity_sent: number;
  /** A line inserted again keeps its creation time; a new one takes the call's. */
  readonly created_at?: Date;
}

const LATEST_STEP = Prisma.sql`coalesce(t.received_at, t.sent_at, t.created_at)`;

@Injectable()
export class TransfersRepository {
  /** The transfer row `FOR UPDATE`, or null for an unknown id — always the first lock of a write (D3). */
  async lock(tx: Tx, id: string): Promise<TransferRow | null> {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT id::text AS id FROM stock_transfers WHERE id = ${id}::uuid FOR UPDATE`;
    return rows.length === 0 ? null : this.find(tx, id);
  }

  find(db: Tx, id: string): Promise<TransferRow | null> {
    return db.stock_transfers.findUnique({ where: { id } });
  }

  items(db: Tx, transferId: string): Promise<TransferItemRow[]> {
    return db.stock_transfer_items.findMany({
      where: { stock_transfer_id: transferId },
      include: { products: true },
      orderBy: [{ created_at: 'asc' }, { id: 'asc' }],
    });
  }

  async insert(tx: Tx, header: NewTransfer, items: readonly NewTransferItem[]): Promise<void> {
    await tx.stock_transfers.create({
      data: {
        id: header.id,
        from_branch_id: header.from_branch_id,
        to_branch_id: header.to_branch_id,
        receiver_type: header.receiver_type,
        receiver_employee_id: header.receiver_employee_id,
        notes: header.notes,
        created_by_user_id: header.created_by_user_id,
        created_at: header.at,
        updated_at: header.at,
      },
    });
    await this.insertItems(tx, header.id, items, header.at);
  }

  async insertItems(
    tx: Tx,
    transferId: string,
    items: readonly NewTransferItem[],
    at: Date,
  ): Promise<void> {
    if (items.length === 0) return;
    await tx.stock_transfer_items.createMany({
      data: items.map((item) => ({
        id: item.id,
        stock_transfer_id: transferId,
        product_id: item.product_id,
        quantity_sent: item.quantity_sent,
        created_at: item.created_at ?? at,
        updated_at: at,
      })),
    });
  }

  /** The header members of a draft edit, send, receive or cancel; `updated_at` is always the clock's (CG-TIME-03). */
  async update(
    tx: Tx,
    id: string,
    data: Prisma.stock_transfersUncheckedUpdateInput & { readonly updated_at: Date },
  ): Promise<void> {
    await tx.stock_transfers.update({ where: { id }, data });
  }

  async updateItem(
    tx: Tx,
    id: string,
    data: {
      product_id?: string;
      quantity_sent?: number;
      quantity_received?: number;
      difference_reason?: string | null;
    },
    at: Date,
  ): Promise<void> {
    await tx.stock_transfer_items.update({ where: { id }, data: { ...data, updated_at: at } });
  }

  async deleteItems(tx: Tx, ids: readonly string[]): Promise<void> {
    if (ids.length === 0) return;
    // hard-delete: OPEN-40 (c) — a removed DRAFT line has moved nothing; the audit row keeps the full diff
    await tx.stock_transfer_items.deleteMany({ where: { id: { in: [...ids] } } });
  }

  /** The products of the ids: status and archive mark, for the line rules (D5). */
  products(db: Tx, ids: readonly string[]) {
    return db.products.findMany({
      where: { id: { in: [...ids] } },
      select: { id: true, status: true, archived_at: true },
    });
  }

  async branchesExist(db: Tx, ids: readonly string[]): Promise<boolean> {
    const wanted = [...new Set(ids)];
    return (await db.branches.count({ where: { id: { in: wanted } } })) === wanted.length;
  }

  /** The user ids of an employee list: the sender's and receiver's rooms, the creator and sender of a receive. */
  async userOfEmployee(db: Tx, employeeId: string): Promise<string | null> {
    const row = await db.employees.findUnique({
      where: { id: employeeId },
      select: { user_id: true },
    });
    return row?.user_id ?? null;
  }

  /** P6.TRF.01 — one page, the scope and filters in SQL, the derived columns in the same query (D8). */
  async page(
    db: Tx,
    filter: TransferPageFilter,
  ): Promise<{ rows: TransferListRow[]; total: number }> {
    const where = this.where(filter);
    const after =
      filter.after === undefined
        ? Prisma.empty
        : Prisma.sql`AND (t.created_at, t.id) < (SELECT created_at, id FROM stock_transfers WHERE id = ${filter.after}::uuid)`;
    const rows = await db.$queryRaw<TransferListRow[]>`
      SELECT t.*, agg.line_count, agg.qty_sent, agg.qty_received, agg.short_lines, agg.over_lines
      FROM stock_transfers t
      ${this.aggregate()}
      WHERE ${where} ${after}
      ORDER BY t.created_at DESC, t.id DESC
      LIMIT ${filter.limit + 1}`;
    const counted = await db.$queryRaw<{ total: number }[]>`
      SELECT count(*)::int AS total FROM stock_transfers t ${this.aggregate()} WHERE ${where}`;
    return { rows, total: counted[0]?.total ?? 0 };
  }

  /** P6.TRF.02 — the transfers the employee may receive (D2 resolver rule as SQL), at most `max`, newest sent first (TR3). */
  own(
    db: Tx,
    who: { employee_id: string; today: string },
    statuses: readonly number[],
    max: number,
  ): Promise<TransferListRow[]> {
    return db.$queryRaw<TransferListRow[]>`
      SELECT t.*, agg.line_count, agg.qty_sent, agg.qty_received, agg.short_lines, agg.over_lines
      FROM stock_transfers t
      ${this.aggregate()}
      WHERE t.status IN (${Prisma.join([...statuses])})
        AND ((t.receiver_type = 1 AND t.receiver_employee_id = ${who.employee_id}::uuid)
          OR (t.receiver_type = 2 AND EXISTS (
            SELECT 1 FROM employee_branches eb JOIN employees e ON e.id = eb.employee_id
            WHERE eb.employee_id = ${who.employee_id}::uuid AND eb.branch_id = t.to_branch_id
              AND e.status = 1 AND eb.effective_from <= ${who.today}::date
              AND (eb.effective_to IS NULL OR eb.effective_to >= ${who.today}::date))))
      ORDER BY t.sent_at DESC NULLS LAST, t.created_at DESC, t.id DESC
      LIMIT ${max}`;
  }

  private aggregate(): Prisma.Sql {
    return Prisma.sql`JOIN LATERAL (
      SELECT count(*)::int AS line_count, sum(i.quantity_sent)::int AS qty_sent,
             sum(i.quantity_received)::int AS qty_received,
             (count(*) FILTER (WHERE i.quantity_received < i.quantity_sent))::int AS short_lines,
             (count(*) FILTER (WHERE i.quantity_received > i.quantity_sent))::int AS over_lines
      FROM stock_transfer_items i WHERE i.stock_transfer_id = t.id) agg ON true`;
  }

  /** The scope, `branch_id` + `direction` (TR8), the dates of the latest step (TR4), `status` and `flag` (D8). */
  private where(filter: TransferPageFilter): Prisma.Sql {
    const parts: Prisma.Sql[] = [Prisma.sql`t.status IN (${Prisma.join([...filter.statuses])})`];
    const ids = (list: readonly string[]) => Prisma.sql`ANY(${[...list]}::uuid[])`;
    if (filter.branch_id !== undefined) {
      const id = filter.branch_id;
      parts.push(
        filter.direction === 'in'
          ? Prisma.sql`t.to_branch_id = ${id}::uuid`
          : filter.direction === 'out'
            ? Prisma.sql`t.from_branch_id = ${id}::uuid`
            : Prisma.sql`(t.to_branch_id = ${id}::uuid OR t.from_branch_id = ${id}::uuid)`,
      );
    } else if (filter.scope !== 'all') {
      const list = filter.scope;
      parts.push(
        filter.direction === 'in'
          ? Prisma.sql`t.to_branch_id = ${ids(list)}`
          : filter.direction === 'out'
            ? Prisma.sql`t.from_branch_id = ${ids(list)}`
            : Prisma.sql`(t.to_branch_id = ${ids(list)} OR t.from_branch_id = ${ids(list)})`,
      );
    }
    if (filter.from !== undefined) {
      parts.push(
        Prisma.sql`(${LATEST_STEP} AT TIME ZONE 'Asia/Yangon')::date >= ${filter.from}::date`,
      );
    }
    if (filter.to !== undefined) {
      parts.push(
        Prisma.sql`(${LATEST_STEP} AT TIME ZONE 'Asia/Yangon')::date <= ${filter.to}::date`,
      );
    }
    if (filter.flag === 'in_transit') parts.push(Prisma.sql`t.status = 2`);
    if (filter.flag === 'short') parts.push(Prisma.sql`t.status = 3 AND agg.short_lines > 0`);
    if (filter.flag === 'over') parts.push(Prisma.sql`t.status = 3 AND agg.over_lines > 0`);
    return Prisma.join(parts, ' AND ');
  }
}
