import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';
import type { Prisma, stock_transfers } from '../../../generated/prisma/client.js';

// The only code that writes `stock_transfers` and `stock_transfer_items` (add-stock-transfers design D1 · D3 ·
// D5 · D8; module-map "Table ownership"). Every write runs inside the caller's `TransactionRunner.run`, after
// `lock` (the header row `FOR UPDATE`) — the one lock order of P6-RULE-02.

export type TransferRow = stock_transfers;

export type TransferItemRow = Prisma.stock_transfer_itemsGetPayload<{
  include: { products: true };
}>;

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
}
