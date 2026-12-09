import { type ReactNode } from 'react';

import {
  AttendanceExceptionStatus,
  AttendanceExceptionType,
  BookingStatus,
  DiscountRequestStatus,
  LocationType,
  MovementType,
  PayrollRunStatus,
  ReceivableKind,
  type ReportKey,
  SaleAdjustmentType,
} from '@point/shared';
import { FlagChip, type FlagChipProps } from '@point/ui';

// The per-report part of a report screen (add-reports-sales design D14 · add-reports-operations design D9 · AD-RPT-04):
// what the API's own metadata does not give — the filters and where their choices come from, the sort key behind each
// sortable column of a detail table (design D6), and the few columns that carry a code (a status, a type, a channel)
// instead of text. Everything else — the cards, the columns, the totals — is drawn from the answer's `summary`,
// `breakdowns` and `detail`. A report whose screen is not built yet has no entry here, so the catalogue page and the
// menu leave it out.

/** Where the choices of a filter come from. */
export type FilterSource =
  'employees' | 'discount_codes' | 'payment_methods' | 'products' | 'categories' | 'choices';

export interface FilterChoice {
  readonly value: string;
  /** The label under `reports.choice.` (a fixed list of codes the report's query takes). */
  readonly labelKey: string;
}

export interface FilterDef {
  /** The query parameter (and the catalogue's `filters` entry). */
  readonly param: string;
  readonly source: FilterSource;
  /** The fixed choices of a `choices` filter. */
  readonly choices?: readonly FilterChoice[];
  /** The query takes one value (`channel`, `location_type`): a new choice replaces the old. */
  readonly single?: boolean;
  /** The label under `reports.filter.` when it is not the parameter's own name (⑦ and ⑧ filter employees, not barbers). */
  readonly label?: string;
}

/** The booking channel (DB Part 3 `bookings.channel`): 1 online, 2 entered by staff. */
const CHANNEL = { online: 1, staff: 2 } as const;
/** `bookings.cancelled_by_actor` (DB Part 3): the customer's link, staff, the no-show timer. */
const CANCEL_ACTOR = { customer: 1, staff: 2, system: 3 } as const;

/** The groups of codes a table column may carry, each with the names of its values. */
export type CodeGroup =
  | 'discount_request_status'
  | 'adjustment_type'
  | 'booking_status'
  | 'channel'
  | 'location_type'
  | 'cancel_actor'
  | 'movement_type'
  | 'exception_type'
  | 'exception_status'
  | 'run_status'
  | 'receivable_kind';

const CODE_NAMES: Readonly<
  Record<
    CodeGroup,
    { readonly values: Readonly<Record<string, number>>; readonly path: (name: string) => string }
  >
> = {
  discount_request_status: {
    values: DiscountRequestStatus,
    path: (name) => `status.discount_requests.${name}`,
  },
  adjustment_type: {
    values: SaleAdjustmentType,
    path: (name) => `report.discounts_refunds.adjustment_type.${name}`,
  },
  booking_status: { values: BookingStatus, path: (name) => `status.bookings.${name}` },
  channel: { values: CHANNEL, path: (name) => `reports.choice.channel.${name}` },
  location_type: {
    values: { BRANCH: LocationType.BRANCH, HOME: LocationType.HOME },
    path: (name) => `reports.choice.location_type.${name}`,
  },
  cancel_actor: { values: CANCEL_ACTOR, path: (name) => `reports.choice.cancel_actor.${name}` },
  movement_type: { values: MovementType, path: (name) => `reports.choice.movement_type.${name}` },
  exception_type: {
    values: AttendanceExceptionType,
    path: (name) => `reports.choice.exception_type.${name}`,
  },
  exception_status: {
    values: AttendanceExceptionStatus,
    path: (name) => `status.attendance_exceptions.${name}`,
  },
  run_status: { values: PayrollRunStatus, path: (name) => `status.payroll_runs.${name}` },
  receivable_kind: {
    values: ReceivableKind,
    path: (name) => `reports.choice.receivable_kind.${name}`,
  },
};

