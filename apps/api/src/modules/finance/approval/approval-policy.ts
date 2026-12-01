import {
  ExpenseCorrectionPath,
  ExpenseSource,
  ExpenseStatus,
  WarningCode,
  type WarningDto,
} from '@point/shared';

// The one approval policy of the two ledgers (add-expenses-incomes design D5 · D-FIN-03 · owner E4 ·
// P7-RULE-15 / 16). Pure: no database, no clock, no names — a function of a row, the caller and the
// caller's grants. The services turn an outcome into the answer (a `locked` outcome carries the ids; the
// service adds the display name and the instant format) and write the row; the guard decides who may call
// (`expense.update` / `expense.delete`, or the requester through `orSelf`), so this module only decides
// what the row's state allows. Income rows have the status codes of expenses and no `source`, so they are
// MANUAL here.

/** The members of an `expenses` or `manual_incomes` row the policy reads. */
export interface PolicyRow {
  readonly source?: ExpenseSource;
  readonly status: number;
  readonly requested_by_user_id: string;
  readonly approved_by_user_id: string | null;
  readonly approved_at: Date | null;
  readonly deleted_at: Date | null;
}

/** What the policy reads of the caller's grants (the `GrantSet` of the access module answers it). */
export interface PolicyGrants {
  readonly isCompany: (code: string) => boolean;
}

export type ApproveCode = 'expense.approve' | 'income.approve';
export type DecideAction = 'approve' | 'reject';

const sourceOf = (row: PolicyRow): ExpenseSource => row.source ?? ExpenseSource.MANUAL;

/**
 * The status of a new row: APPROVED only when the creator holds the approve code through a company-scope
 * assignment, otherwise PENDING — also for a branch-scope approver (owner E4).
 */
export function initialStatus(
  grants: PolicyGrants,
  code: ApproveCode,
): typeof ExpenseStatus.PENDING | typeof ExpenseStatus.APPROVED {
  return grants.isCompany(code) ? ExpenseStatus.APPROVED : ExpenseStatus.PENDING;
}

export type DecideOutcome =
  | { readonly kind: 'apply' }
  | { readonly kind: 'noop' }
  | { readonly kind: 'self_approval' }
  /** 409 `invalid_transition` with `context.status` = the row's status. */
  | { readonly kind: 'invalid_transition'; readonly status: number };

/**
 * Approve or reject, in this order: the requester is the caller → `self_approval` (422, also on a repeat
 * and on an auto-approved row); the row is deleted → `invalid_transition`; the row is already in the
 * target state → `noop` (200, nothing written); the row is not PENDING → `invalid_transition`; else
 * `apply`.
 */
export function decide(row: PolicyRow, callerUserId: string, action: DecideAction): DecideOutcome {
  if (row.requested_by_user_id === callerUserId) return { kind: 'self_approval' };
  if (row.deleted_at !== null) return { kind: 'invalid_transition', status: row.status };
  const target = action === 'approve' ? ExpenseStatus.APPROVED : ExpenseStatus.REJECTED;
  if (row.status === target) return { kind: 'noop' };
  if (row.status !== ExpenseStatus.PENDING) {
    return { kind: 'invalid_transition', status: row.status };
  }
  return { kind: 'apply' };
}

/** `context.correction_path` of a locked row, by source (Part 7 §12): 1 and 4 are re-entered by hand. */
export function correctionPathOf(source: ExpenseSource): ExpenseCorrectionPath {
  switch (source) {
    case ExpenseSource.MANUAL:
    case ExpenseSource.PURCHASE:
      return ExpenseCorrectionPath.DELETE_AND_RECREATE;
    case ExpenseSource.CASH_OUT:
      return ExpenseCorrectionPath.CANCEL_CASH_OUT;
    case ExpenseSource.PAYROLL:
      return ExpenseCorrectionPath.PAYROLL_REOPEN;
    case ExpenseSource.MUST_RETURN_AUTO:
      return ExpenseCorrectionPath.CASH_RETURN;
    case ExpenseSource.CASH_RETURN_REVERSAL:
      return ExpenseCorrectionPath.CANCEL_CASH_RETURN;
  }
}

