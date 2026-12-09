import { Injectable } from '@nestjs/common';
import { type ApprovalCounts, approvalCountsSchema } from '@point/shared';

import { holdsGate } from './dashboard-gates.js';
import { DashboardRegistry } from './dashboard-registry.js';
import { DashboardRunner } from './dashboard-runner.js';

// GET /v1/approvals/counts (P8.DSH.04 · AD-NTF-04 · AD-NTF-05 · owner C11 · DS9 ★): one item per registered approval
// type whose code the caller holds, each the number of PENDING items the caller may decide by the supplier's own rule
// — never the caller's own — and `total` = the sum, which the nav badge reads. Unlike the cards, this is "mine to
// decide" (reading 11), so each supplier builds `countDecidable` on its own decide rule.
@Injectable()
export class ApprovalCountsService {
  constructor(
    private readonly registry: DashboardRegistry,
    private readonly runner: DashboardRunner,
  ) {}

  answer(): Promise<ApprovalCounts> {
    return this.runner.run(undefined, async ({ ctx }) => {
      const items = [];
      let total = 0;
      for (const entry of this.registry.approvals()) {
        if (!holdsGate(entry.gate, ctx.grants)) continue;
        const count = await entry.countDecidable(ctx);
        total += count;
        items.push({ type: entry.type, count, link: entry.link });
      }
      return approvalCountsSchema.parse({ total, items });
    });
  }
}
