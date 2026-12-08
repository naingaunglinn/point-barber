import { Injectable } from '@nestjs/common';
import {
  type AdjustmentCreate,
  AdjustmentReasonStatus,
  ErrorCode,
  type MovementResult,
  MovementType,
} from '@point/shared';

import type { Actor } from '../../../common/access/actor.js';
import { Clock } from '../../../common/clock/clock.js';
import { type Tx, TransactionRunner } from '../../../common/database/transaction-runner.js';
import { DomainEvents } from '../../../common/events/domain-events.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { Audit, Idempotency } from '../../platform/index.js';
import { type MovementRow, StockReadsRepository } from '../repositories/stock-reads.repository.js';
import { STOCK_ADJUST, auditAfter } from './audit-actions.js';
import { assertNoteIsUnicode } from './note-text.js';
import { StockLedger } from './stock-ledger.js';
import { StockViews } from './stock-views.js';
import { STOCK_ADJUSTED } from './stock-notifier.js';

// P6.STK.07 — the manual adjustment (design D10 · P6-RULE-07 · P6-RULE-12 · D-STK-05). The guard has checked
// `stock.adjust` for the branch of the body. One transaction: the idempotency try-lock, then the product and
// level locks, the data checks (archived product, disabled reason) and one MANUAL_ADJUST movement.
@Injectable()
export class Adjustments {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly idempotency: Idempotency,
    private readonly ledger: StockLedger,
    private readonly reads: StockReadsRepository,
    private readonly views: StockViews,
    private readonly audit: Audit,
    private readonly clock: Clock,
    private readonly events: DomainEvents,
  ) {}

  async record(body: AdjustmentCreate, key: string, actor: Actor): Promise<MovementResult> {
    assertNoteIsUnicode(body.note);
    return this.runner.run(async (tx) => {
      const { row } = await this.idempotency.run(tx, {
        key,
        find: () => this.reads.movementByRequestId(tx, key),
        same: (movement) =>
          movement.recorded_by_user_id === actor.user_id &&
          movement.movement_type === MovementType.MANUAL_ADJUST &&
          movement.branch_id === body.branch_id &&
          movement.product_id === body.product_id &&
          movement.quantity_delta === body.quantity_delta &&
          movement.adjustment_reason_id === body.reason_id,
        create: () => this.create(tx, body, key, actor),
      });
      return this.views.result(tx, row.id);
    });
  }

  private async create(
    tx: Tx,
    body: AdjustmentCreate,
    key: string,
    actor: Actor,
  ): Promise<MovementRow> {
    if (!(await this.reads.branchExists(tx, body.branch_id))) {
      throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    }
    const [level] = await this.ledger.lock(tx, [
      { branch_id: body.branch_id, product_id: body.product_id },
    ]);
    if (level === undefined) throw new Error('StockLedger.lock returned no row');
    if (level.product_archived_at !== null) {
      throw new ProblemException(ErrorCode.PRODUCT_ARCHIVED, 422);
    }
    const reason = await this.reads.reason(tx, body.reason_id);
    if (reason === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    if (reason.status !== AdjustmentReasonStatus.ACTIVE) {
      throw new ProblemException(ErrorCode.REASON_INACTIVE, 422);
    }

    const posted = await this.ledger.post(tx, actor.user_id, [
      {
        branch_id: body.branch_id,
        product_id: body.product_id,
        movement_type: MovementType.MANUAL_ADJUST,
        quantity_delta: body.quantity_delta,
        adjustment_reason_id: body.reason_id,
        note: body.note ?? null,
        occurred_at: this.clock.now(),
        client_request_id: key,
      },
    ]);
    const [written] = posted.movements;
    if (written === undefined) throw new Error('StockLedger.post wrote no movement');
    const stored = await this.reads.movement(tx, written.id);
    if (stored === null) throw new Error('the movement just written is missing');
    await this.audit.emit({
      action: STOCK_ADJUST,
      entity_type: 'stock_movements',
      entity_id: stored.id,
      after: auditAfter(stored),
      branch_id: body.branch_id,
    });
    // D12: the in-process event `StockNotifier` turns into `stock.adjusted` after the commit — no `rooms`, so no
    // socket gets it; ids and numbers only (RT-11 = B).
    this.events.collect({
      name: STOCK_ADJUSTED,
      payload: {
        movement_id: stored.id,
        branch_id: body.branch_id,
        product_id: body.product_id,
        quantity_delta: body.quantity_delta,
        reason_id: body.reason_id,
        actor_user_id: actor.user_id,
      },
    });
    return stored;
  }
}
