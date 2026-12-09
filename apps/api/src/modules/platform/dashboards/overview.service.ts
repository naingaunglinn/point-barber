import { Injectable } from '@nestjs/common';
import {
  type DashboardOverview,
  type DashboardOverviewQuery,
  type DashboardTile,
  dashboardOverviewSchema,
} from '@point/shared';

import { ComparisonPeriods } from './comparison-periods.js';
import { branchesOf } from './dashboard-gates.js';
import {
  type DashboardRange,
  DashboardRegistry,
  type DashboardTileEntry,
} from './dashboard-registry.js';
import { DashboardRunner } from './dashboard-runner.js';

// GET /v1/dashboard/overview (P8.DSH.01 · add-dashboards design D1 · D3 · D4): the registered tiles the caller's codes
// reach, each computed by the report function behind its code for the tile's period (reading 2), with the comparison
// of D4. A tile with no branch in reach, or fewer than its `minBranches`, is left out — no error (reading 1).
@Injectable()
export class OverviewService {
  constructor(
    private readonly registry: DashboardRegistry,
    private readonly runner: DashboardRunner,
  ) {}

  answer(query: DashboardOverviewQuery): Promise<DashboardOverview> {
    return this.runner.run(query.date, async ({ ctx, allBranchIds, generatedAt }) => {
      const tiles: DashboardTile[] = [];
      const covered = new Set<string>();
      for (const entry of this.registry.tiles()) {
        const ids = branchesOf(entry.gate, ctx.grants, allBranchIds, query.branch_id);
        if (ids.length < (entry.minBranches ?? 1)) continue;
        const periods = this.periods(entry, ctx.date);
        const value = await entry.compute(ctx, ids, periods.current);
        const comparison = await this.compare(entry, periods.previous, value, async (range) =>
          entry.compute(ctx, ids, range),
        );
        tiles.push({
          key: entry.key,
          report_key: entry.report_key,
          value,
          unit: entry.unit,
          comparison,
          as_of: generatedAt,
          link: {
            report_key: entry.report_key,
            query: {
              ...(entry.period === 'now' ? {} : periods.current),
              ...(query.branch_id === undefined ? {} : { branch_id: [query.branch_id] }),
            },
          },
        });
        for (const id of ids) covered.add(id);
      }
      return dashboardOverviewSchema.parse({
        scope: {
          branch_id: query.branch_id ?? null,
          branch_ids: allBranchIds.filter((id) => covered.has(id)),
        },
        date: ctx.date,
        tiles,
        generated_at: generatedAt,
      });
    });
  }

  private periods(
    entry: DashboardTileEntry,
    date: string,
  ): { current: DashboardRange; previous: DashboardRange | null } {
    if (entry.period === 'now') return { current: { from: date, to: date }, previous: null };
    const compared =
      entry.period === 'today' ? ComparisonPeriods.today(date) : ComparisonPeriods.month(date);
    return { current: compared.current, previous: compared.previous };
  }

  private async compare(
    entry: DashboardTileEntry,
    previous: DashboardRange | null,
    value: unknown,
    again: (range: DashboardRange) => Promise<unknown>,
  ): Promise<DashboardTile['comparison']> {
    if (!entry.compare || previous === null) return null;
    const before = await again(previous);
    const current = typeof value === 'number' ? value : null;
    const last = typeof before === 'number' ? before : null;
    return {
      previous_value: last,
      change_percent: ComparisonPeriods.changePercent(current, last),
      previous_from: previous.from,
      previous_to: previous.to,
    };
  }
}
