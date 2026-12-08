import type { BusinessDate } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';

// The three ports `commission` declares and other modules implement (add-commission-plans design D1 ·
// CG-ARCH-01 · CG-ARCH-04): `commission` imports neither `sales` nor `payroll`, they register an
// implementation at start-up (`CommissionRegistry`), as `delivery` does for `VisitsPort`. Money is a
// `bigint` of whole MMK end to end.

/** One request of the preview base: the sales of `employee_id` in `from`..`to` (business dates). */
export interface CommissionableRequest {
  /** The caller's key for the answer (the assignment id for the preview). */
  readonly key: string;
  readonly employee_id: string;
  /** Null = every branch added together (D-COM-01 C-2); set = sales of that branch only. */
  readonly branch_id: string | null;
  readonly from: BusinessDate;
  readonly to: BusinessDate;
  /** Only sales finished before this instant (the checkout estimate of row 50, P5-RULE-02). */
  readonly before?: Date;
}

/** Implemented by `sales` (`SalesCommissionableSales`): the commissionable base per request key (D6). */
export interface CommissionableSales {
  base(tx: Tx, requests: readonly CommissionableRequest[]): Promise<ReadonlyMap<string, bigint>>;
}

/** Implemented by `payroll` (`PayrollAssignmentUsage`): which assignments a FINALIZED / PUBLISHED / PAID run uses. */
export interface AssignmentUsage {
  usedIds(tx: Tx, assignmentIds: readonly string[]): Promise<ReadonlySet<string>>;
}

/** Implemented by `payroll` (the `PayrollLock` class): the freeze check of an assignment date (P5-RULE-10). */
export interface PayrollLockPort {
  /** Takes the shared payroll lock; 423 `payroll_finalized` when `date` is on or before the last finalized end. */
  assertOpenFrom(tx: Tx, date: BusinessDate): Promise<void>;
}

/** The one run read by `PublishedCommission`: the final commission of an employee for a calendar month. */
export interface PublishedCommissionQuery {
  readonly employee_id: string;
  readonly month_start: BusinessDate;
  readonly month_end: BusinessDate;
}

export interface PublishedCommissionFigure {
  /** Whole MMK, never negative. */
  readonly commission_amount: bigint;
  readonly entry_id: string;
}

/**
 * Implemented by `payroll` (`PayrollPublishedCommission`, add-commission-estimate design D1): the final figure of the
 * company's MONTHLY run of exactly that calendar month once it is PUBLISHED or PAID and the employee has an entry in it;
 * `null` otherwise (a run in status 0 – 3, no entry, another period).
 */
export interface PublishedCommission {
  find(tx: Tx, query: PublishedCommissionQuery): Promise<PublishedCommissionFigure | null>;
}

export const PAYROLL_LOCK_PORT = Symbol('PAYROLL_LOCK_PORT');
