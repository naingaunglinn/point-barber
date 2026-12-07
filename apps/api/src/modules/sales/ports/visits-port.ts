import { ProxyReason } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';

// The port `VisitsPort` (add-walkin-visit-checkout design D1): FINISH lives in `sales` and must lock
// and finish the visit, and a line needs the visit's performer and date; `delivery` owns visits and
// imports `sales`. So `sales` declares this port and `delivery` implements and registers it — the
// same pattern as booking's CustomerActivity — and there is no import cycle.

export interface VisitForSale {
  readonly id: string;
  readonly branch_id: string;
  readonly status: number;
  readonly performed_by_employee_id: string;
  readonly started_by_user_id: string;
  /** 1 PHONE_UNAVAILABLE, 2 OTHER, null = recorded by the performer (D-VIS-04 / 12). */
  readonly proxy_reason: number | null;
  /** The booking the visit started from (add-booking-visit-start), null for a walk-in. */
  readonly booking_id: string | null;
  /** The Myanmar calendar date of the visit (D-PLT-15). */
  readonly business_date: string;
  readonly location_type: number;
  /** A late entry (D-VIS-13): its writes take the entered times (add-late-entry design D4). */
  readonly is_late_entry: boolean;
  readonly started_at: Date;
  readonly completed_at: Date | null;
}

/**
 * The recorder of a visit with `proxy_reason` 1 PHONE_UNAVAILABLE (D-VIS-06 / 12 · P4-RULE-03 · design
 * D4): a checkout actor and the default collector of that visit only. The one predicate `delivery` and
 * `sales` share; it lives here because `delivery` imports `sales`, never the other way (ADR-001 rule 1).
 */
export const isPhoneUnavailableRecorder = (
  visit: Pick<VisitForSale, 'proxy_reason' | 'started_by_user_id'>,
  callerUserId: string,
): boolean =>
  visit.proxy_reason === ProxyReason.PHONE_UNAVAILABLE && visit.started_by_user_id === callerUserId;

export interface VisitsPort {
  read(db: Tx, visitId: string): Promise<VisitForSale | null>;
  /** The visits of the ids that exist, in no order (add-customer-management design D1 / D6 / D10). */
  readMany(db: Tx, visitIds: readonly string[]): Promise<VisitForSale[]>;
  lockForUpdate(tx: Tx, visitId: string): Promise<VisitForSale>;
  /**
   * `recordedAt` = now; earlier than `finishedAt` never, later for a late entry. `by` is the sale and the
   * caller: delivery collects `visit.finished` with them (add-realtime-gateway design D9).
   */
  markFinished(
    tx: Tx,
    visitId: string,
    finishedAt: Date,
    recordedAt: Date,
    by: { readonly sale_id: string; readonly user_id: string },
  ): Promise<void>;
}
