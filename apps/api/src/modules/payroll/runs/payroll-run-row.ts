import { businessDateOf } from '@point/shared';

import type { RunModel, RunTotals } from '../repositories/payroll-runs.repository.js';
import type { PayrollRunRow, RunTotalsRow } from './payroll-run.mappers.js';

// A stored run as the DTO mappers take it: the two `date` columns as Myanmar calendar dates, the snapshot as an
// object (null before the first Calculate).

export function runRowOf(run: RunModel): PayrollRunRow {
  return {
    ...run,
    period_start: businessDateOf(run.period_start),
    period_end: businessDateOf(run.period_end),
    rules_snapshot: run.rules_snapshot as Record<string, unknown> | null,
  };
}

export const totalsRowOf = (totals: RunTotals): RunTotalsRow => totals;

/** The user ids a run DTO names, to read their display names in one query. */
export function userIdsOf(run: RunModel): string[] {
  return [
    run.calculated_by_user_id,
    run.finalized_by_user_id,
    run.published_by_user_id,
    run.paid_by_user_id,
    run.last_reopened_by_user_id,
    run.created_by_user_id,
  ].filter((id): id is string => id !== null);
}
