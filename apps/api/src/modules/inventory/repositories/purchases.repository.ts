import { Injectable } from '@nestjs/common';

import type { PurchaseSort } from '@point/shared';

import type { ReadScope } from '../../../common/access/read-scope.js';
import { likeText } from '../../../common/database/like-text.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { Prisma } from '../../../generated/prisma/client.js';
import type { purchases } from '../../../generated/prisma/client.js';
import { PostRequests } from './post-requests.js';

// The only code that writes `purchases` and `purchase_items` (add-purchases design D1 · D3 · D5 · D7; module-map
// "Table ownership"). Every write runs inside the caller's `TransactionRunner.run`, after `lock` (the header row
// `FOR UPDATE`): the Part 6 header row of the one lock order of P6-RULE-02. Money columns are `bigint`.

export type PurchaseRow = purchases;

export type PurchaseItemRow = Prisma.purchase_itemsGetPayload<{
  include: { products: true; branches: { select: { code: true } } };
}>;

/** One row of the list: the header, the supplier's name and the aggregates over every line (D8). */
export interface PurchaseListRow {
  readonly id: string;
  readonly status: number;
  readonly supplier_id: string | null;
  readonly supplier_name: string | null;
  readonly invoice_reference: string | null;
  readonly purchased_at: Date;
  readonly business_date: Date;
  readonly total_amount: bigint;
  readonly created_by_user_id: string;
  readonly posted_at: Date | null;
  readonly branch_ids: string[];
  readonly line_count: number;
  readonly visible_count: number;
  readonly post_requested_at: Date | null;
}

export interface PurchasePageFilter {
  readonly scope: ReadScope;
  readonly statuses: readonly number[];
  readonly branch_id?: string | undefined;
  readonly supplier_id?: string | undefined;
  readonly from?: string | undefined;
  readonly to?: string | undefined;
  readonly q?: string | undefined;
  readonly post_requested?: boolean | undefined;
  readonly sort: PurchaseSort;
  readonly after?: string | undefined;
  readonly limit: number;
}

