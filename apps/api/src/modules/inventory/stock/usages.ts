import { Injectable } from '@nestjs/common';
import {
  AdjustmentReasonStatus,
  ErrorCode,
  type MovementResult,
  MovementType,
  type UsageCreate,
  todayMmt,
} from '@point/shared';

import type { Actor } from '../../../common/access/actor.js';
import type { GrantSet } from '../../../common/access/grant-set.js';
import { Clock } from '../../../common/clock/clock.js';
import { type Tx, TransactionRunner } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { Audit, Idempotency } from '../../platform/index.js';
import { type MovementRow, StockReadsRepository } from '../repositories/stock-reads.repository.js';
import { STOCK_USAGE, auditAfter } from './audit-actions.js';
import { assertNoteIsUnicode } from './note-text.js';
import { StockLedger } from './stock-ledger.js';
import { assertUsageBranch } from './stock-reach.js';
import { StockViews } from './stock-views.js';
import { UsageBranch } from './usage-branch.js';

// P6.STK.05 — "Used up a bottle / box" (design D9 · P6-RULE-06 · P6-RULE-12 · SL2 ★). One transaction:
// the idempotency try-lock, then a replay answers the stored movement, else the usage branch, the product
// and level locks (`StockLedger.lock`), the data checks and one USAGE_OUT movement. Below zero is accepted
// (`warnings`); only an archived product and a disabled reason are refused. No self-undo: nothing deletes or
// reverses a usage — a manager corrects with an adjustment.
@Injectable()
export class Usages {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly idempotency: Idempotency,
    private readonly ledger: StockLedger,
    private readonly branches: UsageBranch,
    private readonly reads: StockReadsRepository,
    private readonly views: StockViews,
    private readonly audit: Audit,
    private readonly clock: Clock,
  ) {}

  async record(
    body: UsageCreate,
    key: string,
    actor: Actor,
    grants: GrantSet,
  ): Promise<MovementResult> {
    assertNoteIsUnicode(body.note);
    return this.runner.run(async (tx) => {
      const { row } = await this.idempotency.run(tx, {
        key,
        find: () => this.reads.movementByRequestId(tx, key),
        // An omitted `branch_id` is never compared: a clock-out between the tap and the retry is no mismatch.
        same: (movement) =>
          movement.recorded_by_user_id === actor.user_id &&
          movement.movement_type === MovementType.USAGE_OUT &&
          movement.product_id === body.product_id &&
          -movement.quantity_delta === body.quantity &&
          (body.branch_id === undefined ||
            body.branch_id === null ||
            movement.branch_id === body.branch_id),
        create: () => this.create(tx, body, key, actor, grants),
      });
      return this.views.result(tx, row.id);
    });
  }

  private async create(
    tx: Tx,
    body: UsageCreate,
    key: string,
    actor: Actor,
    grants: GrantSet,
  ): Promise<MovementRow> {
    const now = this.clock.now();
    const branchId = await this.branches.resolve(tx, {
      employee_id: actor.employee_id,
      branch_id: body.branch_id,
      today: todayMmt(now),
    });
    assertUsageBranch(grants, branchId);
    if (!(await this.reads.branchExists(tx, branchId))) {
      throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    }

    // Locks first (D4: the product row, then the level row), every data check after them.
    const [level] = await this.ledger.lock(tx, [
      { branch_id: branchId, product_id: body.product_id },
    ]);
    if (level === undefined) throw new Error('StockLedger.lock returned no row');
    if (level.product_archived_at !== null) {
      throw new ProblemException(ErrorCode.PRODUCT_ARCHIVED, 422);
    }
    const reasonId = body.adjustment_reason_id ?? null;
    if (reasonId !== null) {
      const reason = await this.reads.reason(tx, reasonId);
      if (reason === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
      if (reason.status !== AdjustmentReasonStatus.ACTIVE) {
        throw new ProblemException(ErrorCode.REASON_INACTIVE, 422);
      }
    }

    const posted = await this.ledger.post(tx, actor.user_id, [
      {
        branch_id: branchId,
        product_id: body.product_id,
        movement_type: MovementType.USAGE_OUT,
        quantity_delta: -body.quantity,
        adjustment_reason_id: reasonId,
        note: body.note ?? null,
        occurred_at: now,
        client_request_id: key,
      },
    ]);
    const [written] = posted.movements;
    if (written === undefined) throw new Error('StockLedger.post wrote no movement');
    const stored = await this.reads.movement(tx, written.id);
    if (stored === null) throw new Error('the movement just written is missing');
    await this.audit.emit({
      action: STOCK_USAGE,
      entity_type: 'stock_movements',
      entity_id: stored.id,
      after: auditAfter(stored),
      branch_id: branchId,
    });
    return stored;
  }
}
