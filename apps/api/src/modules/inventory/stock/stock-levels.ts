import { Injectable } from '@nestjs/common';
import {
  type CursorPage,
  ErrorCode,
  type RecomputeBody,
  type RecomputeResult,
  type StockLevel,
  type StockLevelUpdate,
  type StockLevelsQuery,
} from '@point/shared';

import type { Actor } from '../../../common/access/actor.js';
import type { GrantSet } from '../../../common/access/grant-set.js';
import type { ReadScope } from '../../../common/access/read-scope.js';
import { Clock } from '../../../common/clock/clock.js';
import { TransactionRunner } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { isUuid } from '../../../common/http/uuid-v7.js';
import { PrismaService } from '../../../common/database/prisma.service.js';
import { CurrentCompany } from '../../people/index.js';
import { Audit } from '../../platform/index.js';
import { StockLevelReadsRepository } from '../repositories/stock-level-reads.repository.js';
import { StockLedgerRepository } from '../repositories/stock-ledger.repository.js';
import { StockReadsRepository } from '../repositories/stock-reads.repository.js';
import { STOCK_THRESHOLD_UPDATE } from './audit-actions.js';
import { decodeLevelsCursor, encodeLevelsCursor } from './levels-cursor.js';
import { LowStock } from './low-stock.js';
import { StockLedger } from './stock-ledger.js';
import { notBuilt } from './not-built.js';
import { StockViews } from './stock-views.js';
import { toStockLevel } from './stock-dto.js';

// The levels service of P6.STK.01 / 02 / 08 (design D1 · D4 · D7 · D11). Each method is built in the task
// named on it and throws until then.
@Injectable()
export class StockLevels {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly ledger: StockLedger,
    private readonly ledgerRows: StockLedgerRepository,
    private readonly lowStock: LowStock,
    private readonly reads: StockReadsRepository,
    private readonly levelReads: StockLevelReadsRepository,
    private readonly read: PrismaService,
    private readonly company: CurrentCompany,
    private readonly views: StockViews,
    private readonly audit: Audit,
    private readonly clock: Clock,
  ) {}

  /**
   * P6.STK.01 (design D7): one branch lists every active product there, a product without a row at 0 (SL3 ★);
   * without `branch_id` the existing rows of the branches in scope. One statement gives the page and `total`.
   */
  async list(query: StockLevelsQuery, scope: ReadScope): Promise<CursorPage<StockLevel>> {
    const { rows, total } = await this.levelReads.page(this.read, {
      companyId: await this.company.id(),
      ...(query.branch_id === undefined ? {} : { branchId: query.branch_id }),
      branchIds: scope === 'all' ? null : scope,
      ...(query.category_id === undefined ? {} : { categoryId: query.category_id }),
      ...(query.q === undefined ? {} : { q: query.q }),
      ...(query.state === undefined ? {} : { states: query.state }),
      ...(query.sellable === undefined ? {} : { sellable: query.sellable }),
      includeZero: query.include_zero,
      sort: query.sort,
      ...(query.cursor === undefined ? {} : { after: decodeLevelsCursor(query.cursor) }),
      take: query.limit + 1,
    });
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return {
      items: page.map((row) =>
        toStockLevel({
          branch_id: row.branch_id,
          product: row.product,
          level: row.level,
          incoming_quantity: row.incoming_quantity,
        }),
      ),
      next_cursor:
        rows.length > query.limit && last !== undefined
          ? encodeLevelsCursor({ product_id: last.product.id, branch_id: last.branch_id })
          : null,
      total,
    };
  }

  /**
   * P6.STK.02 (D4 row "threshold"): the product `FOR SHARE` and the level row `FOR UPDATE` (inserted at 0
   * when the pair has none), then the data checks — an archived product is 422; `expected_updated_at`, when
   * sent, must equal the row's `updated_at` (null for a row this call created), else 409 `conflict`; omitted
   * means no stale check. The same value again writes nothing and leaves no audit row. Low stock is
   * re-evaluated on the row at once.
   */
  setThreshold(branchId: string, productId: string, body: StockLevelUpdate): Promise<StockLevel> {
    // The guard passed the path as sent; an id that is not a UUID names nothing.
    if (!isUuid(branchId) || !isUuid(productId)) {
      throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    }
    return this.runner.run(async (tx) => {
      if (!(await this.reads.branchExists(tx, branchId))) {
        throw new ProblemException(ErrorCode.NOT_FOUND, 404);
      }
      const [row] = await this.ledger.lock(tx, [{ branch_id: branchId, product_id: productId }]);
      if (row === undefined) throw new Error('StockLedger.lock returned no row');
      if (row.product_archived_at !== null) {
        throw new ProblemException(ErrorCode.PRODUCT_ARCHIVED, 422);
      }
      if (body.expected_updated_at !== undefined) {
        const current = row.created ? null : row.updated_at.getTime();
        const expected =
          body.expected_updated_at === null ? null : new Date(body.expected_updated_at).getTime();
        if (expected !== current) throw new ProblemException(ErrorCode.CONFLICT, 409);
      }
      if (row.low_stock_threshold === body.low_stock_threshold) {
        this.audit.skip();
        return this.views.level(tx, branchId, productId);
      }

      const now = this.clock.now();
      await this.ledgerRows.setThreshold(tx, row.id, body.low_stock_threshold, now);
      await this.lowStock.evaluate(
        tx,
        [{ ...row, low_stock_threshold: body.low_stock_threshold, updated_at: now }],
        now,
      );
      await this.audit.emit({
        action: STOCK_THRESHOLD_UPDATE,
        entity_type: 'branch_stock_levels',
        entity_id: row.id,
        before: { low_stock_threshold: row.low_stock_threshold },
        after: { low_stock_threshold: body.low_stock_threshold },
        branch_id: branchId,
      });
      return this.views.level(tx, branchId, productId);
    });
  }

  /** P6.STK.08 — task 5.1. */
  recompute(_body: RecomputeBody, _grants: GrantSet, _actor: Actor): Promise<RecomputeResult> {
    return notBuilt('5.1');
  }
}
