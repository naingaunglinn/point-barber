import {
  type Grant,
  type ReportCatalogItem,
  type ReportColumn,
  type ReportResult,
  type ReportTable,
  AttendanceExceptionStatus,
  BookingStatus,
  DiscountRequestStatus,
  EmployeeStatus,
  PayrollRunStatus,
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
  'report_attendance_leave.view',
  'report_bookings_customers.view',
  'report_stock.view',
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
    // ⑦ is private: only a company-scope holder has it (U Kyaw Zin; Ma Hnin does not).
    grants: [...REPORT_CODES, 'report_commission_payroll.view'].map(company),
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

/**
 * P8.RPT.01 for Ma Hnin: ① – ⑤ and ⑧ – ⑩ (⑥ needs `pnl.view`, ⑦ a company-scope grant), in AD-RPT-04 order; with `admin`
 * U Kyaw Zin's list, which adds ⑦.
 */
export function catalogueOf(exportAllowed = false, admin = false) {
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
      ...(admin
        ? [
            item({
              key: 'commission_payroll',
              number: 7,
              code: 'report_commission_payroll.view',
              level: 'private',
              default_preset: 'this_month',
              filters: ['employee_id'],
              details: ['by_employee_month', 'receivables'],
              export_allowed: exportAllowed,
            }),
          ]
        : []),
      item({
        key: 'attendance_leave',
        number: 8,
        code: 'report_attendance_leave.view',
        filters: ['employee_id'],
        details: ['exceptions'],
        export_allowed: exportAllowed,
      }),
      item({
        key: 'bookings_customers',
        number: 9,
        code: 'report_bookings_customers.view',
        filters: ['channel', 'booked_employee_id', 'location_type'],
        details: ['bookings'],
        export_allowed: exportAllowed,
      }),
      item({
        key: 'stock',
        number: 10,
        code: 'report_stock.view',
        filters: ['product_id', 'category_id', 'movement_type'],
        details: ['movements'],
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

const POMADE = cell('0199a3f2-0000-7000-8012-000000000001', 'ပိုမိတ်', 'Pomade');
const HAIR_COLOUR = cell(
  '0199a3f2-0000-7000-8012-000000000002',
  'ဆံပင်ဆိုး အမည်း',
  'Hair colour black',
);
const SHAMPOO = cell('0199a3f2-0000-7000-8012-000000000003', 'ရှမ်ပူ', 'Shampoo');
const POINT_1 = cell(BRANCH_IDS.B1, 'ပွိုင့် ၁.၀', 'Point 1.0');

/** ⑨ on 05/Oct at B3: BK1 – BK5 (5 bookings, online 2, staff 3, 2 cancelled), with an optional bookings detail. */
export function bookingsAnswer(
  over: { detail?: ReportTable; compare?: boolean } = {},
): ReportResult {
  const comparison =
    over.compare === true
      ? {
          previous_value: 1,
          change_percent: 400,
          previous_from: '2026-10-04',
          previous_to: '2026-10-04',
        }
      : null;
  return reportResultSchema.parse({
    report_key: 'bookings_customers',
    period: { from: '2026-10-05', to: '2026-10-05' },
    scope: { level: 'branches', branch_ids: [BRANCH_IDS.B3] },
    filters: {},
    summary: [
      metric('bookings_count', 5, 'count', comparison),
      metric('online_count', 2, 'count'),
      metric('staff_count', 3, 'count'),
      metric('online_share_percent', 40, 'percent'),
      metric('completed_count', 2, 'count'),
      metric('cancelled_count', 2, 'count'),
      metric('cancelled_by_customer_count', 1, 'count'),
      metric('cancelled_by_staff_count', 0, 'count'),
      metric('cancelled_by_system_count', 1, 'count'),
      metric('no_show_count', 1, 'count'),
      metric('reschedule_count', 1, 'count'),
    ],
    breakdowns: [
      table({
        key: 'by_barber',
        columns: [
          column('employee', 'employee', 'bookings_customers'),
          column('bookings_count', 'count', 'bookings_customers'),
          column('completed_count', 'count', 'bookings_customers'),
          column('cancelled_count', 'count', 'bookings_customers'),
          column('no_show_count', 'count', 'bookings_customers'),
        ],
        rows: [
          {
            employee: KO_AUNG,
            bookings_count: 3,
            completed_count: 2,
            cancelled_count: 0,
            no_show_count: 0,
          },
          {
            employee: KO_MIN,
            bookings_count: 2,
            completed_count: 0,
            cancelled_count: 2,
            no_show_count: 1,
          },
        ],
      }),
      table({
        key: 'cancellations_by_reason',
        columns: [
          column('reason', 'string', 'bookings_customers'),
          column('actor', 'count', 'bookings_customers'),
          column('count', 'count', 'bookings_customers'),
        ],
        rows: [
          {
            reason: cell(
              '0199a3f2-0000-7000-8013-000000000001',
              'Customer ပြောင်းချင်',
              'Customer wants to change',
            ),
            actor: 1,
            count: 1,
          },
          {
            reason: cell(
              '0199a3f2-0000-7000-8013-000000000003',
              'Customer မလာ',
              'Customer no-show',
            ),
            actor: 3,
            count: 1,
          },
        ],
      }),
    ],
    detail: over.detail ?? null,
    flags: [],
    notes: [],
    generated_at: GENERATED_AT,
  });
}

/** The `bookings` detail of ⑨: BK5 (booked, at home, moved once) and BK4 (cancelled by the timer). */
export function bookingsDetail(): ReportTable {
  return table({
    key: 'bookings',
    columns: [
      column('business_date', 'date', 'bookings_customers'),
      column('starts_at', 'datetime', 'bookings_customers'),
      column('booked_employee', 'employee', 'bookings_customers'),
      column('channel', 'count', 'bookings_customers'),
      column('location_type', 'count', 'bookings_customers'),
      column('status', 'count', 'bookings_customers'),
      column('total', 'money', 'bookings_customers'),
      column('cancel_reason', 'string', 'bookings_customers'),
      column('cancelled_by_actor', 'count', 'bookings_customers'),
      column('reschedules', 'count', 'bookings_customers'),
    ],
    rows: [
      {
        business_date: '2026-10-05',
        starts_at: '2026-10-05T17:30:00.000+06:30',
        booked_employee: KO_AUNG,
        channel: 2,
        location_type: 2,
        status: BookingStatus.BOOKED,
        total: 10_000,
        cancel_reason: null,
        cancelled_by_actor: null,
        reschedules: 1,
      },
      {
        business_date: '2026-10-05',
        starts_at: '2026-10-05T16:00:00.000+06:30',
        booked_employee: KO_MIN,
        channel: 2,
        location_type: 1,
        status: BookingStatus.CANCELLED,
        total: 0,
        cancel_reason: cell(
          '0199a3f2-0000-7000-8013-000000000003',
          'Customer မလာ',
          'Customer no-show',
        ),
        cancelled_by_actor: 3,
        reschedules: 0,
      },
    ],
    totals: { total: 10_000 },
  });
}

/** ⑩ for B3 now (levels, transfers) with an optional movements detail. */
export function stockAnswer(over: { detail?: ReportTable } = {}): ReportResult {
  return reportResultSchema.parse({
    report_key: 'stock',
    period: { from: '2026-10-05', to: '2026-10-05' },
    scope: { level: 'branches', branch_ids: [BRANCH_IDS.B3] },
    filters: {},
    summary: [
      metric('low_stock_count', 2, 'count'),
      metric('negative_count', 0, 'count'),
      metric('in_transit_quantity', 2, 'quantity'),
      metric('purchases_amount', 0, 'money'),
      metric('usage_quantity', 3, 'quantity'),
      metric('writeoff_quantity', 2, 'quantity'),
      metric('count_difference_quantity', -1, 'quantity'),
    ],
    breakdowns: [
      table({
        key: 'levels',
        columns: [
          column('branch', 'branch', 'stock'),
          column('product', 'string', 'stock'),
          column('quantity', 'quantity', 'stock'),
          column('threshold', 'quantity', 'stock'),
          column('state', 'string', 'stock'),
        ],
        rows: [
          { branch: POINT_3, product: POMADE, quantity: 12, threshold: 5, state: 'ok' },
          { branch: POINT_3, product: HAIR_COLOUR, quantity: 2, threshold: 3, state: 'low' },
          { branch: POINT_3, product: SHAMPOO, quantity: 0, threshold: 2, state: 'low' },
          { branch: POINT_1, product: POMADE, quantity: -1, threshold: 5, state: 'negative' },
        ],
      }),
      table({
        key: 'movements_by_type',
        columns: [
          column('movement_type', 'count', 'stock'),
          column('quantity', 'quantity', 'stock'),
          column('movements_count', 'count', 'stock'),
        ],
        rows: [{ movement_type: 6, quantity: -3, movements_count: 3 }],
      }),
      table({
        key: 'transfers',
        columns: [
          column('from', 'branch', 'stock'),
          column('to', 'branch', 'stock'),
          column('product', 'string', 'stock'),
          column('sent_quantity', 'quantity', 'stock'),
          column('short_quantity', 'quantity', 'stock'),
          column('over_quantity', 'quantity', 'stock'),
          column('in_transit', 'boolean', 'stock'),
        ],
        rows: [
          {
            from: POINT_3,
            to: POINT_1,
            product: SHAMPOO,
            sent_quantity: 2,
            short_quantity: null,
            over_quantity: null,
            in_transit: true,
          },
          {
            from: POINT_1,
            to: POINT_3,
            product: POMADE,
            sent_quantity: 4,
            short_quantity: 1,
            over_quantity: 0,
            in_transit: false,
          },
        ],
      }),
    ],
    detail: over.detail ?? null,
    flags: [],
    notes: [],
    generated_at: GENERATED_AT,
  });
}

/** The `movements` detail of ⑩. */
export function movementsDetail(): ReportTable {
  return table({
    key: 'movements',
    columns: [
      column('occurred_at', 'datetime', 'stock'),
      column('product', 'string', 'stock'),
      column('movement_type', 'count', 'stock'),
      column('quantity', 'quantity', 'stock'),
      column('reference', 'string', 'stock'),
    ],
    rows: [
      {
        occurred_at: '2026-10-05T17:00:00.000+06:30',
        product: SHAMPOO,
        movement_type: 2,
        quantity: -2,
        reference: null,
      },
      {
        occurred_at: '2026-10-05T15:00:00.000+06:30',
        product: SHAMPOO,
        movement_type: 6,
        quantity: -1,
        reference: null,
      },
    ],
    total_rows: 10,
  });
}

/** ③ on 05/Oct at B3: 47,000 collected (cash 26,000, KBZPay 21,000), 15,000 checked and 6,000 not, with an optional detail. */
export function paymentsAnswer(
  over: { detail?: ReportTable; compare?: boolean } = {},
): ReportResult {
  const comparison =
    over.compare === true
      ? {
          previous_value: 8_000,
          change_percent: 487.5,
          previous_from: '2026-10-04',
          previous_to: '2026-10-04',
        }
      : null;
  return reportResultSchema.parse({
    report_key: 'payments',
    period: { from: '2026-10-05', to: '2026-10-05' },
    scope: { level: 'branches', branch_ids: [BRANCH_IDS.B3] },
    filters: {},
    summary: [
      metric('collected_amount', 47_000, 'money', comparison),
      metric('cash_amount', 26_000, 'money'),
      metric('noncash_amount', 21_000, 'money'),
      metric('verified_amount', 15_000, 'money'),
      metric('verified_count', 1, 'count'),
      metric('unverified_amount', 6_000, 'money'),
      metric('unverified_count', 1, 'count'),
      metric('verified_after_close_count', 0, 'count'),
      metric('overpayment_returns_amount', 0, 'money'),
      metric('collected_by_other_count', 1, 'count'),
    ],
    breakdowns: [
      table({
        key: 'by_method',
        columns: [
          column('method', 'string', 'payments'),
          column('payments_count', 'count', 'payments'),
          column('amount', 'money', 'payments'),
        ],
        rows: [
          {
            method: cell('0199a3f2-0000-7000-8009-0000000000c1', 'ငွေသား', 'Cash'),
            payments_count: 3,
            amount: 26_000,
          },
          {
            method: cell('0199a3f2-0000-7000-8009-0000000000c2', 'KBZPay', 'KBZPay'),
            payments_count: 2,
            amount: 21_000,
          },
        ],
        totals: { amount: 47_000 },
      }),
      table({
        key: 'by_collector',
        columns: [
          column('collector', 'employee', 'payments'),
          column('payments_count', 'count', 'payments'),
          column('amount', 'money', 'payments'),
        ],
        rows: [
          { collector: KO_MIN, payments_count: 2, amount: 20_000 },
          { collector: KO_AUNG, payments_count: 1, amount: 15_000 },
        ],
      }),
    ],
    detail: over.detail ?? null,
    flags: [],
    notes: [],
    generated_at: GENERATED_AT,
  });
}

/** The `payments` detail of ③: S2's KBZPay (checked) and S3's KBZPay (checked after the close). */
export function paymentsDetail(): ReportTable {
  return table({
    key: 'payments',
    columns: [
      column('receipt_number', 'string', 'payments'),
      column('received_at', 'datetime', 'payments'),
      column('effective_method', 'string', 'payments'),
      column('amount', 'money', 'payments'),
      column('reference', 'string', 'payments'),
      column('verified_by', 'employee', 'payments'),
      column('after_close', 'boolean', 'payments'),
    ],
    rows: [
      {
        receipt_number: 'B3-2026-OCT-00004',
        received_at: '2026-10-05T13:30:00.000+06:30',
        effective_method: cell('0199a3f2-0000-7000-8009-0000000000c2', 'KBZPay', 'KBZPay'),
        amount: 6_000,
        reference: 'KBZ0001234568',
        verified_by: null,
        after_close: false,
      },
      {
        receipt_number: 'B3-2026-OCT-00002',
        received_at: '2026-10-05T10:42:00.000+06:30',
        effective_method: cell('0199a3f2-0000-7000-8009-0000000000c2', 'KBZPay', 'KBZPay'),
        amount: 15_000,
        reference: 'KBZ0001234567',
        verified_by: KO_MIN,
        after_close: true,
      },
    ],
    totals: { amount: 21_000 },
  });
}

const PERIOD_OCT = { from: '2026-10-01', to: '2026-10-31' };

/** ⑧ for B3 in October to date: Ko Min and Ko Aung's month rows, leave by type, with an optional exceptions detail. */
export function attendanceAnswer(over: { detail?: ReportTable } = {}): ReportResult {
  return reportResultSchema.parse({
    report_key: 'attendance_leave',
    period: PERIOD_OCT,
    scope: { level: 'branches', branch_ids: [BRANCH_IDS.B3] },
    filters: {},
    summary: [
      metric('late_count', 2, 'count'),
      metric('late_minutes', 27, 'minutes'),
      metric('absent_days', 1, 'days'),
      metric('early_leave_count', 0, 'count'),
      metric('incomplete_count', 1, 'count'),
      metric('manual_entries_count', 1, 'count'),
      metric('open_exceptions_count', 4, 'count'),
      metric('leave_days', 1.5, 'days'),
    ],
    breakdowns: [
      table({
        key: 'by_employee_month',
        columns: [
          column('month', 'string', 'attendance'),
          column('employee', 'employee', 'attendance'),
          column('scheduled_days', 'count', 'attendance'),
          column('present_days', 'count', 'attendance'),
          column('late_count', 'count', 'attendance'),
          column('late_minutes', 'minutes', 'attendance'),
          column('absent_days', 'quantity', 'attendance'),
          column('exceptions_open', 'count', 'attendance'),
        ],
        rows: [
          {
            month: '2026-10',
            employee: KO_AUNG,
            scheduled_days: 3,
            present_days: 3,
            late_count: 1,
            late_minutes: 12,
            absent_days: 0,
            exceptions_open: 1,
          },
          {
            month: '2026-10',
            employee: KO_MIN,
            scheduled_days: 4,
            present_days: 2,
            late_count: 1,
            late_minutes: 15,
            absent_days: 1,
            exceptions_open: 3,
          },
        ],
      }),
      table({
        key: 'leave_by_type',
        columns: [
          column('leave_type', 'string', 'attendance'),
          column('approved_days', 'quantity', 'attendance'),
          column('pending_days', 'quantity', 'attendance'),
          column('half_days', 'count', 'attendance'),
        ],
        rows: [
          {
            leave_type: cell(FIXTURE_IDS.leaveTypes.PAID_LEAVE, 'ပုံမှန်ခွင့်', 'Paid leave'),
            approved_days: 1.5,
            pending_days: 0,
            half_days: 1,
          },
          {
            leave_type: cell(FIXTURE_IDS.leaveTypes.SICK_LEAVE, 'ဆေးခွင့်', 'Sick leave'),
            approved_days: 0,
            pending_days: 1,
            half_days: 0,
          },
        ],
      }),
    ],
    detail: over.detail ?? null,
    flags: [],
    notes: [],
    generated_at: GENERATED_AT,
  });
}

/** The `exceptions` detail of ⑧: Ko Min's LATE 15 minutes (OPEN) and ABSENT (EXCUSED). */
export function exceptionsDetail(): ReportTable {
  return table({
    key: 'exceptions',
    columns: [
      column('business_date', 'date', 'attendance'),
      column('branch', 'branch', 'attendance'),
      column('employee', 'employee', 'attendance'),
      column('exception_type', 'count', 'attendance'),
      column('minutes', 'minutes', 'attendance'),
      column('status', 'count', 'attendance'),
      column('resolution_reason', 'string', 'attendance'),
      column('resolved_by', 'employee', 'attendance'),
    ],
    rows: [
      {
        business_date: '2026-10-05',
        branch: POINT_3,
        employee: KO_MIN,
        exception_type: 1,
        minutes: 15,
        status: AttendanceExceptionStatus.OPEN,
        resolution_reason: null,
        resolved_by: null,
      },
      {
        business_date: '2026-10-01',
        branch: POINT_3,
        employee: KO_MIN,
        exception_type: 3,
        minutes: null,
        status: AttendanceExceptionStatus.EXCUSED,
        resolution_reason: 'Sick',
        resolved_by: KO_AUNG,
      },
    ],
  });
}

const PERIOD_SEP_OCT = { from: '2026-09-01', to: '2026-10-31' };

/** ⑦ for September – October: Ko Aung's final September, his provisional October (no pay), with an optional detail. */
export function commissionAnswer(
  over: { detail?: ReportTable | null; provisional?: boolean } = {},
) {
  const provisional = over.provisional ?? true;
  return reportResultSchema.parse({
    report_key: 'commission_payroll',
    period: PERIOD_SEP_OCT,
    scope: { level: 'company', branch_ids: [] },
    filters: {},
    summary: [
      metric('commissionable_amount', 400_000, 'money'),
      metric('commission_amount', 60_000, 'money'),
      metric('reversal_amount', 0, 'money'),
      metric('gross_amount', 610_000, 'money'),
      metric('deduction_amount', 20_000, 'money'),
      metric('net_amount', 590_000, 'money'),
    ],
    breakdowns: [],
    detail: over.detail === undefined ? monthsDetail(provisional) : over.detail,
    flags: provisional ? [{ code: 'provisional_months', count: 1 }] : [],
    notes: [],
    generated_at: GENERATED_AT,
  });
}

/** `by_employee_month` of ⑦: the rows of the spec's September (final) and October (provisional, no pay). */
export function monthsDetail(provisional = true, next: string | null = null): ReportTable {
  const columns = [
    column('month', 'string', 'commission_payroll'),
    column('employee', 'employee', 'commission_payroll'),
    column('run_status', 'count', 'commission_payroll'),
    column('provisional', 'boolean', 'commission_payroll'),
    column('commissionable', 'money', 'commission_payroll'),
    column('commission', 'money', 'commission_payroll'),
    column('basic', 'money', 'commission_payroll'),
    column('gross', 'money', 'commission_payroll'),
    column('deduction', 'money', 'commission_payroll'),
    column('net', 'money', 'commission_payroll'),
    column('paid_at', 'datetime', 'commission_payroll'),
  ];
  const october = (employee: typeof KO_AUNG, commissionable: number, commission: number) => ({
    month: '2026-10',
    employee,
    run_status: null,
    provisional: true,
    commissionable,
    commission,
    basic: null,
    gross: null,
    deduction: null,
    net: null,
    paid_at: null,
  });
  const september = (
    employee: typeof KO_AUNG,
    figures: {
      commissionable: number;
      commission: number;
      basic: number;
      gross: number;
      deduction: number;
      net: number;
    },
  ) => ({
    month: '2026-09',
    employee,
    run_status: PayrollRunStatus.FINALIZED,
    provisional: false,
    paid_at: null,
    ...figures,
  });
  return table({
    key: 'by_employee_month',
    columns,
    rows: [
      ...(provisional ? [october(KO_AUNG, 24_000, 3_600), october(KO_MIN, 11_000, 1_650)] : []),
      september(KO_AUNG, {
        commissionable: 400_000,
        commission: 60_000,
        basic: 300_000,
        gross: 360_000,
        deduction: 20_000,
        net: 340_000,
      }),
      september(KO_MIN, {
        commissionable: 0,
        commission: 0,
        basic: 250_000,
        gross: 250_000,
        deduction: 0,
        net: 250_000,
      }),
    ],
    next_cursor: next,
  });
}

/** `receivables` of ⑦ at 05/Oct: R1 (advance, repaid 20,000) and R2 (loan). */
export function receivablesDetail(): ReportTable {
  return table({
    key: 'receivables',
    columns: [
      column('employee', 'employee', 'commission_payroll'),
      column('kind', 'count', 'commission_payroll'),
      column('issued_at', 'date', 'commission_payroll'),
      column('principal', 'money', 'commission_payroll'),
      column('repaid', 'money', 'commission_payroll'),
      column('balance', 'money', 'commission_payroll'),
    ],
    rows: [
      {
        employee: KO_AUNG,
        kind: 1,
        issued_at: '2026-09-10',
        principal: 50_000,
        repaid: 20_000,
        balance: 30_000,
      },
      {
        employee: KO_AUNG,
        kind: 2,
        issued_at: '2026-10-03',
        principal: 20_000,
        repaid: 0,
        balance: 20_000,
      },
    ],
  });
}
