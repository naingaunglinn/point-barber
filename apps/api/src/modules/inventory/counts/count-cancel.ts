import { Injectable } from '@nestjs/common';
import {
  type CountCancel as CountCancelBody,
  ErrorCode,
  type StockCount,
  StockCountStatus,
} from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import { TransactionRunner } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { Audit } from '../../platform/index.js';
import { StockCountsRepository } from '../repositories/stock-counts.repository.js';
import { assertNoZawgyi } from '../transfers/transfer-checks.js';
import { invalidTransition, notFound } from './count-checks.js';
import { CountDto } from './count-dto.js';
import { CountEvents } from './count-events.js';

// P6.CNT.08 — cancel (add-stock-counts design D4 · D9 · P6-RULE-12 · API-DATA-11): the count row `FOR UPDATE`, then
// IN_PROGRESS → CANCELLED with the reason in the audit row (the table has no column for it); the lines stay
// (D-DAT-05); no movement. CANCELLED answers 200 as it is with no audit row; POSTED is 409.

export const COUNT_CANCEL = 'stock_count.cancel';

@Injectable()
export class CountCancel {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly repository: StockCountsRepository,
    private readonly dto: CountDto,
    private readonly audit: Audit,
    private readonly events: CountEvents,
    private readonly clock: Clock,
  ) {}

  /** 200 `StockCount`, full values — a cancelled count is no longer blind. */
  async cancel(id: string, body: CountCancelBody): Promise<StockCount> {
    // 400 `reason_required`, not `validation` (OpenAPI note · Part 6 §12); then Zawgyi (API-SHAPE-05).
    if (body.reason === '') throw new ProblemException(ErrorCode.REASON_REQUIRED, 400);
    assertNoZawgyi({ reason: body.reason });
    return await this.runner.run(async (tx) => {
      const count = await this.repository.lock(tx, id);
      if (count === null) throw notFound();
      if (count.status === StockCountStatus.CANCELLED) {
        this.audit.skip();
        return this.dto.detail(tx, count);
      }
      if (count.status !== StockCountStatus.IN_PROGRESS) throw invalidTransition(count);
      await this.repository.setCancelled(tx, id, this.clock.now());
      await this.audit.emit({
        action: COUNT_CANCEL,
        entity_type: 'stock_counts',
        entity_id: id,
        branch_id: count.branch_id,
        before: { status: count.status },
        after: { status: StockCountStatus.CANCELLED },
        reason: body.reason,
      });
      const row = await this.repository.find(tx, id);
      if (row === null) throw new Error('stock count vanished inside its own transaction');
      const detail = await this.dto.detail(tx, row);
      this.events.updated(detail);
      return detail;
    });
  }
}
