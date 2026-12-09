import { Injectable } from '@nestjs/common';
import {
  type AttentionItem,
  type DashboardAttention,
  type DashboardAttentionQuery,
  dashboardAttentionSchema,
} from '@point/shared';

import { branchesOf } from './dashboard-gates.js';
import { DashboardRegistry } from './dashboard-registry.js';
import { DashboardRunner } from './dashboard-runner.js';

// GET /v1/dashboard/attention (P8.DSH.02 · AD-DSH-04 · DS5 ★ · DS8 ★ · reading 11): one item per registered card
// whose code the caller holds, counted only in the branches where the caller holds it (narrowed by `branch_id`), the
// count 0 included so the client can tell "nothing pending" from "not allowed". A card with no branch in reach is
// left out. The count is the supplier's own function over every pending or open item, the caller's own included.
@Injectable()
export class AttentionService {
  constructor(
    private readonly registry: DashboardRegistry,
    private readonly runner: DashboardRunner,
  ) {}

  answer(query: DashboardAttentionQuery): Promise<DashboardAttention> {
    return this.runner.run(undefined, async ({ ctx, allBranchIds, generatedAt }) => {
      const items: AttentionItem[] = [];
      for (const entry of this.registry.cards()) {
        const ids = branchesOf(entry.gate, ctx.grants, allBranchIds, query.branch_id);
        if (ids.length === 0) continue;
        const count = await entry.count(ctx, ids);
        const amount = entry.amount === undefined ? undefined : await entry.amount(ctx, ids);
        items.push({
          key: entry.key,
          count,
          ...(amount === undefined ? {} : { amount }),
          link: entry.link(query.branch_id),
        });
      }
      return dashboardAttentionSchema.parse({ items, generated_at: generatedAt });
    });
  }
}
