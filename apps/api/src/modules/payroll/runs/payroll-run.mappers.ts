import {
  type Mmk,
  type PayrollAttendanceItem,
  type PayrollEntryListItem,
  type PayrollLine,
  type PayrollRun,
  type PayrollRunActions,
  type PayrollRunListItem,
  type PayrollRunTotals,
  type PayrollWarning,
  moneyToWire,
  subtractMoney,
  toMmtIsoMillis,
} from '@point/shared';

// The DTO mappers of the payroll run (add-payroll-runs task 1.11 · API-DATA-02): stored rows → the shapes of
// OpenAPI Part 5. Pure: the names are passed in (the caller reads them once with `DisplayNames`), money is a
// JSON integer through `moneyToWire`, and every instant has its millisecond form (`toMmtIsoMillis`) because
// `updated_at` is the stamp of the double-submit guard (design D6).

const instant = (value: Date): string => toMmtIsoMillis(value);
const optionalInstant = (value: Date | null): string | null =>
  value === null ? null : instant(value);
const wire = (value: bigint): number => moneyToWire(value as Mmk);

/** The names of the users and employees a DTO mentions; a missing one reads as an empty string. */
export interface NameLookup {
  user(userId: string): string;
}

const userRef = (names: NameLookup, userId: string | null) =>
  userId === null ? null : { user_id: userId, display_name: names.user(userId) };

export interface PayrollRunRow {
  readonly id: string;
  readonly period_type: number;
  readonly period_start: string;
  readonly period_end: string;
  readonly status: number;
  readonly rules_snapshot: Record<string, unknown> | null;
  readonly calculated_at: Date | null;
  readonly calculated_by_user_id: string | null;
  readonly finalized_at: Date | null;
  readonly finalized_by_user_id: string | null;
  readonly published_at: Date | null;
  readonly published_by_user_id: string | null;
  readonly paid_at: Date | null;
  readonly paid_by_user_id: string | null;
  readonly paid_note: string | null;
  readonly reopen_count: number;
  readonly last_reopened_at: Date | null;
  readonly last_reopened_by_user_id: string | null;
  readonly last_reopen_reason: string | null;
  readonly cancelled_at: Date | null;
  readonly created_by_user_id: string;
  readonly created_at: Date;
  readonly updated_at: Date;
}

/** The sums of a run's entries; all zero for a run that was never calculated. */
export interface RunTotalsRow {
  readonly employees: number;
  readonly basic_amount: bigint;
  readonly commission_amount: bigint;
  readonly gross_amount: bigint;
  readonly deduction_amount: bigint;
  readonly net_amount: bigint;
}

export const EMPTY_TOTALS: RunTotalsRow = {
  employees: 0,
  basic_amount: 0n,
  commission_amount: 0n,
  gross_amount: 0n,
  deduction_amount: 0n,
  net_amount: 0n,
};

export function totalsDto(row: RunTotalsRow): PayrollRunTotals {
  return {
    employees: row.employees,
    basic_amount: wire(row.basic_amount),
    commission_amount: wire(row.commission_amount),
    gross_amount: wire(row.gross_amount),
    deduction_amount: wire(row.deduction_amount),
    net_amount: wire(row.net_amount),
  };
}

export function runListItemDto(row: PayrollRunRow, totals: RunTotalsRow): PayrollRunListItem {
  return {
    id: row.id,
    period_type: row.period_type as PayrollRunListItem['period_type'],
    period_start: row.period_start,
    period_end: row.period_end,
    status: row.status as PayrollRunListItem['status'],
    totals: totalsDto(totals),
    paid_at: optionalInstant(row.paid_at),
    reopen_count: row.reopen_count,
    updated_at: instant(row.updated_at),
  };
}

export function runDto(
  row: PayrollRunRow,
  totals: RunTotalsRow,
  names: NameLookup,
  warnings: readonly PayrollWarning[],
  actions: PayrollRunActions,
): PayrollRun {
  return {
    id: row.id,
    period_type: row.period_type as PayrollRun['period_type'],
    period_start: row.period_start,
    period_end: row.period_end,
    status: row.status as PayrollRun['status'],
    rules_snapshot: row.rules_snapshot,
    totals: totalsDto(totals),
    calculated_at: optionalInstant(row.calculated_at),
    calculated_by: userRef(names, row.calculated_by_user_id),
    finalized_at: optionalInstant(row.finalized_at),
    finalized_by: userRef(names, row.finalized_by_user_id),
    published_at: optionalInstant(row.published_at),
    published_by: userRef(names, row.published_by_user_id),
    paid_at: optionalInstant(row.paid_at),
    paid_by: userRef(names, row.paid_by_user_id),
    paid_note: row.paid_note,
    reopen_count: row.reopen_count,
    last_reopened_at: optionalInstant(row.last_reopened_at),
    last_reopened_by: userRef(names, row.last_reopened_by_user_id),
    last_reopen_reason: row.last_reopen_reason,
    cancelled_at: optionalInstant(row.cancelled_at),
    created_by: {
      user_id: row.created_by_user_id,
      display_name: names.user(row.created_by_user_id),
    },
    warnings: [...warnings],
    actions,
    created_at: instant(row.created_at),
    updated_at: instant(row.updated_at),
  };
}

