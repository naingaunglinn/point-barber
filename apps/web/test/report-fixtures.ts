import {
  type Grant,
  type ReportCatalogItem,
  type ReportColumn,
  type ReportResult,
  type ReportTable,
  DiscountRequestStatus,
  EmployeeStatus,
  ScopeType,
  reportCatalogSchema,
  reportResultSchema,
} from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';

import { BRANCH_IDS, SUMMARIES } from './branch-fixtures';
import { meOf } from './pos-fixtures';

// add-reports-sales web part B — the people, the catalogue and the answers of the report screens' tests (spec-fixtures:
// Monday 05/Oct/2026, B3). The catalogue and every answer are parsed by the strict response schemas of
// `packages/shared`, so a test never feeds a screen a shape the API cannot answer.

export const REPORT_CODES = [
  'report_sales.view',
  'report_barber_performance.view',
  'report_payments.view',
  'report_discounts_refunds.view',
  'report_closing_cash.view',
] as const;

const company = (code: string): Grant => ({ code, scope_type: ScopeType.COMPANY, branch_ids: [] });
const at = (code: string, ...branchIds: string[]): Grant => ({
  code,
  scope_type: ScopeType.BRANCHES,
  branch_ids: branchIds,
});

export const REPORT_PEOPLE = {
  /** Ma Hnin — Manager of B3: the five reports at B3. */
  hnin: meOf({
    employee: {
      id: FIXTURE_IDS.employees.E002,
      employee_code: 'E002',
      name_mm: 'မနှင်း',
      name_en: 'Ma Hnin',
      photo_url: null,
      status: EmployeeStatus.ACTIVE,
    },
    grants: REPORT_CODES.map((code) => at(code, BRANCH_IDS.B3)),
    branches_in_scope: [SUMMARIES.B3],
    assigned_branch_ids: [BRANCH_IDS.B3],
  }),
  /** U Kyaw Zin — Admin: the five reports at company scope. */
  kyawZin: meOf({
    employee: {
      id: FIXTURE_IDS.employees.E001,
      employee_code: 'E001',
      name_mm: 'ဦးကျော်ဇင်',
      name_en: 'U Kyaw Zin',
      photo_url: null,
      status: EmployeeStatus.ACTIVE,
    },
    grants: REPORT_CODES.map(company),
    branches_in_scope: [SUMMARIES.B1, SUMMARIES.B2, SUMMARIES.B3],
    assigned_branch_ids: [BRANCH_IDS.B1, BRANCH_IDS.B2, BRANCH_IDS.B3],
  }),
  /** Ko Aung — Barber of B3: no report code. */
  aung: meOf({ grants: [] }),
} as const;

const item = (
  over: Partial<ReportCatalogItem> & Pick<ReportCatalogItem, 'key' | 'number' | 'code'>,
) =>
  ({
    path: `/reports/${over.key.replaceAll('_', '-')}`,
    level: 'branch',
    default_preset: 'today',
    filters: [],
    details: [],
    export_allowed: false,
    ...over,
  }) satisfies ReportCatalogItem;

/** P8.RPT.01 for Ma Hnin: ① – ⑤ (⑥ needs `pnl.view`), in AD-RPT-04 order. */
export function catalogueOf(exportAllowed = false) {
  return reportCatalogSchema.parse({
    items: [
      item({
        key: 'sales',
        number: 1,
        code: 'report_sales.view',
        default_preset: 'this_month',
        filters: ['group_by'],
        details: ['sales'],
        export_allowed: exportAllowed,
      }),
      item({
        key: 'barber_performance',
        number: 2,
        code: 'report_barber_performance.view',
        filters: ['employee_id'],
        details: ['visits'],
        export_allowed: exportAllowed,
      }),
      item({
        key: 'payments',
        number: 3,
        code: 'report_payments.view',
        filters: ['payment_method_id', 'verified', 'collected_by_employee_id'],
        details: ['payments'],
        export_allowed: exportAllowed,
      }),
      item({
        key: 'discounts_refunds',
        number: 4,
        code: 'report_discounts_refunds.view',
        filters: ['discount_code_id', 'employee_id'],
        details: ['refunds', 'requests', 'adjustments'],
        export_allowed: exportAllowed,
      }),
      item({
        key: 'closing_cash',
        number: 5,
        code: 'report_closing_cash.view',
        default_preset: 'this_month',
        details: ['days'],
        export_allowed: exportAllowed,
      }),
    ],
  });
}

const GENERATED_AT = '2026-10-05T18:00:00+06:30';
const cell = (id: string, mm: string, en: string) => ({ id, name_mm: mm, name_en: en });
export const KO_AUNG = cell(FIXTURE_IDS.employees.E004, 'ကိုအောင်', 'Ko Aung');
export const KO_MIN = cell(FIXTURE_IDS.employees.E005, 'ကိုမင်း', 'Ko Min');
export const POINT_3 = cell(BRANCH_IDS.B3, 'ပွိုင့် ၃.၀', 'Point 3.0');

const column = (key: string, type: ReportColumn['type'], report: string) => ({
  key,
  type,
  label_key: `report.${report}.${key}`,
});
const table = (over: Partial<ReportTable> & Pick<ReportTable, 'key' | 'columns' | 'rows'>) =>
  ({
    totals: null,
    next_cursor: null,
    total_rows: over.rows.length,
    ...over,
  }) satisfies ReportTable;

const metric = (
  key: string,
  value: number | null,
  unit: string,
  comparison: object | null = null,
) => ({
  key,
  value,
  unit,
  comparison,
});

