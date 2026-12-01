import {
  EmployeeReceivableStatus,
  type Mmk,
  maxMoney,
  subtractMoney,
  sumMoney,
} from '@point/shared';

// The one definition of the balance of a receivable and of the amount due at a payroll run
// (add-receivables design D3 · P5-RULE-11 · API-DATA-02). Whole MMK as `bigint`, no float; both
// functions are pure. Rows 53 / 54 import them, so none of them re-derives a balance.

export interface BalanceInput {
  readonly principal_amount: Mmk;
  /** The sum of the repayment rows (payroll and cash). */
  readonly repaid_amount: Mmk;
  /** The ADVANCE / LOAN lines of FINALIZED and PUBLISHED runs that have no repayment row yet. */
  readonly pending_deduction_amount: Mmk;
  readonly status: number;
}

export interface DueInput {
  readonly installment_amount: Mmk | null;
  /** `YYYY-MM-DD`; null = from the next run. */
  readonly repayment_start_date: string | null;
}

const ZERO = 0n as Mmk;

/**
 * 0 for a CANCELLED receivable, else `max(0, principal − repaid − pending)`. Never throws on a negative
 * result: repaid + pending above the principal is a reachable state (design D3), so the function
 * returns 0 and the caller logs one warning.
 */
export function receivableBalance(input: BalanceInput): Mmk {
  if (input.status === EmployeeReceivableStatus.CANCELLED) return ZERO;
  const deducted = sumMoney([input.repaid_amount, input.pending_deduction_amount]);
  return maxMoney(subtractMoney(input.principal_amount, deducted), ZERO);
}

/**
 * What a payroll run may deduct before its cap: 0 when the start date is after the period end, the
 * balance when there is no instalment, else the smaller of the instalment and the balance.
 */
export function amountDue(receivable: DueInput, balance: Mmk, periodEnd: string): Mmk {
  const { installment_amount: instalment, repayment_start_date: start } = receivable;
  if (start !== null && start > periodEnd) return ZERO;
  if (instalment === null) return balance;
  return instalment < balance ? instalment : balance;
}
