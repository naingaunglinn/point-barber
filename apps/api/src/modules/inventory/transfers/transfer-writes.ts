import { Injectable } from '@nestjs/common';
import {
  ErrorCode,
  ReceiverType,
  type StockTransfer,
  StockTransferStatus,
  type TransferCancel,
  type TransferCreate,
  type TransferItemsReplace,
  type TransferUpdate,
  toMmtIso,
} from '@point/shared';

import type { Actor } from '../../../common/access/actor.js';
import type { GrantSet } from '../../../common/access/grant-set.js';
import { Clock } from '../../../common/clock/clock.js';
import { type Tx, TransactionRunner } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { isUuid, uuidV7 } from '../../../common/http/uuid-v7.js';
import { Audit } from '../../platform/index.js';
import {
  type TransferItemRow,
  type TransferRow,
  TransfersRepository,
} from '../repositories/transfers.repository.js';
import { TransferDtos } from './transfer-dtos.js';
import { TransferChecks, assertDraft, assertFresh, assertNoZawgyi } from './transfer-checks.js';
import { mergedReceiver } from './transfer-rules.js';

// The draft writes P6.TRF.03 / 05 / 06 / 09 of add-stock-transfers (design D3 · D5 · P6-RULE-09 · P6-RULE-12 · owner
// OPEN-40 (c)): one TransactionRunner.run each (READ COMMITTED), the transfer row `FOR UPDATE` first and every check
// after it, one audit row per committed change with `branch_id` = the sending branch (P6-RULE-15). A draft moves
// no stock; an unchanged edit and a repeated cancel write nothing.

export const TRANSFER_CREATE = 'transfer.create';
export const TRANSFER_UPDATE = 'transfer.update';
export const TRANSFER_UPDATE_ITEMS = 'transfer.update_items';
export const TRANSFER_CANCEL = 'transfer.cancel';
/** The audit actions of send and receive: declared by their routes now, written by the send / receive part (A3). */
export const TRANSFER_SEND = 'transfer.send';
export const TRANSFER_RECEIVE = 'transfer.receive';

export const TRANSFER_ENTITY = 'stock_transfers';
const notFound = () => new ProblemException(ErrorCode.NOT_FOUND, 404);

/** The line members an audit row shows: ids and quantities, with the product name of the line. */
export const lineAudit = (line: TransferItemRow) => ({
  id: line.id,
  product_id: line.product_id,
  product: line.products.name_en ?? line.products.name_mm,
  quantity_sent: line.quantity_sent,
});

const headerAudit = (row: TransferRow) => ({
  from_branch_id: row.from_branch_id,
  to_branch_id: row.to_branch_id,
  receiver_type: row.receiver_type,
  receiver_employee_id: row.receiver_employee_id,
  notes: row.notes,
});

