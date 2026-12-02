import { Injectable } from '@nestjs/common';
import {
  ErrorCode,
  type FieldError,
  FieldIssueCode,
  StockTransferStatus,
  type TransferItemInput,
  isZawgyi,
  todayMmt,
} from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { Assignments } from '../../people/index.js';
import { type TransferRow, TransfersRepository } from '../repositories/transfers.repository.js';

// The checks the transfer writes share (add-stock-transfers design D2 · D4 · D5): the state of the locked row, the
// stale token, Zawgyi text, the receiver and the lines. Each throws the problem the spec names and writes nothing.

/** `correction_path` of a SENT transfer (P6.TRF.05 – 09 · F-P6-06): stock already left, so the receiving side corrects it. */
export const CORRECTION_PATH = 'receive_zero_with_reason';

/** 409 `invalid_transition` with `context.status` (and `correction_path` for SENT) — never 423. */
export function invalidTransition(row: Pick<TransferRow, 'status'>): ProblemException {
  return new ProblemException(ErrorCode.INVALID_TRANSITION, 409, {
    context: {
      status: row.status,
      ...(row.status === StockTransferStatus.SENT ? { correction_path: CORRECTION_PATH } : {}),
    },
  });
}

/** A header edit, a line replace and a cancel need a DRAFT (P6-RULE-09). */
export function assertDraft(row: TransferRow): void {
  if (row.status !== StockTransferStatus.DRAFT) throw invalidTransition(row);
}

/** The stale check (API-IDEM-04): the echoed `updated_at` against the locked row, to the millisecond. */
export function assertFresh(stored: Date, expected: string): void {
  if (stored.getTime() !== new Date(expected).getTime()) {
    throw new ProblemException(ErrorCode.CONFLICT, 409);
  }
}

/** Zawgyi text is refused with one `errors[]` item per member (API-SHAPE-05 · AD-L10N-07). */
export function assertNoZawgyi(members: Readonly<Record<string, string | null | undefined>>): void {
  const errors: FieldError[] = Object.entries(members).flatMap(([field, value]) =>
    typeof value === 'string' && isZawgyi(value) ? [{ field, code: ErrorCode.ZAWGYI_TEXT }] : [],
  );
  if (errors.length > 0) throw new ProblemException(ErrorCode.ZAWGYI_TEXT, 400, { errors });
}

const notFound = () => new ProblemException(ErrorCode.NOT_FOUND, 404);

@Injectable()
export class TransferChecks {
  constructor(
    private readonly repository: TransfersRepository,
    private readonly assignments: Assignments,
    private readonly clock: Clock,
  ) {}

  /** The branches exist (unknown → 404 — proposal reading 6). */
  async branches(db: Tx, ids: readonly string[]): Promise<void> {
    if (!(await this.repository.branchesExist(db, ids))) throw notFound();
  }

  /** `ReceiverCheck.assert` (D4): an ACTIVE employee assigned to the receiving branch today, else 422. */
  async receiver(db: Tx, employeeId: string, branchId: string): Promise<void> {
    if ((await this.repository.userOfEmployee(db, employeeId)) === null) throw notFound();
    const at = await this.assignments.isActiveAndAssigned(db, {
      employee_id: employeeId,
      branch_id: branchId,
      date: todayMmt(this.clock.now()),
    });
    if (!at) throw new ProblemException(ErrorCode.RECEIVER_NOT_AT_BRANCH, 422);
  }

  /**
   * D5 lines: one line per product (409 `duplicate_line`), every product exists (404) and is not archived (422);
   * an INACTIVE product is accepted. An `id` must belong to `ownIds` (400 on `items[n].id`).
   */
  async lines(
    db: Tx,
    items: readonly TransferItemInput[],
    ownIds: ReadonlySet<string> = new Set(),
  ): Promise<void> {
    const errors: FieldError[] = items.flatMap((item, index) =>
      typeof item.id === 'string' && !ownIds.has(item.id)
        ? [{ field: `items[${index}].id`, code: FieldIssueCode.INVALID_VALUE }]
        : [],
    );
    if (errors.length > 0) throw new ProblemException(ErrorCode.VALIDATION, 400, { errors });
    const seen = new Set<string>();
    for (const item of items) {
      if (seen.has(item.product_id)) {
        throw new ProblemException(ErrorCode.DUPLICATE_LINE, 409, {
          context: { product_id: item.product_id },
        });
      }
      seen.add(item.product_id);
    }
    const products = new Map(
      (await this.repository.products(db, [...seen])).map((product) => [product.id, product]),
    );
    for (const item of items) {
      const product = products.get(item.product_id);
      if (product === undefined) throw notFound();
      if (product.archived_at !== null) throw new ProblemException(ErrorCode.PRODUCT_ARCHIVED, 422);
    }
  }
}
