import { Injectable } from '@nestjs/common';
import {
  ErrorCode,
  type Mmk,
  type Purchase,
  type PurchaseCancel,
  type PurchaseCreate,
  type PurchaseItemInput,
  type PurchaseItemsReplace,
  PurchaseStatus,
  type PurchaseUpdate,
  businessDateOf,
  moneyFromWire,
  moneyToWire,
  toMmtIso,
} from '@point/shared';

import type { Actor } from '../../../common/access/actor.js';
import type { GrantSet } from '../../../common/access/grant-set.js';
import { Clock } from '../../../common/clock/clock.js';
import { DomainEvents } from '../../../common/events/domain-events.js';
import { type Tx, TransactionRunner } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { isUuid, uuidV7 } from '../../../common/http/uuid-v7.js';
import { CurrentCompany } from '../../people/index.js';
import { Audit } from '../../platform/index.js';
import {
  type PurchaseItemRow,
  type PurchaseRow,
  PurchasesRepository,
} from '../repositories/purchases.repository.js';
import { PurchaseDtos } from './purchase-dtos.js';
import {
  PurchaseChecks,
  assertDraft,
  assertFresh,
  assertNoZawgyi,
  invalidTransition,
} from './purchase-checks.js';
import { PURCHASE_POST_REQUESTED, branchIdsOf } from './purchase-notifier.js';
import { previousMonthWarning, sumOf } from './purchase-rules.js';

// The draft writes P6.PUR.02 / 04 / 05 / 06 / 08 of add-purchases (design D3 · D5 · D6 · P6-RULE-08 · P6-RULE-12 ·
// owner OPEN-40 (c)): one TransactionRunner.run each (READ COMMITTED), the purchase row `FOR UPDATE` first and every
// check after it, one audit row per committed change (P6-RULE-15). A draft moves no stock and no money; an unchanged
// edit and a repeated cancel write nothing, a repeated send to admin writes one row each time.

export const PURCHASE_CREATE = 'purchase.create';
export const PURCHASE_UPDATE = 'purchase.update';
export const PURCHASE_UPDATE_ITEMS = 'purchase.update_items';
export const PURCHASE_REQUEST_POST = 'purchase.request_post';
export const PURCHASE_CANCEL = 'purchase.cancel';
/** The audit action of post: declared by its route, written by `PurchasePost`. */
export const PURCHASE_POST = 'purchase.post';

export const PURCHASE_ENTITY = 'purchases';
const notFound = () => new ProblemException(ErrorCode.NOT_FOUND, 404);

/** The line members an audit row shows (OPEN-40 (c): every line before and after). */
export const lineAudit = (line: PurchaseItemRow) => ({
  id: line.id,
  branch_id: line.branch_id,
  product_id: line.product_id,
  product: line.products.name_en ?? line.products.name_mm,
  quantity: line.quantity,
  unit_cost_amount: moneyToWire(line.unit_cost_amount as Mmk),
});

const headerAudit = (row: PurchaseRow) => ({
  supplier_id: row.supplier_id,
  invoice_reference: row.invoice_reference,
  purchased_at: toMmtIso(row.purchased_at),
  notes: row.notes,
});

/** A body line as the money rules read it. */
const valuesOfInput = (item: PurchaseItemInput) => ({
  branch_id: item.branch_id,
  quantity: item.quantity,
  unit_cost_amount: moneyFromWire(item.unit_cost_amount),
});

const dateColumn = (at: Date): Date => new Date(`${businessDateOf(at)}T00:00:00Z`);

