import { PayrollRunStatus, type PayrollRunActions } from '@point/shared';

// The `actions` of the run DTO (AD-PERM-02 · spec "Run detail carries … the actions allowed now"): each is true
// only when the status allows it and the caller holds the code at company scope. finalize, publish, mark_paid
// and reopen are false in this change; add-payroll-finalize-pay makes them true by status.

export interface RunHolds {
  /** `payroll.update` at company scope. */
  readonly update: boolean;
  /** `payroll.delete` at company scope. */
  readonly delete: boolean;
}

export function runActions(status: number, holds: RunHolds): PayrollRunActions {
  const open = status === PayrollRunStatus.DRAFT || status === PayrollRunStatus.CALCULATED;
  return {
    calculate: open && holds.update,
    finalize: false,
    publish: false,
    mark_paid: false,
    reopen: false,
    cancel: open && holds.delete,
  };
}
