import { Injectable } from '@nestjs/common';
import {
  type CountPost as CountPostBody,
  ErrorCode,
  MovementType,
  StockCountStatus,
  type StockCountWithWarnings,
} from '@point/shared';

import type { Actor } from '../../../common/access/actor.js';
import { Clock } from '../../../common/clock/clock.js';
import { TransactionRunner } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { Audit } from '../../platform/index.js';
import { StockCountsRepository } from '../repositories/stock-counts.repository.js';
import { StockLedger } from '../stock/stock-ledger.js';
import { assertFresh } from '../transfers/transfer-checks.js';
import { invalidTransition, notFound } from './count-checks.js';
import { CountDto } from './count-dto.js';
import { CountEvents } from './count-events.js';
import { adjustmentsOf, summarise } from './count-math.js';

// P6.CNT.07 — post (add-stock-counts design D4 · D8 · P6-RULE-02 · P6-RULE-10 · P6-RULE-12 · F-P6-07 · R2-19 ·
// owner D9): the count row `FOR UPDATE` first, then the state, the stale stamp and the uncounted lines, then one
// COUNT_ADJUST per difference through `StockLedger.post` (the product rows `FOR SHARE`, the level rows last, in
// the one order), then the header. A movement of the branch after the start stays as recorded: the quantity is
// counted − the expected quantity snapshotted at the start. Below zero is a warning, never a refusal (P6-RULE-03).

export const COUNT_POST = 'stock_count.post';

@Injectable()
export class CountPost {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly repository: StockCountsRepository,
    private readonly ledger: StockLedger,
    private readonly dto: CountDto,
    private readonly audit: Audit,
    private readonly events: CountEvents,
    private readonly clock: Clock,
  ) {}

  /** 200 `StockCountWithWarnings`, full values. A POSTED count answers as it is, with no write and no audit row. */
  post(id: string, body: CountPostBody, actor: Actor): Promise<StockCountWithWarnings> {
    return this.runner.run(async (tx) => {
      const count = await this.repository.lock(tx, id);
      if (count === null) throw notFound();
      if (count.status === StockCountStatus.POSTED) {
        this.audit.skip();
        return { ...(await this.dto.detail(tx, count)), warnings: [] };
      }
      if (count.status !== StockCountStatus.IN_PROGRESS) throw invalidTransition(count);
      if (body.expected_updated_at !== undefined) {
        assertFresh(count.updated_at, body.expected_updated_at);
      }
      const lines = await this.repository.linesOf(tx, id);
      const summary = summarise(lines);
      if (summary.uncounted > 0) {
        throw new ProblemException(ErrorCode.COUNT_INCOMPLETE, 422, {
          context: { uncounted: summary.uncounted },
        });
      }

      const at = this.clock.now();
      const adjustments = adjustmentsOf(lines);
      const posted = await this.ledger.post(
        tx,
        actor.user_id,
        adjustments.map((adjustment) => ({
          branch_id: count.branch_id,
          product_id: adjustment.product_id,
          movement_type: MovementType.COUNT_ADJUST,
          quantity_delta: adjustment.quantity_delta,
          ref: { stock_count_item_id: adjustment.item_id },
          occurred_at: at,
        })),
      );
      await this.repository.setPosted(tx, id, actor.user_id, at);
      await this.audit.emit({
        action: COUNT_POST,
        entity_type: 'stock_counts',
        entity_id: id,
        branch_id: count.branch_id,
        before: { status: count.status },
        after: {
          status: StockCountStatus.POSTED,
          different: summary.different,
          short_quantity: summary.short_quantity,
          over_quantity: summary.over_quantity,
          movement_ids: posted.movements.map((movement) => movement.id),
        },
      });
      const row = await this.repository.find(tx, id);
      if (row === null) throw new Error('stock count vanished inside its own transaction');
      const detail = await this.dto.detail(tx, row);
      this.events.updated(detail);
      // Only a post that moved stock tells the admins (owner D9 / F12); a repeat or a no-difference post says nothing.
      if (posted.movements.length > 0) {
        this.events.posted({
          count_id: id,
          branch_id: count.branch_id,
          different: summary.different,
          short_quantity: summary.short_quantity,
          over_quantity: summary.over_quantity,
          actor_user_id: actor.user_id,
        });
      }
      return { ...detail, warnings: posted.warnings };
    });
  }
}