@Injectable()
export class TransferWrites {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly repository: TransfersRepository,
    private readonly checks: TransferChecks,
    private readonly dtos: TransferDtos,
    private readonly audit: Audit,
    private readonly clock: Clock,
  ) {}

  /** P6.TRF.03 — a DRAFT with its lines; nothing is locked (a new row), nothing moves. */
  create(body: TransferCreate, actor: Actor, grants: GrantSet): Promise<StockTransfer> {
    return this.runner.run(async (tx) => {
      assertNoZawgyi({ notes: body.notes });
      if (body.to_branch_id === body.from_branch_id) {
        throw new ProblemException(ErrorCode.SAME_BRANCH, 422);
      }
      await this.checks.branches(tx, [body.from_branch_id, body.to_branch_id]);
      const employeeId =
        body.receiver_type === ReceiverType.EMPLOYEE ? (body.receiver_employee_id ?? null) : null;
      if (employeeId !== null) await this.checks.receiver(tx, employeeId, body.to_branch_id);
      await this.checks.lines(tx, body.items);
      const at = this.clock.now();
      const id = uuidV7(at.getTime());
      await this.repository.insert(
        tx,
        {
          id,
          from_branch_id: body.from_branch_id,
          to_branch_id: body.to_branch_id,
          receiver_type: body.receiver_type,
          receiver_employee_id: employeeId,
          notes: body.notes ?? null,
          created_by_user_id: actor.user_id,
          at,
        },
        body.items.map((item) => ({ id: uuidV7(at.getTime()), ...item })),
      );
      const row = await this.stored(tx, id);
      await this.audit.emit({
        action: TRANSFER_CREATE,
        entity_type: TRANSFER_ENTITY,
        entity_id: id,
        branch_id: row.from_branch_id,
        before: null,
        after: { ...headerAudit(row), items: (await this.repository.items(tx, id)).map(lineAudit) },
      });
      return this.dtos.detail(tx, row, actor, grants);
    });
  }

  /** P6.TRF.05 — the four header members, merged with the stored row; the sending branch never changes. */
  updateHeader(
    id: string,
    body: TransferUpdate,
    actor: Actor,
    grants: GrantSet,
  ): Promise<StockTransfer> {
    return this.runner.run(async (tx) => {
      const stored = await this.lockDraft(tx, id, body.expected_updated_at);
      assertNoZawgyi({ notes: body.notes });
      const to = body.to_branch_id ?? stored.to_branch_id;
      if (to === stored.from_branch_id) throw new ProblemException(ErrorCode.SAME_BRANCH, 422);
      const receiver = mergedReceiver(stored, body);
      const changes = {
        ...(to !== stored.to_branch_id ? { to_branch_id: to } : {}),
        ...(receiver.receiver_type !== stored.receiver_type
          ? { receiver_type: receiver.receiver_type }
          : {}),
        ...(receiver.receiver_employee_id !== stored.receiver_employee_id
          ? { receiver_employee_id: receiver.receiver_employee_id }
          : {}),
        ...(body.notes !== undefined && body.notes !== stored.notes ? { notes: body.notes } : {}),
      };
      const changed = Object.keys(changes) as (keyof typeof changes)[];
      if (changed.length === 0) {
        this.audit.skip();
        return this.dtos.detail(tx, stored, actor, grants);
      }
      // TR5 ★: the receiver is checked when the edit changes the receiving branch or the receiver, not for notes.
      if (changes.to_branch_id !== undefined) await this.checks.branches(tx, [to]);
      const recheck =
        changes.to_branch_id !== undefined ||
        changes.receiver_type !== undefined ||
        changes.receiver_employee_id !== undefined;
      if (recheck && receiver.receiver_employee_id !== null) {
        await this.checks.receiver(tx, receiver.receiver_employee_id, to);
      }
      await this.repository.update(tx, id, { ...changes, updated_at: this.clock.now() });
      const row = await this.stored(tx, id);
      await this.audit.emit({
        action: TRANSFER_UPDATE,
        entity_type: TRANSFER_ENTITY,
        entity_id: id,
        branch_id: row.from_branch_id,
        before: Object.fromEntries(changed.map((member) => [member, stored[member]])),
        after: Object.fromEntries(changed.map((member) => [member, row[member]])),
      });
      return this.dtos.detail(tx, row, actor, grants);
    });
  }

  /**
   * P6.TRF.06 — lines matched by `id`: kept ones changed in place, new ones inserted, missing ones deleted (owner
   * OPEN-40 (c) — a DRAFT moved nothing); one audit row with the full lines before and after.
   */
  replaceItems(
    id: string,
    body: TransferItemsReplace,
    actor: Actor,
    grants: GrantSet,
  ): Promise<StockTransfer> {
    return this.runner.run(async (tx) => {
      const stored = await this.lockDraft(tx, id, body.expected_updated_at);
      const before = await this.repository.items(tx, id);
      await this.checks.lines(tx, body.items, new Set(before.map((line) => line.id)));
      const at = this.clock.now();
      const kept = new Map(before.map((line) => [line.id, line]));
      const keptIds = new Set(
        body.items.flatMap((item) => (item.id === undefined ? [] : [item.id])),
      );
      // The unique index (transfer, product) is not deferrable: a kept line that takes another product (a swap of
      // two lines, or a product freed by a removed line) is deleted and inserted again with its id and creation time,
      // after every removed line is gone — so no statement meets a duplicate. Quantity-only changes stay updates.
      const moved = body.items.flatMap((item) => {
        const line = item.id === undefined ? undefined : kept.get(item.id);
        return line !== undefined && line.product_id !== item.product_id ? [{ line, item }] : [];
      });
      await this.repository.deleteItems(tx, [
        ...before.filter((line) => !keptIds.has(line.id)).map((line) => line.id),
        ...moved.map(({ line }) => line.id),
      ]);
      for (const item of body.items) {
        const line = item.id === undefined ? undefined : kept.get(item.id);
        if (line?.product_id === item.product_id && line.quantity_sent !== item.quantity_sent) {
          await this.repository.updateItem(tx, line.id, { quantity_sent: item.quantity_sent }, at);
        }
      }
      await this.repository.insertItems(
        tx,
        id,
        moved.map(({ line, item }) => ({
          id: line.id,
          product_id: item.product_id,
          quantity_sent: item.quantity_sent,
          created_at: line.created_at,
        })),
        at,
      );
      await this.repository.insertItems(
        tx,
        id,
        body.items
          .filter((item) => item.id === undefined)
          .map((item) => ({
            id: uuidV7(at.getTime()),
            product_id: item.product_id,
            quantity_sent: item.quantity_sent,
          })),
        at,
      );
      await this.repository.update(tx, id, { updated_at: at });
      const row = await this.stored(tx, id);
      await this.audit.emit({
        action: TRANSFER_UPDATE_ITEMS,
        entity_type: TRANSFER_ENTITY,
        entity_id: id,
        branch_id: stored.from_branch_id,
        before: { items: before.map(lineAudit) },
        after: { items: (await this.repository.items(tx, id)).map(lineAudit) },
      });
      return this.dtos.detail(tx, row, actor, grants);
    });
  }

  /** P6.TRF.09 — a DRAFT becomes CANCELLED with its reason in the audit row (no column); a repeat is 200 and writes nothing. */
  cancel(id: string, body: TransferCancel, actor: Actor, grants: GrantSet): Promise<StockTransfer> {
    return this.runner.run(async (tx) => {
      const stored = await this.lock(tx, id);
      if (stored.status === StockTransferStatus.CANCELLED) {
        this.audit.skip();
        return this.dtos.detail(tx, stored, actor, grants);
      }
      assertDraft(stored);
      if (body.reason === '') throw new ProblemException(ErrorCode.REASON_REQUIRED, 400);
      assertNoZawgyi({ reason: body.reason });
      const at = this.clock.now();
      await this.repository.update(tx, id, {
        status: StockTransferStatus.CANCELLED,
        cancelled_at: at,
        updated_at: at,
      });
      const row = await this.stored(tx, id);
      await this.audit.emit({
        action: TRANSFER_CANCEL,
        entity_type: TRANSFER_ENTITY,
        entity_id: id,
        branch_id: row.from_branch_id,
        before: { status: stored.status },
        after: { status: row.status, cancelled_at: toMmtIso(at) },
        reason: body.reason,
      });
      return this.dtos.detail(tx, row, actor, grants);
    });
  }

  /** The transfer locked first (D3); 404 for an unknown id. */
  private async lock(tx: Tx, id: string): Promise<TransferRow> {
    const row = isUuid(id) ? await this.repository.lock(tx, id) : null;
    if (row === null) throw notFound();
    return row;
  }

  /** A DRAFT whose token matches: state first (409 `invalid_transition`), then the stale check (409 `conflict`). */
  private async lockDraft(tx: Tx, id: string, expected: string): Promise<TransferRow> {
    const row = await this.lock(tx, id);
    assertDraft(row);
    assertFresh(row.updated_at, expected);
    return row;
  }

  private async stored(tx: Tx, id: string): Promise<TransferRow> {
    const row = await this.repository.find(tx, id);
    if (row === null) throw new Error(`transfer ${id} vanished inside its own transaction`);
    return row;
  }
}
