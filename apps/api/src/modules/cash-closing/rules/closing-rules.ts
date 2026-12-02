import {
  ErrorCode,
  type FieldError,
  type Mmk,
  type DifferenceState,
  subtractMoney,
  sumMoney,
} from '@point/shared';

// The pure rules of the daily closing (add-daily-closing tasks 1.7 / 1.8 · P7-RULE-04 · P7-RULE-06 #6):
// whole MMK as `bigint`, no database, no clock — nothing else decides a figure, a state or a reason.

/** The five components the expected cash is made of (P7-RULE-04), whole MMK. */
export interface ExpectedCashInput {
  readonly opening_cash_amount: Mmk;
  readonly cash_sales_amount: Mmk;
  readonly cash_refunds_amount: Mmk;
  readonly cash_outs_amount: Mmk;
  readonly cash_returns_amount: Mmk;
  readonly cash_manual_incomes_amount: Mmk;
}

/**
 * opening + cash sales − cash refunds − cash outs + cash returns + cash manual incomes: the expression of
 * the DB CHECK `daily_closings_expected_chk` (owner E8). It may be negative — cash outs above the drawer
 * cash are a real day, computed and kept, never clamped (spec "Cash outs above the drawer").
 */
export function expectedCash(input: ExpectedCashInput): Mmk {
  const added = sumMoney([
    input.opening_cash_amount,
    input.cash_sales_amount,
    input.cash_returns_amount,
    input.cash_manual_incomes_amount,
  ]);
  return subtractMoney(added, sumMoney([input.cash_refunds_amount, input.cash_outs_amount]));
}

/** counted − expected (the DB generated column `cash_difference_amount`); null while nothing is counted. */
export function cashDifference(counted: Mmk | null, expected: Mmk): Mmk | null {
  return counted === null ? null : subtractMoney(counted, expected);
}

/**
 * `balanced` at 0, `within_tolerance` when 0 < |difference| ≤ tolerance, `beyond_tolerance` above it; null
 * when nothing is counted. The tolerance is the caller's: the setting now for an OPEN day, the setting at
 * `closed_at` for a CLOSED one (owner N2 = A).
 */
export function differenceState(
  counted: Mmk | null,
  expected: Mmk,
  tolerance: Mmk,
): DifferenceState | null {
  const difference = cashDifference(counted, expected);
  if (difference === null) return null;
  const size = difference < 0n ? -difference : difference;
  if (size === 0n) return 'balanced';
  return size <= tolerance ? 'within_tolerance' : 'beyond_tolerance';
}

export interface PreviousClosing {
  readonly business_date: string;
  readonly counted_cash_amount: Mmk;
}

/** `matches_previous`: true when no closing is CLOSED before the date or its count equals the opening. */
export function openingCheck(opening: Mmk, previous: PreviousClosing | null): boolean {
  return previous === null || previous.counted_cash_amount === opening;
}

/** The three reason fields of a close, in the order the spec lists the errors. */
export const REASON_FIELDS = [
  'cash_difference_reason',
  'unverified_reason',
  'opening_difference_reason',
] as const;
export type ReasonField = (typeof REASON_FIELDS)[number];

export interface ReasonsInput {
  readonly counted_cash_amount: Mmk;
  readonly expected_cash_amount: Mmk;
  readonly unverified_payment_count: number;
  readonly opening_cash_amount: Mmk;
  readonly previous_closing: PreviousClosing | null;
  readonly cash_difference_reason?: string | null;
  readonly unverified_reason?: string | null;
  readonly opening_difference_reason?: string | null;
}

/** A reason that is absent, empty or only spaces counts as missing (P7-RULE-06 #6). */
const blank = (reason: string | null | undefined): boolean =>
  reason === undefined || reason === null || reason.trim() === '';

/**
 * The reason fields a close still needs, in the order of the spec: `cash_difference_reason` when counted
 * differs from expected; `unverified_reason` when payments await verification; `opening_difference_reason`
 * when the opening differs from the previous CLOSED count.
 */
export function reasonsRequired(input: ReasonsInput): ReasonField[] {
  const missing: ReasonField[] = [];
  if (
    input.counted_cash_amount !== input.expected_cash_amount &&
    blank(input.cash_difference_reason)
  ) {
    missing.push('cash_difference_reason');
  }
  if (input.unverified_payment_count > 0 && blank(input.unverified_reason)) {
    missing.push('unverified_reason');
  }
  if (
    !openingCheck(input.opening_cash_amount, input.previous_closing) &&
    blank(input.opening_difference_reason)
  ) {
    missing.push('opening_difference_reason');
  }
  return missing;
}

/**
 * The `errors[]` of the 400 `reason_required` for the missing fields, in the same order. Each entry names
 * the field and carries the problem code as its own (spec fixes `errors[].field` only — a recorded reading).
 */
export function toErrors(missing: readonly ReasonField[]): FieldError[] {
  return missing.map((field) => ({ field, code: ErrorCode.REASON_REQUIRED }));
}
