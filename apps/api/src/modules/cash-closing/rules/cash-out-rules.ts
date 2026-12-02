import {
  CashOutAccountingType,
  CashOutState,
  type BusinessDate,
  type Mmk,
  maxMoney,
  subtractMoney,
  sumMoney,
} from '@point/shared';

// add-cash-outs-returns task 1.7 — the pure rules of a cash out (design D6 · D7 · P7-RULE-09 step 4 ·
// P7-RULE-01 · AD-FIN-03). No database, no clock: each function takes what it needs, so each is unit-tested
// (CG-TEST-02) and the presenter and the writes call the same code. Money is `Mmk` (bigint, CG-MONEY-01).

const ZERO = 0n as Mmk;

/** The members a cash out can carry that belong to one type only, in the order D6 reports them. */
export const TYPE_MEMBERS = [
  'employee_id',
  'receivable',
  'taken_by_user_id',
  'taken_by_name',
  'expected_return_date',
] as const;
export type TypeMember = (typeof TYPE_MEMBERS)[number];

/** The members of a create body that depend on the type (present = neither null nor undefined). */
export type TypedMembers = Partial<Record<TypeMember, unknown>>;

export type FieldsVerdict =
  | { readonly ok: true; readonly taken_by_name: string | null }
  | { readonly ok: false; readonly error: 'validation'; readonly field: TypeMember }
  | { readonly ok: false; readonly error: 'taker_required' };

const present = (value: unknown): boolean => value !== undefined && value !== null;

/** The members each type accepts (DB `cash_outs_type_fields_chk`). */
const ALLOWED: Record<CashOutAccountingType, readonly TypeMember[]> = {
  [CashOutAccountingType.EXPENSE]: [],
  [CashOutAccountingType.EMPLOYEE_BALANCE]: ['employee_id', 'receivable'],
  [CashOutAccountingType.CASH_MOVEMENT]: [],
  [CashOutAccountingType.MUST_RETURN]: [
    'taken_by_user_id',
    'taken_by_name',
    'expected_return_date',
  ],
};

/**
 * Judges the type members of a create body, or of the merged row of an edit (D6): the first foreign member in
 * the order of `TYPE_MEMBERS` is a 400 `validation` on its own field; a type 2 without `employee_id` is a 400
 * on `employee_id`; a type 4 without a usable taker is 422 `taker_required`. `takerUserActive` is the one read
 * of `users.status = ACTIVE` the caller makes when `taken_by_user_id` is present.
 */
export function fieldsByType(
  accountingType: CashOutAccountingType,
  members: TypedMembers,
  takerUserActive: boolean,
): FieldsVerdict {
  const allowed = ALLOWED[accountingType];
  for (const member of TYPE_MEMBERS) {
    if (present(members[member]) && !allowed.includes(member)) {
      return { ok: false, error: 'validation', field: member };
    }
  }
  if (accountingType === CashOutAccountingType.EMPLOYEE_BALANCE && !present(members.employee_id)) {
    return { ok: false, error: 'validation', field: 'employee_id' };
  }
  if (accountingType !== CashOutAccountingType.MUST_RETURN) {
    return { ok: true, taken_by_name: null };
  }
  const typed = typeof members.taken_by_name === 'string' ? members.taken_by_name.trim() : '';
  const userUsable = present(members.taken_by_user_id) && takerUserActive;
  if (!userUsable && typed === '') return { ok: false, error: 'taker_required' };
  return { ok: true, taken_by_name: typed === '' ? null : typed };
}

export interface CashOutAmounts {
  readonly accounting_type: CashOutAccountingType;
  readonly amount: Mmk;
  readonly cancelled_at: Date | null;
}

/** `returned_amount`: the sum of the returns that are not cancelled (the caller passes only those). */
export function returnedAmount(returns: readonly { readonly amount: Mmk }[]): Mmk {
  return sumMoney(returns.map((row) => row.amount));
}

