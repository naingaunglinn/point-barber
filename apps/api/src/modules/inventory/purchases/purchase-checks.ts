import { Injectable } from '@nestjs/common';
import {
  ErrorCode,
  type FieldError,
  FieldIssueCode,
  ProductStatus,
  type PurchaseItemInput,
  PurchaseStatus,
  SupplierStatus,
  isZawgyi,
} from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { type PurchaseRow, PurchasesRepository } from '../repositories/purchases.repository.js';

// The checks the purchase writes share (add-purchases design D2 · D5 · D7): the state of the locked row, the
// stale token, Zawgyi text, the supplier, the date and the lines. Each throws the problem the spec names and
// writes nothing.

/** `correction_path` of a POSTED purchase (P6.PUR.04 – 08 · owner D3): stock and money are corrected elsewhere. */
export const CORRECTION_PATH = 'stock_adjustment_and_expense';

/** 409 `invalid_transition` with `context.status` (and `correction_path` for POSTED) — never 423. */
export function invalidTransition(row: Pick<PurchaseRow, 'status'>): ProblemException {
  return new ProblemException(ErrorCode.INVALID_TRANSITION, 409, {
    context: {
      status: row.status,
      ...(row.status === PurchaseStatus.POSTED ? { correction_path: CORRECTION_PATH } : {}),
    },
  });
}

/** A header edit, a line replace and a send to admin need a DRAFT (P6-RULE-08). */
export function assertDraft(row: PurchaseRow): void {
  if (row.status !== PurchaseStatus.DRAFT) throw invalidTransition(row);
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
export class PurchaseChecks {
  constructor(
    private readonly repository: PurchasesRepository,
    private readonly clock: Clock,
  ) {}

  /** D5: an unknown supplier is 404; an INACTIVE (status 0) or archived one is 422 `supplier_inactive`. */
  async supplier(db: Tx, id: string): Promise<void> {
    const row = await this.repository.supplier(db, id);
    if (row === null) throw notFound();
    if (row.status === SupplierStatus.INACTIVE || row.archived_at !== null) {
      throw new ProblemException(ErrorCode.SUPPLIER_INACTIVE, 422);
    }
  }

  /** `purchased_at` is never later than now (P6-RULE-08): 422 `date_in_future`. */
  date(purchasedAt: Date): void {
    if (purchasedAt.getTime() > this.clock.now().getTime()) {
      throw new ProblemException(ErrorCode.DATE_IN_FUTURE, 422);
    }
  }

  /**
   * D5 lines (`LineRules.check`): a body `id` must be a line of this purchase (400 `validation` at `items[n].id`);
   * a product twice at one branch is 409 `duplicate_line { branch_id, product_id }`; an unknown product or branch
   * is 404; an archived product is 422 `product_archived`, an INACTIVE one 422 `product_inactive` (reading 1).
   */
  async lines(
    db: Tx,
    items: readonly PurchaseItemInput[],
    ownIds: ReadonlySet<string> = new Set(),
  ): Promise<void> {
    const errors: FieldError[] = items.flatMap((item, index) =>
      item.id !== undefined && item.id !== null && !ownIds.has(item.id)
        ? [{ field: `items[${index}].id`, code: FieldIssueCode.INVALID_VALUE }]
        : [],
    );
    if (errors.length > 0) throw new ProblemException(ErrorCode.VALIDATION, 400, { errors });
    const seen = new Set<string>();
    for (const item of items) {
      const key = `${item.branch_id}:${item.product_id}`;
      if (seen.has(key)) {
        throw new ProblemException(ErrorCode.DUPLICATE_LINE, 409, {
          context: { branch_id: item.branch_id, product_id: item.product_id },
        });
      }
      seen.add(key);
    }
    if (
      !(await this.repository.branchesExist(
        db,
        items.map((item) => item.branch_id),
      ))
    ) {
      throw notFound();
    }
    await this.products(
      db,
      items.map((item) => item.product_id),
    );
  }

  /** The products exist, are not archived and are ACTIVE — on a line write and again at post (D7 step 3). */
  async products(db: Tx, ids: readonly string[]): Promise<void> {
    const products = new Map(
      (await this.repository.products(db, ids)).map((product) => [product.id, product]),
    );
    for (const id of ids) {
      const product = products.get(id);
      if (product === undefined) throw notFound();
      if (product.archived_at !== null) throw new ProblemException(ErrorCode.PRODUCT_ARCHIVED, 422);
      if (product.status === ProductStatus.INACTIVE)
        throw new ProblemException(ErrorCode.PRODUCT_INACTIVE, 422);
    }
  }
}
