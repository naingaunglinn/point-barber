import { type ReactNode } from 'react';

import { type ReportKey, STATUS_BY_TABLE } from '@point/shared';
import type { FlagChipProps } from '@point/ui';

// The per-report part of a report screen (add-reports-sales design D14 · AD-RPT-04 rows 2 and 4): what the API's own
// metadata does not give — the filters and where their choices come from, the sort key behind each sortable
// column of a detail table (design D6), and the few columns that carry a code (a status, a type) instead of text.
// Everything else — the cards, the columns, the totals — is drawn from the answer's `summary`, `breakdowns` and
// `detail`. A report whose screen is not built yet has no entry here, so the catalogue page and the menu leave it out.

/** Where the choices of a filter come from. */
export type FilterSource = 'employees' | 'discount_codes';

export interface FilterDef {
  /** The query parameter (and the catalogue's `filters` entry). */
  readonly param: string;
  readonly source: FilterSource;
}

/** What a code column needs to say its value in words. */
export interface CellContext {
  readonly status: (table: 'discount_requests', code: number) => string;
  readonly adjustmentType: (code: number) => string;
}

export type CellFormatter = (value: unknown, ctx: CellContext) => ReactNode;

export interface ReportConfig {
  readonly key: ReportKey;
  /** ① – ④ take `compare` (P8-RULE-14); the catalogue does not say so. */
  readonly compare: boolean;
  readonly filters: readonly FilterDef[];
  /** detail → column key → the API sort field (`-key` descending first). */
  readonly detailSorts: Readonly<Record<string, Readonly<Record<string, string>>>>;
  /** `<table>.<column>` → how its value is written. */
  readonly cells: Readonly<Record<string, CellFormatter>>;
}

const asNumber = (value: unknown): number | null => (typeof value === 'number' ? value : null);

/** The `status` of a discount request, by its label in `status.discount_requests`. */
const requestStatus: CellFormatter = (value, ctx) => {
  const code = asNumber(value);
  return code === null ? null : ctx.status('discount_requests', code);
};

const adjustmentType: CellFormatter = (value, ctx) => {
  const code = asNumber(value);
  return code === null ? null : ctx.adjustmentType(code);
};

/** The label name of a status code: `status.<table>.<NAME>`. */
export function statusName(table: 'discount_requests', code: number): string | undefined {
  return Object.entries(STATUS_BY_TABLE[table]).find(([, value]) => value === code)?.[0];
}

/**
 * The flag codes a report answer may carry and the chip that writes each (`status.flag.*`, AD-RPT-03). A code with no
 * entry is not shown — a flag whose label needs a name (`proxy_recorded`) comes with the screen that has the text.
 */
export const REPORT_FLAG_CHIPS: Readonly<Record<string, FlagChipProps['flag']>> = {
  late_entry: 'late_entry',
  price_overridden: 'price_changed',
  difference_sales: 'difference_sale',
};

export const REPORT_CONFIGS: Readonly<Partial<Record<ReportKey, ReportConfig>>> = {
  barber_performance: {
    key: 'barber_performance',
    compare: true,
    filters: [{ param: 'employee_id', source: 'employees' }],
    detailSorts: {
      visits: { business_date: 'finished_at', service_revenue: 'service_revenue' },
    },
    cells: {},
  },
  discounts_refunds: {
    key: 'discounts_refunds',
    compare: true,
    filters: [
      { param: 'discount_code_id', source: 'discount_codes' },
      { param: 'employee_id', source: 'employees' },
    ],
    detailSorts: {
      refunds: { refunded_at: 'refunded_at', amount: 'amount' },
      requests: { requested_at: 'requested_at' },
      adjustments: { adjusted_at: 'adjusted_at' },
    },
    cells: {
      'requests.status': requestStatus,
      'adjustments.type': adjustmentType,
      'adjustments_by_type.type': adjustmentType,
    },
  },
};

/** The reports whose screens exist, in AD-RPT-04 order. */
export const CONFIGURED_KEYS = Object.keys(REPORT_CONFIGS);