/** The language key of a code, or undefined for a code the group does not know. */
export function codePath(group: CodeGroup, code: number): string | undefined {
  const entry = CODE_NAMES[group];
  const name = Object.entries(entry.values).find(([, value]) => value === code)?.[0];
  return name === undefined ? undefined : entry.path(name);
}

/** What a code column needs to say its value in words. */
export interface CellContext {
  readonly code: (group: CodeGroup, code: number) => string;
  /** `reports.inTransit`. */
  readonly inTransit: string;
  /** `reports.provisional`. */
  readonly provisional: string;
}

export type CellFormatter = (value: unknown, ctx: CellContext) => ReactNode;

export interface ReportConfig {
  readonly key: ReportKey;
  /** ① – ④ and ⑨ take `compare` (P8-RULE-14); the catalogue does not say so. */
  readonly compare: boolean;
  readonly filters: readonly FilterDef[];
  /** detail → column key → the API sort field (`-key` descending first). */
  readonly detailSorts: Readonly<Record<string, Readonly<Record<string, string>>>>;
  /** The detail table that is drawn as one row per employee and one column per month (⑦). */
  readonly monthPivot?: string;
  /** `<table>.<column>` → how its value is written. */
  readonly cells: Readonly<Record<string, CellFormatter>>;
}

const asNumber = (value: unknown): number | null => (typeof value === 'number' ? value : null);

/** A column whose number is a code of `group`, written by its label. */
const codeCell =
  (group: CodeGroup): CellFormatter =>
  (value, ctx) => {
    const code = asNumber(value);
    return code === null ? null : ctx.code(group, code);
  };

/** The state of a stock level: Negative stock and Low stock are chips, an OK level has none (AD-RPT-04 ⑩). */
const stockState: CellFormatter = (value) => {
  if (value === 'negative') return <FlagChip flag="negative_stock" />;
  if (value === 'low') return <FlagChip flag="low_stock" />;
  return null;
};

/** A transfer's short and over quantities are chips with the quantity; zero and null show nothing (D-STK-03). */
const shortQuantity: CellFormatter = (value) => {
  const quantity = asNumber(value);
  return quantity !== null && quantity > 0 ? (
    <FlagChip flag="transfer_short" count={quantity} />
  ) : null;
};
const overQuantity: CellFormatter = (value) => {
  const quantity = asNumber(value);
  return quantity !== null && quantity > 0 ? (
    <FlagChip flag="transfer_over" count={quantity} />
  ) : null;
};
const inTransit: CellFormatter = (value, ctx) => (value === true ? ctx.inTransit : null);

const CHANNEL_CHOICES: readonly FilterChoice[] = [
  { value: String(CHANNEL.online), labelKey: 'channel.online' },
  { value: String(CHANNEL.staff), labelKey: 'channel.staff' },
];
/** ③'s `verified` (the query takes one boolean): the KBZPay payments that are checked, or not yet. */
const VERIFIED_CHOICES: readonly FilterChoice[] = [
  { value: 'true', labelKey: 'verified.true' },
  { value: 'false', labelKey: 'verified.false' },
];
const LOCATION_CHOICES: readonly FilterChoice[] = [
  { value: String(LocationType.BRANCH), labelKey: 'location_type.BRANCH' },
  { value: String(LocationType.HOME), labelKey: 'location_type.HOME' },
];
const MOVEMENT_CHOICES: readonly FilterChoice[] = Object.entries(MovementType).map(
  ([name, value]) => ({ value: String(value), labelKey: `movement_type.${name}` }),
);

/**
 * The flag codes a report answer may carry and the chip that writes each (`status.flag.*`, AD-RPT-03). A code with no
 * entry is not shown — a flag whose label needs a name (`proxy_recorded`) comes with the screen that has the text.
 */