/** 423 `locked`: `locked_by` = the approver, `locked_at` = `approved_at` (design D5). */
export interface LockedOutcome {
  readonly kind: 'locked';
  readonly locked_by_user_id: string | null;
  readonly locked_at: Date | null;
  readonly correction_path: ExpenseCorrectionPath;
}

export type EditableOutcome =
  | { readonly kind: 'ok' }
  | LockedOutcome
  /** 409 `invalid_transition` — a REJECTED or deleted row is final. */
  | { readonly kind: 'invalid_transition'; readonly status: number };

const lockedOf = (row: PolicyRow): LockedOutcome => ({
  kind: 'locked',
  locked_by_user_id: row.approved_by_user_id,
  locked_at: row.approved_at,
  correction_path: correctionPathOf(sourceOf(row)),
});

/**
 * May the row be edited? Only a PENDING, not deleted, manual row. A deleted or REJECTED row is final
 * (409); an APPROVED row, and any automatic row, is locked with the path to correct it.
 */
export function editable(row: PolicyRow): EditableOutcome {
  if (row.deleted_at !== null || row.status === ExpenseStatus.REJECTED) {
    return { kind: 'invalid_transition', status: row.status };
  }
  if (row.status === ExpenseStatus.PENDING && sourceOf(row) === ExpenseSource.MANUAL) {
    return { kind: 'ok' };
  }
  return lockedOf(row);
}

export type DeletableOutcome =
  | { readonly kind: 'ok' }
  | LockedOutcome
  /** 403 `company_scope_required` — a purchase row needs `expense.delete` at company scope (owner D3). */
  | { readonly kind: 'company_scope_required' };

/**
 * May the row be deleted by hand? A manual row: yes (who may is the guard's rule — `expense.delete`, or
 * the requester of a PENDING row). A purchase row (source 4): only through a company-scope
 * `expense.delete` (owner D3 — a wrong posted purchase is deleted and entered again by hand). Every other
 * automatic row is locked with its correction path. An already deleted row is the service's no-op.
 */
export function deletable(row: PolicyRow, grants: PolicyGrants): DeletableOutcome {
  const source = sourceOf(row);
  if (source === ExpenseSource.MANUAL) return { kind: 'ok' };
  if (source === ExpenseSource.PURCHASE) {
    return grants.isCompany('expense.delete') ? { kind: 'ok' } : { kind: 'company_scope_required' };
  }
  return lockedOf(row);
}

/**
 * The warning of a write dated in an earlier month than today (P7-RULE-15 / 16: that month's P&L changes);
 * `null` for this month. Both dates are Myanmar calendar dates `YYYY-MM-DD` (the caller takes `today` from
 * the clock at Myanmar midnight — CG-TIME-02), so the month changes at Myanmar midnight, not at UTC.
 */
export function previousMonthWarning(date: string, today: string): WarningDto | null {
  return date.slice(0, 7) < today.slice(0, 7)
    ? { code: WarningCode.PREVIOUS_MONTH_PNL, params: { date } }
    : null;
}

/**
 * `description_mm` of a purchase expense (P7-RULE-15, owner EI3): "Purchase <invoice> — <supplier>"; a
 * missing or blank part is dropped, with its separator.
 */
export function purchaseDescription(label: {
  readonly invoice_reference: string | null;
  readonly supplier_name: string | null;
}): string {
  const invoice = label.invoice_reference?.trim() ?? '';
  const supplier = label.supplier_name?.trim() ?? '';
  const head = invoice === '' ? 'Purchase' : `Purchase ${invoice}`;
  return supplier === '' ? head : `${head} — ${supplier}`;
}
