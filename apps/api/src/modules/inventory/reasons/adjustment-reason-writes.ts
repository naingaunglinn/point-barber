import { Injectable } from '@nestjs/common';
import {
  type AdjustmentReason,
  type AdjustmentReasonCreate,
  type AdjustmentReasonRename,
  AdjustmentReasonStatus,
  type AdjustmentReasonStatusChange,
  ErrorCode,
  type IdsOrder,
} from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { isUuid, uuidV7 } from '../../../common/http/uuid-v7.js';
import { CurrentCompany } from '../../people/index.js';
import { Audit } from '../../platform/index.js';
import {
  assertFresh,
  assertNoZawgyi,
  assertSameIdSet,
  changedMembers,
} from '../catalogue-rules.js';
import {
  type AdjustmentReasonRow,
  StockAdjustmentReasonsRepository,
} from '../repositories/stock-adjustment-reasons.repository.js';
import { toAdjustmentReason } from './adjustment-reason-mapper.js';

// P6.RSN.02 – 05 — the company-master writes of the stock adjustment reasons (add-product-catalogue design
// D1 / D4 / D7 / D8 / D9 · 🔒 D-STK-05: disabled and enabled, never deleted, never archived). Each runs
// inside the caller's TransactionRunner.run; the reason row is the only row lock taken first and every check
// runs after it (CG-DB-06). Each committed write leaves one audit row with branch_id NULL — a company
// master (P6-RULE-15 · API-AUD-01). The write-off setting's lock on a disable (409 `reason_in_use_by_setting`)
// arrives with `add-product-lines` (PC8 ★).

export const ADJUSTMENT_REASON_CREATE = 'stock_adjustment_reason.create';
export const ADJUSTMENT_REASON_UPDATE = 'stock_adjustment_reason.update';
export const ADJUSTMENT_REASON_DISABLE = 'stock_adjustment_reason.disable';
export const ADJUSTMENT_REASON_ENABLE = 'stock_adjustment_reason.enable';
export const ADJUSTMENT_REASON_REORDER = 'stock_adjustment_reason.reorder';
const ENTITY = 'stock_adjustment_reasons';

/** The members a rename may change (P6.RSN.03). */
const EDITABLE = ['name_mm', 'name_en'] as const;

const notFound = () => new ProblemException(ErrorCode.NOT_FOUND, 404);
const alreadyExists = () => new ProblemException(ErrorCode.ALREADY_EXISTS, 409);

/** The stored members — the `after_data` of a create (design D9). */
const storedMembers = (row: AdjustmentReasonRow) => ({
  name_mm: row.name_mm,
  name_en: row.name_en,
  sort_order: row.sort_order,
  status: row.status,
});

@Injectable()
export class AdjustmentReasonWrites {
  constructor(
    private readonly repository: StockAdjustmentReasonsRepository,
    private readonly company: CurrentCompany,
    private readonly audit: Audit,
    private readonly clock: Clock,
  ) {}

  /**
   * P6.RSN.02 — an ACTIVE reason placed last among all reasons unless a `sort_order` is sent (PC1 · design
   * D7): Zawgyi first, then the trimmed Myanmar name checked against every reason, disabled ones included
   * (409 `already_exists`; the index `stock_adjustment_reasons_name` decides a race).
   */
  async create(tx: Tx, body: AdjustmentReasonCreate): Promise<AdjustmentReason> {
    assertNoZawgyi({ name_mm: body.name_mm, name_en: body.name_en });
    const companyId = await this.company.id(tx);
    if (await this.repository.nameTaken(tx, companyId, body.name_mm)) throw alreadyExists();
    const now = this.clock.now();
    const id = uuidV7(now.getTime());
    await this.repository.insert(tx, {
      id,
      company_id: companyId,
      name_mm: body.name_mm,
      name_en: body.name_en ?? null,
      sort_order: body.sort_order ?? (await this.repository.nextSortOrder(tx, companyId)),
      at: now,
    });
    const row = await this.read(tx, companyId, id);
    await this.audit.emit({
      action: ADJUSTMENT_REASON_CREATE,
      entity_type: ENTITY,
      entity_id: id,
      branch_id: null,
      before: null,
      after: storedMembers(row),
    });
    return toAdjustmentReason(row);
  }

