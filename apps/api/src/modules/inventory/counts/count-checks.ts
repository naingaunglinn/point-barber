import { ErrorCode, StockCountStatus } from '@point/shared';

import { ProblemException } from '../../../common/http/problem.exception.js';
import type { CountRow } from '../repositories/stock-counts.repository.js';

// The checks the count writes share (add-stock-counts design D4 · D11): the answer for a count that is not in the
// state a write needs, and the 404 of a count that vanished.

export const notFound = (): ProblemException => new ProblemException(ErrorCode.NOT_FOUND, 404);

/** 409 `invalid_transition` with the count's status in `context.status` (never 423). */
export function invalidTransition(row: Pick<CountRow, 'status'>): ProblemException {
  return new ProblemException(ErrorCode.INVALID_TRANSITION, 409, {
    context: { status: row.status },
  });
}

/** Entry and add need an IN_PROGRESS count (P6-RULE-12): a POSTED or CANCELLED one is 409. */
export function assertInProgress(row: Pick<CountRow, 'status'>): void {
  if (row.status !== StockCountStatus.IN_PROGRESS) throw invalidTransition(row);
}
