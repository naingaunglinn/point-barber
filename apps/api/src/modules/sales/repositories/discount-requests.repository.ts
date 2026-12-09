import { Injectable } from '@nestjs/common';
import { DiscountRequestStatus, ErrorCode } from '@point/shared';

import { isDiscountRequestPending } from '../../../common/database/errors.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';

// The discount requests (Part 4 `discount_requests` — the sales module owns the table; this is the only
// file that reads or writes it — add-discount-requests D1). A request is never deleted (D-DAT-05): a
// withdrawal is `status` 0, a decision is `status` 2 or 3 with its decider and time. The DB checks
// (`discount_requests_value_chk`, `_reason_chk`, `_decision_chk`) and the partial unique index
// `discount_requests_one_pending` are the last word.

export interface DiscountRequestRow {
  readonly id: string;
  readonly sale_id: string;
  readonly requested_by_user_id: string;
  readonly requested_at: Date;
  readonly discount_type: number;
  readonly discount_percent: number | null;
  readonly discount_amount: bigint | null;
  readonly reason: string;
  readonly status: number;
  readonly decided_by_user_id: string | null;
  readonly decided_at: Date | null;
  readonly decision_note: string | null;
  readonly created_at: Date;
  readonly updated_at: Date;
}

export interface NewDiscountRequest {
  readonly id: string;
  readonly sale_id: string;
  readonly requested_by_user_id: string;
  readonly requested_at: Date;
  readonly discount_type: number;
  readonly discount_percent: number | null;
  readonly discount_amount: bigint | null;
  readonly reason: string;
}

export interface DiscountDecisionPatch {
  /** APPROVED (2) or REJECTED (3). */
  readonly status: number;
  readonly decided_by_user_id: string;
  readonly decided_at: Date;
  readonly decision_note: string | null;
}

const ROW = {
  id: true,
  sale_id: true,
  requested_by_user_id: true,
  requested_at: true,
  discount_type: true,
  discount_percent: true,
  discount_amount: true,
  reason: true,
  status: true,
  decided_by_user_id: true,
  decided_at: true,
  decision_note: true,
  created_at: true,
  updated_at: true,
} as const;

@Injectable()
export class DiscountRequestsRepository {
  /** Inserts a PENDING request; a second PENDING one for the sale → 409 `discount_request_pending`. */
  async insert(tx: Tx, request: NewDiscountRequest): Promise<DiscountRequestRow> {
    try {
      return await tx.discount_requests.create({
        data: {
          ...request,
          status: DiscountRequestStatus.PENDING,
          created_at: request.requested_at,
          updated_at: request.requested_at,
        },
        select: ROW,
      });
    } catch (error) {
      if (isDiscountRequestPending(error)) {
        throw new ProblemException(ErrorCode.DISCOUNT_REQUEST_PENDING, 409);
      }
      throw error;
    }
  }

  findById(db: Tx, id: string): Promise<DiscountRequestRow | null> {
    return db.discount_requests.findUnique({ where: { id }, select: ROW });
  }

  /** The request row locked FOR UPDATE until commit (D3); null when there is none. */
  /**
   * PENDING requests of the sales at `branchIds` (add-dashboards C3 · P8.DSH.02 / 04): `exceptUserId` leaves out the
   * caller's own requests (the approval count, owner C11), `requestedBy` keeps only them (*My day*).
   */
  countPending(
    db: Tx,
    filter: {
      readonly branchIds?: readonly string[];
      readonly exceptUserId?: string | undefined;
      readonly requestedBy?: string | undefined;
    },
  ): Promise<number> {
    return db.discount_requests.count({
      where: {
        status: DiscountRequestStatus.PENDING,
        ...(filter.branchIds === undefined
          ? {}
          : {
              sales_discount_requests_sale_idTosales: { branch_id: { in: [...filter.branchIds] } },
            }),
        ...(filter.exceptUserId === undefined
          ? {}
          : { requested_by_user_id: { not: filter.exceptUserId } }),
        ...(filter.requestedBy === undefined ? {} : { requested_by_user_id: filter.requestedBy }),
      },
    });
  }

  async lockById(tx: Tx, id: string): Promise<DiscountRequestRow | null> {
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM discount_requests WHERE id = ${id}::uuid FOR UPDATE`;
    return locked.length === 0 ? null : this.findById(tx, id);
  }

  /** The PENDING request of a sale, locked FOR UPDATE (FINISH step 8, Incomplete — D3); null if none. */
  async lockPendingOfSale(tx: Tx, saleId: string): Promise<DiscountRequestRow | null> {
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM discount_requests
      WHERE sale_id = ${saleId}::uuid AND status = ${DiscountRequestStatus.PENDING}
      FOR UPDATE`;
    const [row] = locked;
    return row === undefined ? null : this.findById(tx, row.id);
  }

  /**
   * The request that holds the sale's one source: the PENDING one, or the one `sales.discount_request_id`
   * points at (an approval still applied). Null when neither exists.
   */
  async pendingOrAppliedOfSale(db: Tx, saleId: string): Promise<DiscountRequestRow | null> {
    const pending = await db.discount_requests.findFirst({
      where: { sale_id: saleId, status: DiscountRequestStatus.PENDING },
      select: ROW,
    });
    if (pending !== null) return pending;
    return db.discount_requests.findFirst({
      where: { sales_sales_discount_request_idTodiscount_requests: { some: { id: saleId } } },
      select: ROW,
    });
  }

  /** Approve (2) or reject (3): the decision columns together, as `discount_requests_decision_chk` needs. */
  async setDecision(tx: Tx, id: string, patch: DiscountDecisionPatch): Promise<DiscountRequestRow> {
    return tx.discount_requests.update({
      where: { id },
      data: {
        status: patch.status,
        decided_by_user_id: patch.decided_by_user_id,
        decided_at: patch.decided_at,
        decision_note: patch.decision_note,
        updated_at: patch.decided_at,
      },
      select: ROW,
    });
  }

  /** A PENDING request withdrawn: status 0, no decision columns (D-DAT-05 — the row stays). */
  async setCancelled(tx: Tx, id: string, at: Date): Promise<DiscountRequestRow> {
    return tx.discount_requests.update({
      where: { id },
      data: { status: DiscountRequestStatus.CANCELLED, updated_at: at },
      select: ROW,
    });
  }
}