  /**
   * P6.RSN.03 — a rename: the row under its lock (unknown → 404), Zawgyi → 400, a stale
   * `expected_updated_at` → 409 `conflict` (to the millisecond — API-IDEM-04), a name taken by any other
   * reason → 409 `already_exists`, then only the changed members, or nothing and no audit row. A past
   * movement keeps its reason id (it holds the id, not the name).
   */
  async rename(tx: Tx, id: string, body: AdjustmentReasonRename): Promise<AdjustmentReason> {
    const companyId = await this.company.id(tx);
    const stored = await this.lock(tx, companyId, id);
    const { expected_updated_at: expected, ...members } = body;
    assertNoZawgyi({ name_mm: members.name_mm, name_en: members.name_en });
    assertFresh(stored.updated_at, expected);
    const { before, after } = changedMembers(stored, members, EDITABLE);
    if (Object.keys(after).length === 0) {
      this.audit.skip();
      return toAdjustmentReason(stored);
    }
    if (
      'name_mm' in after &&
      members.name_mm !== undefined &&
      (await this.repository.nameTaken(tx, companyId, members.name_mm, id))
    ) {
      throw alreadyExists();
    }
    await this.repository.updateMembers(tx, id, members, this.clock.now());
    await this.audit.emit({
      action: ADJUSTMENT_REASON_UPDATE,
      entity_type: ENTITY,
      entity_id: id,
      branch_id: null,
      before,
      after,
    });
    return toAdjustmentReason(await this.read(tx, companyId, id));
  }

  /**
   * P6.RSN.04 — disable or enable: the row stays in its place with its references; the status it already
   * has answers 200 and writes nothing (no audit row). The audit action follows the status sent.
   */
  async setStatus(
    tx: Tx,
    id: string,
    body: AdjustmentReasonStatusChange,
  ): Promise<AdjustmentReason> {
    const companyId = await this.company.id(tx);
    const stored = await this.lock(tx, companyId, id);
    if (stored.status === body.status) {
      this.audit.skip();
      return toAdjustmentReason(stored);
    }
    await this.repository.updateMembers(tx, id, { status: body.status }, this.clock.now());
    await this.audit.emit({
      action:
        body.status === AdjustmentReasonStatus.INACTIVE
          ? ADJUSTMENT_REASON_DISABLE
          : ADJUSTMENT_REASON_ENABLE,
      entity_type: ENTITY,
      entity_id: id,
      branch_id: null,
      before: { status: stored.status },
      after: { status: body.status },
    });
    return toAdjustmentReason(await this.read(tx, companyId, id));
  }

  /**
   * P6.RSN.05 — `ids` must be every reason of the company exactly once, disabled ones included (else 400
   * `validation` on `ids`, nothing written); then `sort_order` = 1 … n, and an order already stored writes
   * nothing (design D4 · D7 · D8). The answer lists every reason in the new order.
   */
  async reorder(tx: Tx, body: IdsOrder): Promise<AdjustmentReason[]> {
    const companyId = await this.company.id(tx);
    const locked = await this.repository.lockAll(tx, companyId);
    assertSameIdSet(body.ids, new Set(locked.map((row) => row.id)));
    const stored = new Map(locked.map((row) => [row.id, row]));
    const moved = body.ids.filter((id, index) => stored.get(id)?.sort_order !== index + 1);
    if (moved.length === 0) {
      this.audit.skip();
    } else {
      const now = this.clock.now();
      for (const [index, id] of body.ids.entries()) {
        if (stored.get(id)?.sort_order !== index + 1) {
          await this.repository.updateMembers(tx, id, { sort_order: index + 1 }, now);
        }
      }
      await this.audit.emit({
        action: ADJUSTMENT_REASON_REORDER,
        entity_type: ENTITY,
        entity_id: null,
        branch_id: null,
        before: { ids: locked.map((row) => row.id) },
        after: { ids: body.ids },
      });
    }
    const rows = await this.repository.list(tx, companyId, [
      AdjustmentReasonStatus.INACTIVE,
      AdjustmentReasonStatus.ACTIVE,
    ]);
    return rows.map(toAdjustmentReason);
  }

  /** The row locked FOR UPDATE first (design D4); 404 for an id that is no reason of the company. */
  private async lock(tx: Tx, companyId: string, id: string): Promise<AdjustmentReasonRow> {
    const row = isUuid(id) ? await this.repository.lockById(tx, companyId, id) : null;
    if (row === null) throw notFound();
    return row;
  }

  /** The row read after a write inside the same transaction. */
  private async read(tx: Tx, companyId: string, id: string): Promise<AdjustmentReasonRow> {
    const row = await this.repository.find(tx, companyId, id);
    if (row === null)
      throw new Error(`stock adjustment reason ${id} vanished inside its transaction`);
    return row;
  }
}
