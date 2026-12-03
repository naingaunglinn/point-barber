// add-pnl — the wire codes of the P&L (OpenAPI Part 7 `PnlReport` · `PnlExpenseRow` · P7-RULE-17 · D-DB-03).
// They are strings on the wire, so no DB CHECK holds them; the names live here and nowhere else (CG-TS-04).

/** `PnlReport.scope.level`: the whole company, or the branches asked combined (P7.PNL.01). */
export const PnlScopeLevel = { COMPANY: 'company', BRANCHES: 'branches' } as const;
export type PnlScopeLevel = (typeof PnlScopeLevel)[keyof typeof PnlScopeLevel];

/** `PnlExpenseRow.kind`: the month's own sum, or one source 6 reversal row (OPEN-25 · P7-RULE-11). */
export const PnlExpenseRowKind = { THIS_MONTH: 'this_month', RETURNED: 'returned' } as const;
export type PnlExpenseRowKind = (typeof PnlExpenseRowKind)[keyof typeof PnlExpenseRowKind];

/**
 * `PnlReport.notes[].code`, in the one order the notes are built in (P7-RULE-17 · design D5): the order of the
 * members of this object is the order of the notes.
 */
export const PnlNoteCode = {
  REVERSALS_INCLUDED: 'reversals_included',
  DAYS_NOT_CLOSED: 'days_not_closed',
  PAYROLL_NOT_FINALIZED: 'payroll_not_finalized',
  PENDING_EXPENSES: 'pending_expenses',
  PENDING_INCOMES: 'pending_incomes',
  OUTSTANDING_MUST_RETURN: 'outstanding_must_return',
} as const;
export type PnlNoteCode = (typeof PnlNoteCode)[keyof typeof PnlNoteCode];

/** The list endpoints a `drilldown` points at (P7.EXP.01 · P7.INC.01 — design D5). */
export const PnlDrilldownPath = {
  EXPENSES: '/v1/expenses',
  MANUAL_INCOMES: '/v1/manual-incomes',
} as const;
export type PnlDrilldownPath = (typeof PnlDrilldownPath)[keyof typeof PnlDrilldownPath];
