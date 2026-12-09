import { Injectable } from '@nestjs/common';
import { DASHBOARD_CARD_GATES, plusDays } from '@point/shared';

import type { DashboardRegistry } from '../../platform/index.js';
import { CashOutReads } from '../cash-outs/cash-out-reads.js';
import { DailyClosings } from '../closings/daily-closings.js';

// What `cash-closing` puts on the attention cards (add-dashboards task 5.3 · design D2 · suppliers #43 · #44): the
// must-return cash outs still owed, with their outstanding total as the card's `amount` (reading 10), and the days
// not closed. Each is the supplier's own function for the same branches, so a card and the list it links to agree.

/** The default range of `GET /v1/daily-closings` (P7.CLS.01): today and the 13 days before. */
const CLOSING_DAYS = 14;

@Injectable()
export class CashClosingDashboard {
  constructor(
    private readonly outs: CashOutReads,
    private readonly closings: DailyClosings,
  ) {}

  register(registry: DashboardRegistry): void {
    registry.registerCard({
      key: 'must_return_outstanding',
      gate: DASHBOARD_CARD_GATES.must_return_outstanding,
      count: async (ctx, branchIds) => (await this.owed(ctx.tx, branchIds)).count,
      amount: async (ctx, branchIds) => (await this.owed(ctx.tx, branchIds)).outstanding_amount,
      link: (branch) => ({
        path: '/finance/to-be-returned',
        query: branch === undefined ? {} : { branch },
      }),
    });
    registry.registerCard({
      key: 'days_not_closed',
      gate: DASHBOARD_CARD_GATES.days_not_closed,
      // Branch-days with money movement and no CLOSED closing, over the list's default 14 days.
      count: async (ctx, branchIds) =>
        (
          await this.closings.openDays(
            ctx.tx,
            branchIds,
            plusDays(ctx.today, 1 - CLOSING_DAYS),
            ctx.today,
          )
        ).length,
      link: (branch) => ({
        path: '/closing',
        query: { needs_closing: true, status: 1, ...(branch === undefined ? {} : { branch }) },
      }),
    });
  }

  private async owed(
    db: Parameters<CashOutReads['toBeReturned']>[0],
    branchIds: readonly string[],
  ) {
    const { totals } = await this.outs.toBeReturned(db, { branch_id: [...branchIds] });
    return totals;
  }
}