export const REPORT_FLAG_CHIPS: Readonly<Record<string, FlagChipProps['flag']>> = {
  late_entry: 'late_entry',
  price_overridden: 'price_changed',
  difference_sales: 'difference_sale',
  low_stock: 'low_stock',
  negative_stock: 'negative_stock',
};

/**
 * ⑦'s months that are not final: "Provisional" next to the month's figures (`reports.provisional.label`, design
 * D9). A neutral outline: `StatusBadge` has no provisional state, and no colour is chosen here.
 */
export function ProvisionalBadge({ text }: Readonly<{ text: string }>) {
  return (
    <span
      data-testid="provisional-badge"
      className="inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-semibold"
    >
      {text}
    </span>
  );
}

const provisional: CellFormatter = (value, ctx) =>
  value === true ? <ProvisionalBadge text={ctx.provisional} /> : null;

/** A flag that is explained in a sentence instead of a chip: the code → its key under `reports.` (⑦'s open months). */
export const REPORT_FLAG_NOTES: Readonly<Record<string, string>> = {
  provisional_months: 'provisional.note',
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
  payments: {
    key: 'payments',
    compare: true,
    filters: [
      { param: 'payment_method_id', source: 'payment_methods' },
      { param: 'verified', source: 'choices', choices: VERIFIED_CHOICES, single: true },
      { param: 'collected_by_employee_id', source: 'employees' },
    ],
    detailSorts: { payments: { received_at: 'received_at', amount: 'amount' } },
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
      'requests.status': codeCell('discount_request_status'),
      'adjustments.type': codeCell('adjustment_type'),
      'adjustments_by_type.type': codeCell('adjustment_type'),
    },
  },
  bookings_customers: {
    key: 'bookings_customers',
    compare: true,
    filters: [
      { param: 'channel', source: 'choices', choices: CHANNEL_CHOICES, single: true },
      { param: 'booked_employee_id', source: 'employees' },
      { param: 'location_type', source: 'choices', choices: LOCATION_CHOICES, single: true },
    ],
    detailSorts: { bookings: { starts_at: 'starts_at' } },
    cells: {
      'bookings.channel': codeCell('channel'),
      'bookings.location_type': codeCell('location_type'),
      'bookings.status': codeCell('booking_status'),
      'bookings.cancelled_by_actor': codeCell('cancel_actor'),
      'cancellations_by_reason.actor': codeCell('cancel_actor'),
    },
  },
  commission_payroll: {
    key: 'commission_payroll',
    compare: false,
    filters: [{ param: 'employee_id', source: 'employees', label: 'employee' }],
    // ⑦ takes no `sort` (§12): both tables come in the API's own order.
    detailSorts: {},
    monthPivot: 'by_employee_month',
    cells: {
      'by_employee_month.run_status': codeCell('run_status'),
      'by_employee_month.provisional': provisional,
      'receivables.kind': codeCell('receivable_kind'),
    },
  },
  attendance_leave: {
    key: 'attendance_leave',
    compare: false,
    filters: [{ param: 'employee_id', source: 'employees', label: 'employee' }],
    // ⑧ takes no `sort` and no `compare` (§12).
    detailSorts: {},
    cells: {
      'exceptions.exception_type': codeCell('exception_type'),
      'exceptions.status': codeCell('exception_status'),
    },
  },
  stock: {
    key: 'stock',
    compare: false,
    filters: [
      { param: 'product_id', source: 'products' },
      { param: 'category_id', source: 'categories' },
      { param: 'movement_type', source: 'choices', choices: MOVEMENT_CHOICES },
    ],
    detailSorts: { movements: { occurred_at: 'occurred_at' } },
    cells: {
      'levels.state': stockState,
      'movements_by_type.movement_type': codeCell('movement_type'),
      'movements.movement_type': codeCell('movement_type'),
      'transfers.short_quantity': shortQuantity,
      'transfers.over_quantity': overQuantity,
      'transfers.in_transit': inTransit,
    },
  },
};

/** The reports whose screens exist, in AD-RPT-04 order. */
export const CONFIGURED_KEYS = Object.keys(REPORT_CONFIGS);