@Injectable()
export class PurchaseWrites {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly repository: PurchasesRepository,
    private readonly checks: PurchaseChecks,
    private readonly dtos: PurchaseDtos,
    private readonly company: CurrentCompany,
    private readonly audit: Audit,
    private readonly clock: Clock,
    private readonly events: DomainEvents,
  ) {}

  /** P6.PUR.02 — a DRAFT with its lines; nothing is locked (a new row), nothing moves. */
  create(body: PurchaseCreate, actor: Actor, grants: GrantSet): Promise<Purchase> {
    return this.runner.run(async (tx) => {
      assertNoZawgyi({ invoice_reference: body.invoice_reference, notes: body.notes });
      if (body.supplier_id !== undefined && body.supplier_id !== null) {
        await this.checks.supplier(tx, body.supplier_id);
      }
      const purchasedAt = new Date(body.purchased_at);
      this.checks.date(purchasedAt);
      await this.checks.lines(tx, body.items);
      const at = this.clock.now();
      const id = uuidV7(at.getTime());
      await this.repository.insert(
        tx,
        {
          id,
          company_id: await this.company.id(tx),
          supplier_id: body.supplier_id ?? null,
          invoice_reference: body.invoice_reference ?? null,
          purchased_at: purchasedAt,
          business_date: dateColumn(purchasedAt),
          notes: body.notes ?? null,
          total_amount: sumOf(body.items.map(valuesOfInput)),
          created_by_user_id: actor.user_id,
          at,
        },
        body.items.map((item, index) => ({
          // One id per line, rising with its place in the body, so the page shows the lines as they were typed.
          id: uuidV7(at.getTime() + index),
          branch_id: item.branch_id,
          product_id: item.product_id,
          quantity: item.quantity,
          unit_cost_amount: BigInt(item.unit_cost_amount),
        })),
      );
      const row = await this.stored(tx, id);
      await this.audit.emit({
        action: PURCHASE_CREATE,
        entity_type: PURCHASE_ENTITY,
        entity_id: id,
        before: null,
        after: { ...headerAudit(row), items: (await this.repository.items(tx, id)).map(lineAudit) },
      });
      return this.dtos.detail(tx, row, grants, {
        warnings: previousMonthWarning(purchasedAt, at),
      });
    });
  }

  /** P6.PUR.04 — the four header members, merged with the stored row; a body that changes nothing writes nothing. */
  updateHeader(id: string, body: PurchaseUpdate, grants: GrantSet): Promise<Purchase> {
    return this.runner.run(async (tx) => {
      const stored = await this.lockDraft(tx, id, body.expected_updated_at);
      assertNoZawgyi({ invoice_reference: body.invoice_reference, notes: body.notes });
      const purchasedAt = body.purchased_at === undefined ? undefined : new Date(body.purchased_at);
      const changes = {
        ...(body.supplier_id !== undefined && body.supplier_id !== stored.supplier_id
          ? { supplier_id: body.supplier_id }
          : {}),
        ...(body.invoice_reference !== undefined &&
        body.invoice_reference !== stored.invoice_reference
          ? { invoice_reference: body.invoice_reference }
          : {}),
        ...(purchasedAt !== undefined && purchasedAt.getTime() !== stored.purchased_at.getTime()
          ? { purchased_at: purchasedAt }
          : {}),
        ...(body.notes !== undefined && body.notes !== stored.notes ? { notes: body.notes } : {}),
      };
      const changed = Object.keys(changes) as (keyof typeof changes)[];
      if (changed.length === 0) {
        this.audit.skip();
        return this.dtos.detail(tx, stored, grants);
      }
      if (changes.supplier_id !== undefined && changes.supplier_id !== null) {
        await this.checks.supplier(tx, changes.supplier_id);
      }
      if (changes.purchased_at !== undefined) this.checks.date(changes.purchased_at);
      const at = this.clock.now();
      await this.repository.update(tx, id, {
        ...changes,
        ...(changes.purchased_at === undefined
          ? {}
          : { business_date: dateColumn(changes.purchased_at) }),
        updated_at: at,
      });
      const row = await this.stored(tx, id);
      await this.audit.emit({
        action: PURCHASE_UPDATE,
        entity_type: PURCHASE_ENTITY,
        entity_id: id,
        before: Object.fromEntries(changed.map((member) => [member, headerAudit(stored)[member]])),
        after: Object.fromEntries(changed.map((member) => [member, headerAudit(row)[member]])),
      });
      return this.dtos.detail(tx, row, grants, {
        warnings:
          changes.purchased_at === undefined ? [] : previousMonthWarning(changes.purchased_at, at),
      });
    });
  }

  /**
   * P6.PUR.05 — lines matched by `id`: kept ones changed in place, new ones inserted, missing ones deleted (owner
   * OPEN-40 (c) — a DRAFT moved nothing); one audit row with the full lines before and after.
   */
  replaceItems(id: string, body: PurchaseItemsReplace, grants: GrantSet): Promise<Purchase> {
    return this.runner.run(async (tx) => {
      await this.lockDraft(tx, id, body.expected_updated_at);
      const before = await this.repository.items(tx, id);
      await this.checks.lines(tx, body.items, new Set(before.map((line) => line.id)));
      const at = this.clock.now();
      const kept = new Map(before.map((line) => [line.id, line]));
      const keptIds = new Set(
        body.items.flatMap((item) => (item.id === undefined || item.id === null ? [] : [item.id])),
      );
      // The unique index (purchase, branch, product) is not deferrable: a kept line that takes another branch or
      // product (a swap of two lines, or a key freed by a removed line) is deleted and inserted again with its id
      // and creation time, after every removed line is gone, so no statement meets a duplicate. Quantity and cost
      // changes stay updates.
      const moved = body.items.flatMap((item) => {
        const line = item.id === undefined || item.id === null ? undefined : kept.get(item.id);
        return line !== undefined &&
          (line.product_id !== item.product_id || line.branch_id !== item.branch_id)
          ? [{ line, item }]
          : [];
      });
      await this.repository.deleteItems(tx, [
        ...before.filter((line) => !keptIds.has(line.id)).map((line) => line.id),
        ...moved.map(({ line }) => line.id),
      ]);
      for (const item of body.items) {
        const line = item.id === undefined || item.id === null ? undefined : kept.get(item.id);
        if (
          line?.product_id === item.product_id &&
          line.branch_id === item.branch_id &&
          (line.quantity !== item.quantity ||
            line.unit_cost_amount !== BigInt(item.unit_cost_amount))
        ) {
          await this.repository.updateItem(tx, line.id, {
            quantity: item.quantity,
            unit_cost_amount: BigInt(item.unit_cost_amount),
          });
        }
      }
      await this.repository.insertItems(
        tx,
        id,
        moved.map(({ line, item }) => ({
          id: line.id,
          branch_id: item.branch_id,
          product_id: item.product_id,
          quantity: item.quantity,
          unit_cost_amount: BigInt(item.unit_cost_amount),
          created_at: line.created_at,
        })),
        at,
      );
      await this.repository.insertItems(
        tx,
        id,
        body.items
          .filter((item) => item.id === undefined || item.id === null)
          .map((item, index) => ({
            id: uuidV7(at.getTime() + index),
            branch_id: item.branch_id,
            product_id: item.product_id,
            quantity: item.quantity,
            unit_cost_amount: BigInt(item.unit_cost_amount),
          })),
        at,
      );
      await this.repository.update(tx, id, {
        total_amount: sumOf(body.items.map(valuesOfInput)),
        updated_at: at,
      });
      const row = await this.stored(tx, id);
      await this.audit.emit({
        action: PURCHASE_UPDATE_ITEMS,
        entity_type: PURCHASE_ENTITY,
        entity_id: id,
        before: { items: before.map(lineAudit) },
        after: { items: (await this.repository.items(tx, id)).map(lineAudit) },
      });
      return this.dtos.detail(tx, row, grants);
    });
  }

  /**
   * P6.PUR.06 — the audit row is the only write (D6): `updated_at` stays, so the standing request reads from the row
   * (`occurred_at` ≥ `updated_at`). A repeat writes another row. The clock is read after the lock, so a request
   * that waited for an edit is never older than that edit.
   */
  requestPost(id: string, actor: Actor, grants: GrantSet): Promise<Purchase> {
    return this.runner.run(async (tx) => {
      const stored = await this.lock(tx, id);
      assertDraft(stored);
      const at = this.clock.now();
      await this.audit.emit({
        action: PURCHASE_REQUEST_POST,
        entity_type: PURCHASE_ENTITY,
        entity_id: id,
        before: null,
        after: { post_requested_at: toMmtIso(at) },
      });
      // After the commit `PurchaseNotifier` tells the posters (D10): ids and counts, never an amount or a name.
      const lines = await this.repository.items(tx, id);
      this.events.collect({
        name: PURCHASE_POST_REQUESTED,
        payload: {
          purchase_id: id,
          branch_ids: branchIdsOf(lines),
          line_count: lines.length,
          actor_user_id: actor.user_id,
          created_by_user_id: stored.created_by_user_id,
        },
      });
      return this.dtos.detail(tx, stored, grants, {
        requestedBy: { at, user_id: actor.user_id },
      });
    });
  }

  /** P6.PUR.08 — a DRAFT becomes CANCELLED with its reason in the audit row (no column); a repeat is 200 and writes nothing. */
  cancel(id: string, body: PurchaseCancel, grants: GrantSet): Promise<Purchase> {
    return this.runner.run(async (tx) => {
      const stored = await this.lock(tx, id);
      if (stored.status === PurchaseStatus.CANCELLED) {
        this.audit.skip();
        return this.dtos.detail(tx, stored, grants);
      }
      if (stored.status !== PurchaseStatus.DRAFT) throw invalidTransition(stored);
      if (body.reason === '') throw new ProblemException(ErrorCode.REASON_REQUIRED, 400);
      assertNoZawgyi({ reason: body.reason });
      const at = this.clock.now();
      await this.repository.update(tx, id, {
        status: PurchaseStatus.CANCELLED,
        cancelled_at: at,
        updated_at: at,
      });
      const row = await this.stored(tx, id);
      await this.audit.emit({
        action: PURCHASE_CANCEL,
        entity_type: PURCHASE_ENTITY,
        entity_id: id,
        before: { status: stored.status },
        after: { status: row.status, cancelled_at: toMmtIso(at) },
        reason: body.reason,
      });
      return this.dtos.detail(tx, row, grants);
    });
  }

  /** The purchase locked first (D3); 404 for an unknown id. */
  async lock(tx: Tx, id: string): Promise<PurchaseRow> {
    const row = isUuid(id) ? await this.repository.lock(tx, id) : null;
    if (row === null) throw notFound();
    return row;
  }

  /** A DRAFT whose token matches: state first (409 `invalid_transition`), then the stale check (409 `conflict`). */
  private async lockDraft(tx: Tx, id: string, expected: string): Promise<PurchaseRow> {
    const row = await this.lock(tx, id);
    assertDraft(row);
    assertFresh(row.updated_at, expected);
    return row;
  }

  private async stored(tx: Tx, id: string): Promise<PurchaseRow> {
    const row = await this.repository.find(tx, id);
    if (row === null) throw new Error(`purchase ${id} vanished inside its own transaction`);
    return row;
  }
}
