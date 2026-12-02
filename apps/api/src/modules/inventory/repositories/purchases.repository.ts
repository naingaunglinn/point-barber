import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';
import type { Prisma, purchases } from '../../../generated/prisma/client.js';

// The only code that writes `purchases` and `purchase_items` (add-purchases design D1 · D3 · D5 · D7; module-map
// "Table ownership"). Every write runs inside the caller's `TransactionRunner.run`, after `lock` (the header row
// `FOR UPDATE`): the Part 6 header row of the one lock order of P6-RULE-02. Money columns are `bigint`.

export type PurchaseRow = purchases;

export type PurchaseItemRow = Prisma.purchase_itemsGetPayload<{ include: { products: true } }>;

export interface NewPurchase {
  readonly id: string;
  readonly company_id: string;
  readonly supplier_id: string | null;
  readonly invoice_reference: string | null;
  readonly purchased_at: Date;
  readonly business_date: Date;
  readonly notes: string | null;
  readonly total_amount: bigint;
  readonly created_by_user_id: string;
  readonly at: Date;
}

export interface NewPurchaseItem {
  readonly id: string;
  readonly branch_id: string;
  readonly product_id: string;
  readonly quantity: number;
  readonly unit_cost_amount: bigint;
  /** A line inserted again keeps its creation time; a new one takes the call's. */
  readonly created_at?: Date;
}

@Injectable()
export class PurchasesRepository {
  /** The purchase row `FOR UPDATE`, or null for an unknown id — always the first lock of a write (D3). */
  async lock(tx: Tx, id: string): Promise<PurchaseRow | null> {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT id::text AS id FROM purchases WHERE id = ${id}::uuid FOR UPDATE`;
    return rows.length === 0 ? null : this.find(tx, id);
  }

  find(db: Tx, id: string): Promise<PurchaseRow | null> {
    return db.purchases.findUnique({ where: { id } });
  }

  /** The lines in the order the page shows them: creation time, then id. */
  items(db: Tx, purchaseId: string): Promise<PurchaseItemRow[]> {
    return db.purchase_items.findMany({
      where: { purchase_id: purchaseId },
      include: { products: true },
      orderBy: [{ created_at: 'asc' }, { id: 'asc' }],
    });
  }

  async insert(tx: Tx, header: NewPurchase, items: readonly NewPurchaseItem[]): Promise<void> {
    await tx.purchases.create({
      data: {
        id: header.id,
        company_id: header.company_id,
        supplier_id: header.supplier_id,
        invoice_reference: header.invoice_reference,
        purchased_at: header.purchased_at,
        business_date: header.business_date,
        notes: header.notes,
        total_amount: header.total_amount,
        created_by_user_id: header.created_by_user_id,
        created_at: header.at,
        updated_at: header.at,
      },
    });
    await this.insertItems(tx, header.id, items, header.at);
  }

  async insertItems(
    tx: Tx,
    purchaseId: string,
    items: readonly NewPurchaseItem[],
    at: Date,
  ): Promise<void> {
    if (items.length === 0) return;
    await tx.purchase_items.createMany({
      data: items.map((item) => ({
        id: item.id,
        purchase_id: purchaseId,
        branch_id: item.branch_id,
        product_id: item.product_id,
        quantity: item.quantity,
        unit_cost_amount: item.unit_cost_amount,
        created_at: item.created_at ?? at,
      })),
    });
  }

  /** The header members of a draft edit, a post or a cancel; `updated_at` is always the clock's (CG-TIME-03). */
  async update(
    tx: Tx,
    id: string,
    data: Prisma.purchasesUncheckedUpdateInput & { readonly updated_at: Date },
  ): Promise<void> {
    await tx.purchases.update({ where: { id }, data });
  }

  async updateItem(
    tx: Tx,
    id: string,
    data: { readonly quantity: number; readonly unit_cost_amount: bigint },
  ): Promise<void> {
    await tx.purchase_items.update({ where: { id }, data });
  }

  async deleteItems(tx: Tx, ids: readonly string[]): Promise<void> {
    if (ids.length === 0) return;
    // hard-delete: OPEN-40 (c) — a removed DRAFT line has moved nothing; the audit row keeps the full diff
    await tx.purchase_items.deleteMany({ where: { id: { in: [...ids] } } });
  }

  /** The supplier's name and state for the checks and the DTO (an archived one is still named — P6.PUR.03). */
  supplier(db: Tx, id: string) {
    return db.suppliers.findUnique({
      where: { id },
      select: { id: true, name: true, status: true, archived_at: true },
    });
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

  /**
   * The latest `purchase.request_post` audit row at or after `since` (D6): the standing request, with its actor.
   * Read from `audit_events (entity_type, entity_id, occurred_at)`.
   */
  latestRequest(db: Tx, purchaseId: string, since: Date) {
    return db.audit_events.findFirst({
      where: {
        entity_type: 'purchases',
        entity_id: purchaseId,
        action: 'purchase.request_post',
        occurred_at: { gte: since },
      },
      orderBy: [{ occurred_at: 'desc' }, { id: 'desc' }],
      select: { occurred_at: true, actor_user_id: true },
    });
  }
}
