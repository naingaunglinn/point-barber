import { Injectable } from '@nestjs/common';
import {
  type Metric,
  REPORT_STATEMENT_TIMEOUT_MS,
  type ReportKey,
  type ReportPeriod,
  type ReportResult,
  toMmtIso,
} from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import { TransactionRunner } from '../../../common/database/transaction-runner.js';
import { Comparison } from './comparison.js';
import type { PreparedReport, ReportScopeValue } from './report-definition.js';

export interface RunInput {
  readonly key: ReportKey;
  readonly prepared: PreparedReport;
  readonly period: ReportPeriod;
  readonly months: readonly string[];
  readonly scope: ReportScopeValue;
  readonly today: string;
  /** `compare=true` on a report that takes it. */
  readonly compare: boolean;
  /** Overrides the 15 s `statement_timeout` — the forced-timeout test only. */
  readonly timeoutMs?: number;
}

// ReportRunner.run (add-reports-sales task 1.6 · design D3 · ADR-015 decision 1 · API-IDEM-06): the summary, the
// breakdowns and the detail page of one report — and, with `compare`, the previous period's summary — run in ONE
// REPEATABLE READ READ ONLY snapshot with statement_timeout 15,000 ms. Nothing is cached or written; no audit row.
@Injectable()
export class ReportRunner {
  constructor(
    private readonly transactions: TransactionRunner,
    private readonly clock: Clock,
  ) {}

  async run(input: RunInput): Promise<ReportResult> {
    const { prepared, period, months, scope, today } = input;
    const body = await this.transactions.snapshot(
      async (db) => {
        const ctx = { db, query: prepared.query, period, months, scope, today };
        const current = await prepared.run(ctx);
        if (!input.compare) return current;
        const previousPeriod = Comparison.previousPeriod(period);
        const previous = await prepared.summary({ ...ctx, period: previousPeriod });
        const before = new Map<string, Metric>(previous.map((metric) => [metric.key, metric]));
        const range = {
          from: previousPeriod.from,
          to: previousPeriod.to,
        };
        return {
          ...current,
          summary: current.summary.map((metric) =>
            Comparison.metric(metric, before.get(metric.key), range),
          ),
        };
      },
      { timeoutMs: input.timeoutMs ?? REPORT_STATEMENT_TIMEOUT_MS },
    );
    return {
      report_key: input.key,
      period,
      scope: { level: scope.level, branch_ids: [...scope.branch_ids] },
      filters: { ...prepared.filters },
      summary: [...body.summary],
      breakdowns: [...body.breakdowns],
      detail: body.detail,
      flags: body.flags.map((flag) => ({ ...flag })),
      notes: body.notes.map((note) => ({ ...note })),
      generated_at: toMmtIso(this.clock.now()),
    };
  }
}