export interface PayrollEntryRow {
  readonly id: string;
  readonly employee_id: string;
  readonly employee_code: string | null;
  readonly display_name: string;
  readonly basic_salary_amount: bigint;
  /** Σ of the COMMISSION-category lines. */
  readonly commission_amount: bigint;
  readonly gross_amount: bigint;
  readonly deduction_amount: bigint;
  readonly net_amount: bigint;
}

export function entryListItemDto(
  row: PayrollEntryRow,
  warnings: readonly PayrollWarning[],
): PayrollEntryListItem {
  return {
    id: row.id,
    employee: {
      id: row.employee_id,
      display_name: row.display_name,
      employee_code: row.employee_code,
    },
    basic_salary_amount: wire(row.basic_salary_amount),
    commission_amount: wire(row.commission_amount),
    // the rest of the EARNING lines: gross − basic − commission (net = gross − deduction holds already)
    other_earnings_amount: wire(
      subtractMoney(
        subtractMoney(row.gross_amount as Mmk, row.basic_salary_amount as Mmk),
        row.commission_amount as Mmk,
      ),
    ),
    gross_amount: wire(row.gross_amount),
    deduction_amount: wire(row.deduction_amount),
    net_amount: wire(row.net_amount),
    warnings: [...warnings],
  };
}

export interface PayrollLineRow {
  readonly id: string;
  readonly category_id: string;
  readonly category_name_mm: string;
  readonly category_name_en: string | null;
  readonly category_system_code: number | null;
  readonly kind: number;
  readonly source: number;
  readonly description_mm: string;
  readonly description_en: string | null;
  readonly amount: bigint;
  readonly auto_amount: bigint | null;
  readonly override_reason: string | null;
  readonly override_by_user_id: string | null;
  readonly commission_result_id: string | null;
  readonly employee_receivable_id: string | null;
  readonly sort_order: number;
  readonly updated_at: Date;
}

export function lineDto(row: PayrollLineRow, names: NameLookup): PayrollLine {
  return {
    id: row.id,
    category: {
      id: row.category_id,
      name_mm: row.category_name_mm,
      name_en: row.category_name_en,
      system_code: row.category_system_code as PayrollLine['category']['system_code'],
    },
    kind: row.kind as PayrollLine['kind'],
    source: row.source as PayrollLine['source'],
    description_mm: row.description_mm,
    description_en: row.description_en,
    amount: wire(row.amount),
    auto_amount: row.auto_amount === null ? null : wire(row.auto_amount),
    override_reason: row.override_reason,
    override_by: userRef(names, row.override_by_user_id),
    commission_result_id: row.commission_result_id,
    employee_receivable_id: row.employee_receivable_id,
    sort_order: row.sort_order,
    updated_at: instant(row.updated_at),
  };
}

export interface PayrollAttendanceItemRow {
  readonly id: string;
  readonly item_date: string;
  readonly item_type: number;
  readonly attendance_exception_id: string | null;
  readonly leave_id: string | null;
  readonly minutes: number | null;
  /** `numeric(3,1)` read as text, e.g. `0.5` or `1.0`. */
  readonly day_portion: string | null;
  readonly auto_deduction_amount: bigint;
  readonly deduction_amount: bigint;
  readonly override_reason: string | null;
  readonly override_by_user_id: string | null;
  readonly updated_at: Date;
}

export function attendanceItemDto(
  row: PayrollAttendanceItemRow,
  names: NameLookup,
): PayrollAttendanceItem {
  return {
    id: row.id,
    item_date: row.item_date,
    item_type: row.item_type as PayrollAttendanceItem['item_type'],
    attendance_exception_id: row.attendance_exception_id,
    leave_id: row.leave_id,
    minutes: row.minutes,
    day_portion: row.day_portion === null ? null : (Number(row.day_portion) as 0.5 | 1),
    auto_deduction_amount: wire(row.auto_deduction_amount),
    deduction_amount: wire(row.deduction_amount),
    override_reason: row.override_reason,
    override_by: userRef(names, row.override_by_user_id),
    updated_at: instant(row.updated_at),
  };
}
