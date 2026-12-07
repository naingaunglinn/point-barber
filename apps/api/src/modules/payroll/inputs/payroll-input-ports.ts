import type { BusinessDate, LeaveStatus } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';

// The ports `payroll` declares and other modules implement (add-payroll-runs design D1 · ADR-001 rule 1 ·
// CG-ARCH-01 · CG-ARCH-04): `payroll` imports none of `sales`, `scheduling` or `cash-closing`; each registers
// its implementation at start-up in `PayrollInputRegistry`. Money is a `bigint` of whole MMK; dates are
// Myanmar business dates; instants are `Date`. Every read is one set-based statement (CG-DB-09).

export interface InputRange {
  readonly from: BusinessDate;
  readonly to: BusinessDate;
}

/** A key-ordered page request: `cursor` is the last key of the previous page (null for the first). */
export interface InputPage extends InputRange {
  readonly cursor: string | null;
  readonly limit: number;
}

export interface Paged<T> {
  readonly rows: readonly T[];
  /** The key to pass as the next `cursor`; null on the last page. */
  readonly next: string | null;
}

/** A FINISHED SERVICE sale line with its effective performer (design D1). */
export interface SaleServiceLine {
  readonly sale_item_id: string;
  readonly employee_id: string;
  readonly branch_id: string;
  readonly business_date: BusinessDate;
  readonly line_total_amount: bigint;
  /** What was refunded on the line, recorded up to the `cutoff` of the call. */
  readonly refunded_amount: bigint;
  readonly description: string;
}

/** A refund item: the REVERSAL candidates and the `refunds` fingerprint group. */
export interface RefundItemRow {
  readonly refund_item_id: string;
  readonly refund_id: string;
  readonly sale_item_id: string;
  readonly refunded_at: Date;
  readonly business_date: BusinessDate;
  readonly amount: bigint;
  /** The service description of the refunded sale line — the label of a REVERSAL (D-COM-04). */
  readonly description: string;
}

/** Implemented by `sales`. */
export interface SalesInputs {
  serviceLines(tx: Tx, page: InputPage & { cutoff: Date }): Promise<Paged<SaleServiceLine>>;
  refundItems(tx: Tx, page: InputPage & { recorded_after?: Date }): Promise<Paged<RefundItemRow>>;
}

/** A LATE, EARLY_LEAVE or ABSENT exception with status 1 or 3 (coordinates are never selected, CG-SEC-07). */
export interface AttendanceExceptionRow {
  readonly id: string;
  readonly employee_id: string;
  readonly branch_id: string;
  readonly business_date: BusinessDate;
  /** 1 LATE, 2 EARLY_LEAVE, 3 ABSENT. */
  readonly type: number;
  readonly minutes: number | null;
  readonly schedule_shift_id: string | null;
  readonly status: number;
  readonly leave_id: string | null;
  readonly updated_at: Date;
}

/** A non-voided attendance record. */
export interface AttendanceRecordRow {
  readonly id: string;
  readonly employee_id: string;
  readonly branch_id: string;
  readonly business_date: BusinessDate;
  readonly clock_in_at: Date;
  readonly clock_out_at: Date | null;
  readonly updated_at: Date;
}

/** Implemented by `scheduling/attendance`. */
export interface AttendanceInputs {
  exceptions(tx: Tx, range: InputRange): Promise<readonly AttendanceExceptionRow[]>;
  records(tx: Tx, range: InputRange): Promise<readonly AttendanceRecordRow[]>;
}

/** An active (non-archived) shift. */
export interface ShiftRow {
  readonly id: string;
  readonly employee_id: string;
  readonly branch_id: string;
  readonly business_date: BusinessDate;
  readonly starts_at: Date;
  readonly ends_at: Date;
  readonly updated_at: Date;
}

/** Implemented by `scheduling`. */
export interface ScheduleInputs {
  shifts(tx: Tx, range: InputRange): Promise<readonly ShiftRow[]>;
}

/** A PENDING or APPROVED leave overlapping the period. */
export interface LeaveRow {
  readonly id: string;
  readonly employee_id: string;
  readonly start_date: BusinessDate;
  readonly end_date: BusinessDate;
  /** `leaves.day_portion`: 1 FULL, 2 MORNING, 3 AFTERNOON. */
  readonly day_portion: 1 | 2 | 3;
  readonly status: typeof LeaveStatus.PENDING | typeof LeaveStatus.APPROVED;
  /** `leave_types.is_paid` of the leave's type. */
  readonly is_paid: boolean;
  readonly updated_at: Date;
}

/** Implemented by `scheduling/leave`. */
export interface LeaveInputs {
  leaves(tx: Tx, range: InputRange): Promise<readonly LeaveRow[]>;
}

/** Days without a CLOSED daily closing, per branch — Part 7 P7-RULE-03. */
export interface OpenClosingDays {
  readonly branch_id: string;
  readonly dates: readonly BusinessDate[];
}

/** Declared here, implemented and registered by `cash-closing` (row 44). Optional until then. */
export interface ClosingGate {
  openDays(tx: Tx, range: InputRange): Promise<readonly OpenClosingDays[]>;
}
