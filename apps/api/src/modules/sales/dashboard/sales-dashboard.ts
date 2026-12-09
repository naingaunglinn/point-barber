import { Injectable } from '@nestjs/common';
import { APPROVAL_TYPE_GATES, DASHBOARD_CARD_GATES } from '@point/shared';

import { type DashboardRegistry, branchesOf } from '../../platform/index.js';
import { DiscountRequestsRepository } from '../repositories/discount-requests.repository.js';

// What `sales` puts on the dashboards (add-dashboards task 5.2 · design D2 · supplier #25): the discount-requests card
// and approval type, and the caller's own pending requests on *My day*. Each count reads `discount_requests` through
// its one repository, inside the dashboard's snapshot, for the sales of the branches in reach.

const DISCOUNT_TAB = { path: '/approvals', query: { tab: 'discount' } } as const;

@Injectable()
export class SalesDashboard {
  constructor(private readonly requests: DiscountRequestsRepository) {}

  register(registry: DashboardRegistry): void {
    registry.registerCard({
      key: 'discount_requests_pending',
      gate: DASHBOARD_CARD_GATES.discount_requests_pending,
      // Every PENDING request at the branches, the caller's own included (reading 11).
      count: (ctx, branchIds) => this.requests.countPending(ctx.tx, { branchIds }),
      link: () => DISCOUNT_TAB,
    });
    registry.registerApproval({
      type: 'discount_requests',
      gate: APPROVAL_TYPE_GATES.discount_requests,
      // The requests the caller may decide: PENDING at a branch of their `discount.approve`, never their own
      // (422 `self_approval` — P4.DRQ.05 · owner C11).
      countDecidable: (ctx) =>
        this.requests.countPending(ctx.tx, {
          branchIds: branchesOf(
            APPROVAL_TYPE_GATES.discount_requests,
            ctx.grants,
            ctx.allBranchIds,
          ),
          exceptUserId: ctx.userId,
        }),
      link: DISCOUNT_TAB,
    });
    registry.registerSection({
      name: 'discounts',
      // The caller's own requests still waiting for an answer (P4.DRQ.03), the twin of `pending.leave_requests`.
      compute: async (ctx) => ({
        pending: {
          discount_requests: await this.requests.countPending(ctx.tx, { requestedBy: ctx.userId }),
        },
      }),
    });
  }
}