/** `amount − returned` for a type 4 that is not cancelled; 0 for every other row (spec "state and amounts"). */
export function outstandingAmount(row: CashOutAmounts, returned: Mmk): Mmk {
  if (row.accounting_type !== CashOutAccountingType.MUST_RETURN || row.cancelled_at !== null) {
    return ZERO;
  }
  return maxMoney(subtractMoney(row.amount, returned), ZERO);
}

export interface CashOutStateInput {
  readonly accounting_type: CashOutAccountingType;
  readonly cancelled_at: Date | null;
  readonly settled_at: Date | null;
  readonly converted_expense_at: Date | null;
}

/** `cancelled`; types 1 – 3 `done`; type 4 `returned` (settled), `charged_to_expense` (converted), else `outstanding`. */
export function cashOutState(row: CashOutStateInput): CashOutState {
  if (row.cancelled_at !== null) return CashOutState.CANCELLED;
  if (row.accounting_type !== CashOutAccountingType.MUST_RETURN) return CashOutState.DONE;
  if (row.settled_at !== null) return CashOutState.RETURNED;
  if (row.converted_expense_at !== null) return CashOutState.CHARGED_TO_EXPENSE;
  return CashOutState.OUTSTANDING;
}

const DAY_MS = 86_400_000;
const dayNumber = (date: BusinessDate): number => Date.parse(`${date}T00:00:00Z`) / DAY_MS;

/** Myanmar calendar days from `business_date` to `today` for a type 4 owed (outstanding or charged); else null. */
export function ageDays(
  row: CashOutStateInput & { readonly business_date: BusinessDate },
  today: BusinessDate,
): number | null {
  const state = cashOutState(row);
  if (state !== CashOutState.OUTSTANDING && state !== CashOutState.CHARGED_TO_EXPENSE) return null;
  return dayNumber(today) - dayNumber(row.business_date);
}

/** What is still owed at the end of the cash out's month: the amount less the returns dated on or before it. */
export function outstandingAtMonthEnd(
  amount: Mmk,
  returns: readonly { readonly amount: Mmk; readonly business_date: BusinessDate }[],
  monthLast: BusinessDate,
): Mmk {
  const counted = returns.filter((row) => row.business_date <= monthLast);
  return maxMoney(subtractMoney(amount, returnedAmount(counted)), ZERO);
}

export interface EmployeeViewer {
  readonly employee_id: string | null;
  /** `payroll.view` or `receivable.issue` held at company scope (a branch-scope assignment counts as not held). */
  readonly privateCode: boolean;
}

/** Who may see the person of a staff advance (P7-RULE-01 · owner C1): a company-scope code or the employee. */
export function isEmployeeVisible(
  viewer: EmployeeViewer,
  row: { readonly employee_id: string | null },
): boolean {
  if (viewer.privateCode) return true;
  return row.employee_id !== null && row.employee_id === viewer.employee_id;
}

export interface ActionsInput {
  readonly accounting_type: CashOutAccountingType;
  readonly cancelled_at: Date | null;
  readonly converted_expense_at: Date | null;
  readonly dayClosed: boolean;
  readonly activeReturnCount: number;
  readonly outstanding: Mmk;
  readonly canUpdate: boolean;
  readonly canDelete: boolean;
  readonly canReturn: boolean;
  /** `receivable.issue` at company scope. */
  readonly canIssue: boolean;
}

/** The `actions` flags of a cash out (spec "The `actions` flags …"); hints — the API decides again. */
export function actionsOf(input: ActionsInput): {
  can_edit: boolean;
  can_cancel: boolean;
  can_return: boolean;
} {
  const open =
    input.cancelled_at === null && input.converted_expense_at === null && !input.dayClosed;
  const advanceOk =
    input.accounting_type !== CashOutAccountingType.EMPLOYEE_BALANCE || input.canIssue;
  return {
    can_edit: input.canUpdate && advanceOk && open,
    can_cancel: input.canDelete && advanceOk && open && input.activeReturnCount === 0,
    can_return:
      input.canReturn &&
      input.accounting_type === CashOutAccountingType.MUST_RETURN &&
      input.cancelled_at === null &&
      input.outstanding > 0n,
  };
}
