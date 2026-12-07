import type {
  BusinessDate,
  Metric,
  ReportCommonQuery,
  ReportKey,
  ReportPeriod,
  ReportTable,
} from '@point/shared';
import type { z } from 'zod';

import type { Tx } from '../../../common/database/transaction-runner.js';
import type { SettingsReader } from '../settings/settings-reader.js';

// What a report module hands to the shell (add-reports-sales design D1): a definition is registered at module
// start by the module that owns the data — `platform` imports no business module. The shell resolves the
// period and the scope, opens one read-only snapshot and calls `run` (and, with `compare`, `summary` for the
// previous period) inside it.

/** The branches a report reads (`ReportResult.scope`): the caller's grant of the report code, or the asked ones. */
export interface ReportScopeValue {
  readonly level: 'company' | 'branches';
  readonly branch_ids: readonly string[];
}

/** What a report's statements run with, inside the one snapshot. */
export interface ReportContext<Q> {
  readonly db: Tx;
  readonly query: Q;
  readonly period: ReportPeriod;
  /** The months of a monthly report (⑥), `YYYY-MM`; empty otherwise. */
  readonly months: readonly string[];
  readonly scope: ReportScopeValue;
  readonly today: BusinessDate;
}

export interface ReportFlag {
  readonly code: string;
  readonly count: number;
  readonly amount?: number | null;
}

export interface ReportNote {
  readonly code: string;
  readonly params?: Readonly<Record<string, unknown>>;
}

/** What `run` answers; the shell adds `report_key`, `period`, `scope`, `filters` and `generated_at`. */
export interface ReportBody {
  readonly summary: readonly Metric[];
  readonly breakdowns: readonly ReportTable[];
  readonly detail: ReportTable | null;
  readonly flags: readonly ReportFlag[];
  readonly notes: readonly ReportNote[];
}

export interface ReportDefinition<Q extends ReportCommonQuery> {
  readonly key: ReportKey;
  readonly number: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;
  /** The view code: `report_sales.view` … `pnl.view` (⑥) … `report_stock.view` (⑩). */
  readonly code: string;
  /** `private` (⑦): company scope only — a branch-scope grant reaches nothing (P5-RULE-01 · PrivateScope). */
  readonly level: 'branch' | 'mixed' | 'private';
  /** ⑥ ⑦ ⑧: the range snaps to whole months. */
  readonly monthly: boolean;
  /** What a request without dates opens on: This month (the default, ① – ⑦) or Today (⑧ ⑨ ⑩ — AD-RPT-02). */
  readonly defaultPreset?: 'today' | 'this_month';
  /**
   * ⑨ only: how many days after today `to` may reach — `booking.advance_window_days`, read once per request
   * after the scope is resolved (add-reports-operations D2). Absent = 0: `to ≤ today`.
   */
  readonly futureDays?: (settings: SettingsReader) => Promise<number>;
  /** ① – ④ take `compare` (reading 1). */
  readonly compare: boolean;
  /** The filter parameters the catalogue lists. */
  readonly filters: readonly string[];
  /** The `detail` options the catalogue lists. */
  readonly details: readonly string[];
  /** The detail table a request without `detail` gets (⑤ `days`); null = none. */
  readonly defaultDetail: string | null;
  readonly querySchema: z.ZodType<Q>;
  run(ctx: ReportContext<Q>): Promise<ReportBody>;
  /** The summary alone — what `compare` runs for the previous period, and what #65's tiles call. */
  summary(ctx: ReportContext<Q>): Promise<readonly Metric[]>;
}

/** A definition after its query is parsed: the shell needs no knowledge of `Q`. */
export interface PreparedReport {
  readonly query: ReportCommonQuery;
  /** The report's own filters as the request gave them, echoed as `ReportResult.filters`. */
  readonly filters: Readonly<Record<string, unknown>>;
  readonly detail: string | null;
  run(ctx: ReportContext<ReportCommonQuery>): Promise<ReportBody>;
  summary(ctx: ReportContext<ReportCommonQuery>): Promise<readonly Metric[]>;
}

/** The part of a registered definition the catalogue and the shell read. */
export type ReportMeta = Pick<
  ReportDefinition<ReportCommonQuery>,
  | 'key'
  | 'number'
  | 'code'
  | 'level'
  | 'monthly'
  | 'compare'
  | 'filters'
  | 'details'
  | 'defaultDetail'
  | 'futureDays'
> & { readonly defaultPreset: 'today' | 'this_month' };

export interface RegisteredReport {
  readonly meta: ReportMeta;
  /** Parses the raw query by the definition's schema; a bad member answers 400 `validation`. */
  prepare(raw: unknown): PreparedReport;
}
