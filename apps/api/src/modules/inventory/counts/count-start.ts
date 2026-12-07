import { Injectable } from '@nestjs/common';
import { type CountCreate, ErrorCode, type StockCount } from '@point/shared';

import type { Actor } from '../../../common/access/actor.js';
import { Clock } from '../../../common/clock/clock.js';
import { PrismaService } from '../../../common/database/prisma.service.js';
import { TransactionRunner, type Tx } from '../../../common/database/transaction-runner.js';
import { uniqueViolationIndex } from '../../../common/database/errors.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { uuidV7 } from '../../../common/http/uuid-v7.js';
import { CurrentCompany } from '../../people/index.js';
import { Audit } from '../../platform/index.js';
import { StockCountsRepository } from '../repositories/stock-counts.repository.js';
import { assertNoZawgyi } from '../transfers/transfer-checks.js';
import { CountDto } from './count-dto.js';
import { CountEvents } from './count-events.js';
import { CountScope } from './count-scope.js';

// P6.CNT.02 — start a count (add-stock-counts design D4 · D5 · P6-RULE-10 · P6-RULE-12 · owner D8 · R2-2): one
// TransactionRunner.run at READ COMMITTED. The header does not exist yet, so nothing is locked; the partial unique
// index `stock_counts_one_in_progress` serialises two starts. No level row and no movement is written: the
// COUNT_ADJUST of the post creates a missing level row (P6-RULE-10).

export const COUNT_START = 'stock_count.start';
export const COUNT_ENTITY = 'stock_counts';
export const COUNT_ONE_IN_PROGRESS = 'stock_counts_one_in_progress';

const notFound = () => new ProblemException(ErrorCode.NOT_FOUND, 404);

@Injectable()
export class CountStart {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly prisma: PrismaService,
    private readonly repository: StockCountsRepository,
    private readonly scope: CountScope,
    private readonly dto: CountDto,
    private readonly company: CurrentCompany,
    private readonly audit: Audit,
    private readonly events: CountEvents,
    private readonly clock: Clock,
  ) {}

  /** 201 `StockCount`, blind. A race for the branch is answered like the pre-check: 409 `count_in_progress`. */
  async start(body: CountCreate, actor: Actor): Promise<StockCount> {
    try {
      return await this.runner.run((tx) => this.insert(tx, body, actor));
    } catch (error) {
      if (uniqueViolationIndex(error) !== COUNT_ONE_IN_PROGRESS) throw error;
      // The transaction rolled back; the winner is read in a new statement.
      const winner = await this.repository.inProgressAt(this.prisma, body.branch_id);
      if (winner === null) throw error;
      throw inProgress(winner.id);
    }
  }

  private async insert(tx: Tx, body: CountCreate, actor: Actor): Promise<StockCount> {
    assertNoZawgyi({ notes: body.notes });
    if (!(await this.repository.branchExists(tx, body.branch_id))) throw notFound();
    const existing = await this.repository.inProgressAt(tx, body.branch_id);
    if (existing !== null) throw inProgress(existing.id);
    const companyId = await this.company.id(tx);
    const categoryIds = body.category_ids ?? [];
    if (
      categoryIds.length > 0 &&
      (await this.repository.categoriesOf(tx, companyId, categoryIds)) !== categoryIds.length
    ) {
      throw notFound();
    }
    const lines = await this.scope.linesFor(tx, {
      company_id: companyId,
      branch_id: body.branch_id,
      category_ids: categoryIds,
    });
    if (lines.length === 0) throw new ProblemException(ErrorCode.NOTHING_TO_COUNT, 422);
    const at = this.clock.now();
    const id = uuidV7(at.getTime());
    await this.repository.insert(
      tx,
      {
        id,
        branch_id: body.branch_id,
        notes: body.notes ?? null,
        started_by_user_id: actor.user_id,
        at,
      },
      lines.map((line) => ({
        id: uuidV7(at.getTime()),
        product_id: line.product_id,
        expected_quantity: line.expected_quantity,
      })),
    );
    const row = await this.repository.find(tx, id);
    if (row === null) throw new Error('stock count vanished inside its own transaction');
    await this.audit.emit({
      action: COUNT_START,
      entity_type: COUNT_ENTITY,
      entity_id: id,
      branch_id: body.branch_id,
      before: null,
      // The requested scope has no column (P6-RULE-10): the audit row keeps it as asked.
      after: {
        branch_id: body.branch_id,
        category_ids: categoryIds,
        notes: body.notes ?? null,
        line_count: lines.length,
      },
    });
    const detail = await this.dto.detail(tx, row);
    this.events.updated(detail);
    return detail;
  }
}

/** 409 `count_in_progress` with the id of the count that blocks the start. */
export function inProgress(countId: string): ProblemException {
  return new ProblemException(ErrorCode.COUNT_IN_PROGRESS, 409, { context: { count_id: countId } });
}