/** ② on 05/Oct at B3 (27,000 over 3 visits), with the by-barber breakdown and an optional visits detail. */
export function barberAnswer(
  over: { detail?: ReportTable; compare?: boolean; flags?: ReportResult['flags'] } = {},
): ReportResult {
  const comparison =
    over.compare === true
      ? {
          previous_value: 8_000,
          change_percent: 237.5,
          previous_from: '2026-10-04',
          previous_to: '2026-10-04',
        }
      : null;
  return reportResultSchema.parse({
    report_key: 'barber_performance',
    period: { from: '2026-10-05', to: '2026-10-05' },
    scope: { level: 'branches', branch_ids: [BRANCH_IDS.B3] },
    filters: {},
    summary: [
      metric('service_revenue_amount', 27_000, 'money', comparison),
      metric('service_visits_count', 3, 'count'),
      metric('avg_per_visit_amount', 9_000, 'money'),
      metric('phone_capture_rate_percent', 66.67, 'percent'),
    ],
    breakdowns: [
      table({
        key: 'by_employee',
        columns: [
          column('employee', 'employee', 'barber_performance'),
          column('visits', 'count', 'barber_performance'),
          column('service_revenue', 'money', 'barber_performance'),
        ],
        rows: [
          { employee: KO_AUNG, visits: 2, service_revenue: 24_000 },
          { employee: KO_MIN, visits: 1, service_revenue: 3_000 },
        ],
        totals: { visits: 3, service_revenue: 27_000 },
      }),
    ],
    detail: over.detail ?? null,
    flags: over.flags ?? [],
    notes: [],
    generated_at: GENERATED_AT,
  });
}

/** The `visits` detail of ② — two rows, a next page when `next` is given. */
export function visitsDetail(next: string | null = null): ReportTable {
  return table({
    key: 'visits',
    columns: [
      column('business_date', 'date', 'barber_performance'),
      column('performer', 'employee', 'barber_performance'),
      column('receipt_number', 'string', 'barber_performance'),
      column('service_revenue', 'money', 'barber_performance'),
      column('identified', 'boolean', 'barber_performance'),
    ],
    rows: [
      {
        business_date: '2026-10-05',
        performer: KO_AUNG,
        receipt_number: 'B3-2026-OCT-00003',
        service_revenue: 9_000,
        identified: true,
      },
      {
        business_date: '2026-10-05',
        performer: KO_MIN,
        receipt_number: 'B3-2026-OCT-00004',
        service_revenue: 11_000,
        identified: false,
      },
    ],
    totals: { service_revenue: 20_000 },
    next_cursor: next,
    total_rows: 3,
  });
}

/** ④ on 05/Oct at B3, with an optional detail. */
export function discountsAnswer(detail: ReportTable | null = null): ReportResult {
  return reportResultSchema.parse({
    report_key: 'discounts_refunds',
    period: { from: '2026-10-05', to: '2026-10-05' },
    scope: { level: 'branches', branch_ids: [BRANCH_IDS.B3] },
    filters: {},
    summary: [
      metric('discount_amount', 1_000, 'money'),
      metric('code_uses_count', 1, 'count'),
      metric('requests_count', 1, 'count'),
      metric('approved_count', 0, 'count'),
      metric('rejected_count', 1, 'count'),
      metric('refunds_count', 1, 'count'),
      metric('refunds_amount', 8_000, 'money'),
      metric('overpayment_returns_amount', 0, 'money'),
      metric('adjustments_count', 1, 'count'),
    ],
    breakdowns: [
      table({
        key: 'by_code',
        columns: [
          column('code', 'string', 'discounts_refunds'),
          column('uses', 'count', 'discounts_refunds'),
          column('amount', 'money', 'discounts_refunds'),
          column('branches', 'branch', 'discounts_refunds'),
        ],
        rows: [
          {
            code: {
              id: FIXTURE_IDS.branches.B3,
              code: 'REGULAR10',
              name_mm: 'REGULAR10',
              name_en: null,
            },
            uses: 1,
            amount: 1_000,
            branches: [POINT_3],
          },
        ],
      }),
      table({
        key: 'adjustments_by_type',
        columns: [
          column('type', 'count', 'discounts_refunds'),
          column('adjustments_count', 'count', 'discounts_refunds'),
        ],
        rows: [{ type: 9, adjustments_count: 1 }],
      }),
    ],
    detail,
    flags: [],
    notes: [],
    generated_at: GENERATED_AT,
  });
}

export const requestsDetail = (): ReportTable =>
  table({
    key: 'requests',
    columns: [
      column('requested_at', 'datetime', 'discounts_refunds'),
      column('receipt_or_visit', 'string', 'discounts_refunds'),
      column('requested_by', 'employee', 'discounts_refunds'),
      column('status', 'count', 'discounts_refunds'),
      column('amount', 'money', 'discounts_refunds'),
    ],
    rows: [
      {
        requested_at: '2026-10-05T13:32:00.000+06:30',
        receipt_or_visit: 'B3-2026-OCT-00004',
        requested_by: KO_MIN,
        status: DiscountRequestStatus.REJECTED,
        amount: null,
      },
    ],
  });

export const adjustmentsDetail = (): ReportTable =>
  table({
    key: 'adjustments',
    columns: [
      column('adjusted_at', 'datetime', 'discounts_refunds'),
      column('receipt_number', 'string', 'discounts_refunds'),
      column('type', 'count', 'discounts_refunds'),
      column('reason', 'string', 'discounts_refunds'),
    ],
    rows: [
      {
        adjusted_at: '2026-10-05T17:30:00.000+06:30',
        receipt_number: 'B3-2026-OCT-00002',
        type: 9,
        reason: 'Customer asked for a copy',
      },
    ],
  });
