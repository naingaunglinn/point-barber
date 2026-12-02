import { Injectable } from '@nestjs/common';
import { ErrorCode, type MovementResult, type StockLevel, type StockMovement } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { DisplayNames } from '../../people/index.js';
import { StockReadsRepository } from '../repositories/stock-reads.repository.js';
import { toStockLevel, toStockMovement, warningsOf } from './stock-dto.js';

// What a stock write answers with (add-stock-levels-usage design D9 · D10 · OpenAPI `MovementResult` /
// `StockLevel`): the stored movement with its balance after, the level row as it stands, and the warning of
// that row's state. Read inside the write's transaction, after the ledger posted, so a first answer and a
// replay (200, "the same movement and the current level") come from one code path.
@Injectable()
export class StockViews {
  constructor(
    private readonly reads: StockReadsRepository,
    private readonly names: DisplayNames,
  ) {}

  /** The level of one pair: a missing row is quantity 0 (SL3 ★). */
  async level(db: Tx, branchId: string, productId: string): Promise<StockLevel> {
    const product = await this.reads.product(db, productId);
    if (product === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    return toStockLevel({
      branch_id: branchId,
      product,
      level: await this.reads.level(db, branchId, productId),
      incoming_quantity: await this.reads.incomingQuantity(db, branchId, productId),
    });
  }

  async movement(db: Tx, id: string): Promise<StockMovement> {
    const movement = await this.reads.movement(db, id);
    if (movement === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    const product = await this.reads.product(db, movement.product_id);
    if (product === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    const reason =
      movement.adjustment_reason_id === null
        ? null
        : await this.reads.reason(db, movement.adjustment_reason_id);
    const locale = await this.names.callerLocale();
    const names = await this.names.ofUsers([movement.recorded_by_user_id], locale);
    return toStockMovement({
      movement,
      product,
      reason,
      balance_after: await this.reads.balanceAfter(db, movement),
      recorded_by: names.get(movement.recorded_by_user_id) ?? '',
    });
  }

  /** `MovementResult { movement, level, warnings }` of a stored movement. */
  async result(db: Tx, movementId: string): Promise<MovementResult> {
    const movement = await this.movement(db, movementId);
    const level = await this.level(db, movement.branch_id, movement.product.id);
    return { movement, level, warnings: warningsOf(level) };
  }
}