/** One cost row: the unit cost of the latest posted line of a product (D9). */
export interface LastCostRow {
  readonly product_id: string;
  readonly unit_cost_amount: bigint;
}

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
      include: { products: true, branches: { select: { code: true } } },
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

  /**
   * P6.PUR.01 — one page (D8): a purchase is listed when any line's branch is in scope; the aggregates run over
   * all lines (`branch_ids`, `line_count`), `visible_count` over the lines in scope (the partial view). Keyset on
   * the sort key then `id`; one more row than `limit` tells whether a next page exists.
   */
  async page(
    db: Tx,
    filter: PurchasePageFilter,
  ): Promise<{ rows: PurchaseListRow[]; total: number }> {
    const inScope =
      filter.scope === 'all'
        ? Prisma.sql`true`
        : Prisma.sql`i.branch_id = ANY(${[...filter.scope]}::uuid[])`;
    const where = this.where(filter);
    const descending = filter.sort !== 'purchased_at';
    const key = Prisma.raw(filter.sort === '-created_at' ? 'p.created_at' : 'p.purchased_at');
    const keyColumn = Prisma.raw(filter.sort === '-created_at' ? 'created_at' : 'purchased_at');
    const after =
      filter.after === undefined
        ? Prisma.empty
        : descending
          ? Prisma.sql`AND (${key}, p.id) < (SELECT ${keyColumn}, id FROM purchases WHERE id = ${filter.after}::uuid)`
          : Prisma.sql`AND (${key}, p.id) > (SELECT ${keyColumn}, id FROM purchases WHERE id = ${filter.after}::uuid)`;
    const order = descending
      ? Prisma.sql`ORDER BY ${key} DESC, p.id DESC`
      : Prisma.sql`ORDER BY ${key} ASC, p.id ASC`;
    const rows = await db.$queryRaw<PurchaseListRow[]>`
      SELECT p.id::text AS id, p.status, p.supplier_id::text AS supplier_id, s.name AS supplier_name,
             p.invoice_reference, p.purchased_at, p.business_date, p.total_amount,
             p.created_by_user_id::text AS created_by_user_id, p.posted_at,
             agg.branch_ids, agg.line_count, agg.visible_count,
             req.occurred_at AS post_requested_at
      FROM purchases p
      LEFT JOIN suppliers s ON s.id = p.supplier_id
      JOIN LATERAL (
        SELECT array_agg(DISTINCT i.branch_id::text ORDER BY i.branch_id::text) AS branch_ids,
               count(*)::int AS line_count,
               (count(*) FILTER (WHERE ${inScope}))::int AS visible_count
        FROM purchase_items i WHERE i.purchase_id = p.id) agg ON true
      LEFT JOIN LATERAL (
        SELECT a.occurred_at FROM audit_events a
         WHERE p.status = 1 AND a.entity_type = 'purchases' AND a.entity_id = p.id
           AND a.action = 'purchase.request_post' AND a.occurred_at >= p.updated_at
         ORDER BY a.occurred_at DESC, a.id DESC LIMIT 1) req ON true
      WHERE agg.visible_count > 0 AND ${where} ${after}
      ${order}
      LIMIT ${filter.limit + 1}`;
    const counted = await db.$queryRaw<{ total: number }[]>`
      SELECT count(*)::int AS total
      FROM purchases p
      LEFT JOIN suppliers s ON s.id = p.supplier_id
      WHERE ${where} AND EXISTS (
        SELECT 1 FROM purchase_items i WHERE i.purchase_id = p.id AND ${inScope})`;
    return { rows, total: counted[0]?.total ?? 0 };
  }

  /**
   * The DRAFT purchases whose post request stands (P6-RULE-08), for the dashboards (add-dashboards C3 · #65): with
   * `everyLine` false, those with a line at one of `branchIds` (the card — what the list shows there); with it true,
   * those whose lines are all at `branchIds` (the approval count — posting needs `purchase.post` at every line's
   * branch, P6.PUR.07).
   */
  async countPostRequested(
    db: Tx,
    branchIds: readonly string[],
    everyLine: boolean,
  ): Promise<number> {
    if (branchIds.length === 0) return 0;
    const ids = [...branchIds];
    const reach = everyLine
      ? Prisma.sql`NOT EXISTS (
          SELECT 1 FROM purchase_items i WHERE i.purchase_id = p.id AND i.branch_id <> ALL(${ids}::uuid[]))`
      : Prisma.sql`EXISTS (
          SELECT 1 FROM purchase_items i WHERE i.purchase_id = p.id AND i.branch_id = ANY(${ids}::uuid[]))`;
    const rows = await db.$queryRaw<{ total: number }[]>`
      SELECT count(*)::int AS total FROM purchases p
      WHERE ${PostRequests.standingFilter('p')} AND ${reach}`;
    return rows[0]?.total ?? 0;
  }

  /** The status, branch, supplier, date, text and standing-request filters of the list (D8). */
  private where(filter: PurchasePageFilter): Prisma.Sql {
    const parts: Prisma.Sql[] = [Prisma.sql`p.status IN (${Prisma.join([...filter.statuses])})`];
    if (filter.branch_id !== undefined) {
      parts.push(
        Prisma.sql`EXISTS (SELECT 1 FROM purchase_items b WHERE b.purchase_id = p.id AND b.branch_id = ${filter.branch_id}::uuid)`,
      );
    }
    if (filter.supplier_id !== undefined) {
      parts.push(Prisma.sql`p.supplier_id = ${filter.supplier_id}::uuid`);
    }
    if (filter.from !== undefined) parts.push(Prisma.sql`p.business_date >= ${filter.from}::date`);
    if (filter.to !== undefined) parts.push(Prisma.sql`p.business_date <= ${filter.to}::date`);
    if (filter.q !== undefined && filter.q !== '') {
      const pattern = `%${likeText(filter.q)}%`;
      parts.push(Prisma.sql`(p.invoice_reference ILIKE ${pattern} OR s.name ILIKE ${pattern})`);
    }
    if (filter.post_requested === true) parts.push(PostRequests.standingFilter('p'));
    return Prisma.join(parts, ' AND ');
  }

  /** P6.SUP.02 — ACTIVE, non-archived suppliers by name, at most `max` (D9 · PU9 ★). */
  suppliersForPicker(db: Tx, q: string | undefined, max: number) {
    return db.suppliers.findMany({
      where: {
        status: 1,
        archived_at: null,
        ...(q === undefined || q === ''
          ? {}
          : { name: { contains: likeText(q), mode: 'insensitive' as const } }),
      },
      select: { id: true, name: true },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      take: max,
    });
  }

  /**
   * D9 — the unit cost of the latest POSTED line of each product at the branches given: latest by `purchased_at`,
   * then `posted_at`, then the line `id`.
   */
  lastUnitCosts(
    db: Pick<Tx, '$queryRaw'>,
    productIds: readonly string[],
    branchIds: readonly string[] | 'all',
  ): Promise<LastCostRow[]> {
    const inBranches =
      branchIds === 'all'
        ? Prisma.sql`true`
        : Prisma.sql`i.branch_id = ANY(${[...branchIds]}::uuid[])`;
    return db.$queryRaw<LastCostRow[]>`
      SELECT DISTINCT ON (i.product_id) i.product_id::text AS product_id, i.unit_cost_amount
      FROM purchase_items i JOIN purchases p ON p.id = i.purchase_id
      WHERE p.status = 2 AND i.product_id = ANY(${[...productIds]}::uuid[])
        AND ${inBranches}
      ORDER BY i.product_id, p.purchased_at DESC, p.posted_at DESC, i.id DESC`;
  }
}
