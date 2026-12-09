import { Injectable } from '@nestjs/common';
import {
  APPROVAL_TYPE_GATES,
  DASHBOARD_CARD_GATES,
  StockCountStatus,
  StockState,
  StockTransferStatus,
} from '@point/shared';

import { CurrentCompany } from '../../people/index.js';
import { type DashboardContext, type DashboardRegistry, branchesOf } from '../../platform/index.js';
import { PurchasesRepository } from '../repositories/purchases.repository.js';
import { StockCountsRepository } from '../repositories/stock-counts.repository.js';
import { StockLevelReadsRepository } from '../repositories/stock-level-reads.repository.js';
import { TransfersRepository } from '../repositories/transfers.repository.js';

// What `inventory` puts on the dashboards (add-dashboards tasks 2.4 · 2.5 · 5.5 · design D2 · suppliers #56 · #58 · #59 · #60):
// the low-stock and negative-stock cards (the products of P6.STK.01 in that state, P6-RULE-04), the counts in progress
// (P6.CNT.01 `status=1`) and the transfers in transit (P6.TRF.01, SENT, either side). Each count is the total the
// supplier's own list gives for the same branches, so a card and the list it links to agree.

const STOCK_LEVELS = '/stock/levels';
const COUNTS = '/stock/counts';
const TRANSFERS = '/stock/transfers';
const PURCHASES_TAB = { path: '/approvals', query: { tab: 'purchases' } } as const;

@Injectable()
export class InventoryDashboard {
  constructor(
    private readonly company: CurrentCompany,
    private readonly levels: StockLevelReadsRepository,
    private readonly counts: StockCountsRepository,
    private readonly transfers: TransfersRepository,
    private readonly purchases: PurchasesRepository,
  ) {}

  register(registry: DashboardRegistry): void {
    registry.registerCard({
      key: 'low_stock',
      gate: DASHBOARD_CARD_GATES.low_stock,
      count: (ctx, branchIds) => this.levelsIn(ctx, branchIds, StockState.LOW),
      link: (branch) => ({
        path: STOCK_LEVELS,
        query: { state: 'low', ...(branch === undefined ? {} : { branch }) },
      }),
    });
    registry.registerCard({
      key: 'negative_stock',
      gate: DASHBOARD_CARD_GATES.negative_stock,
      count: (ctx, branchIds) => this.levelsIn(ctx, branchIds, StockState.NEGATIVE),
      link: (branch) => ({
        path: STOCK_LEVELS,
        query: { state: 'negative', ...(branch === undefined ? {} : { branch }) },
      }),
    });
    registry.registerCard({
      key: 'stock_counts_in_progress',
      gate: DASHBOARD_CARD_GATES.stock_counts_in_progress,
      count: (ctx, branchIds) =>
        this.counts.total(ctx.tx, {
          scope: branchIds,
          statuses: [StockCountStatus.IN_PROGRESS],
          take: 1,
        }),
      link: (branch) => ({
        path: COUNTS,
        query: {
          status: StockCountStatus.IN_PROGRESS,
          ...(branch === undefined ? {} : { branch }),
        },
      }),
    });
    registry.registerCard({
      key: 'transfers_in_transit',
      gate: DASHBOARD_CARD_GATES.transfers_in_transit,
      count: async (ctx, branchIds) =>
        (
          await this.transfers.page(ctx.tx, {
            scope: branchIds,
            statuses: [StockTransferStatus.SENT],
            direction: 'any',
            limit: 1,
          })
        ).total,
      link: (branch) => ({
        path: TRANSFERS,
        query: { flag: 'in_transit', ...(branch === undefined ? {} : { branch }) },
      }),
    });
    // The purchases waiting to post (task 5.5 · #58 P6.PUR.07): DRAFTs whose "send to admin" request stands.
    registry.registerCard({
      key: 'purchases_to_post',
      gate: DASHBOARD_CARD_GATES.purchases_to_post,
      count: (ctx, branchIds) => this.purchases.countPostRequested(ctx.tx, branchIds, false),
      link: () => PURCHASES_TAB,
    });
    registry.registerApproval({
      type: 'purchase_posts',
      gate: APPROVAL_TYPE_GATES.purchase_posts,
      // Posting needs `purchase.post` at every line's branch, and a poster may post a purchase of their own.
      countDecidable: (ctx) =>
        this.purchases.countPostRequested(
          ctx.tx,
          branchesOf(APPROVAL_TYPE_GATES.purchase_posts, ctx.grants, ctx.allBranchIds),
          true,
        ),
      link: PURCHASES_TAB,
    });
  }

  private async levelsIn(
    ctx: DashboardContext,
    branchIds: readonly string[],
    state: StockState,
  ): Promise<number> {
    const { total } = await this.levels.page(ctx.tx, {
      companyId: await this.company.id(),
      branchIds,
      states: [state],
      includeZero: true,
      sort: 'name',
      take: 1,
    });
    return total;
  }
}
