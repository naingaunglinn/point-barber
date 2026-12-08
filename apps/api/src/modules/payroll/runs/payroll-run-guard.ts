import { ErrorCode, PayrollRunStatus, toMmtIso } from '@point/shared';

import { ProblemException } from '../../../common/http/problem.exception.js';

// The status guard of Calculate and every review write (P5-RULE-05 · API-PERM-05 · D-PAYR-06). The caller has
// the run row locked; the status it passes was read under that lock (lock-order requirement).

/** What the guard reads of a run. */
export interface GuardedRun {
  readonly status: number;
  readonly finalized_at: Date | null;
  readonly finalized_by_user_id: string | null;
}

/** A review write needs a CALCULATED run. */
export const REVIEW_STATUSES: readonly number[] = [PayrollRunStatus.CALCULATED];
/** Calculate takes a DRAFT or a CALCULATED run. */
export const CALCULATE_STATUSES: readonly number[] = [
  PayrollRunStatus.DRAFT,
  PayrollRunStatus.CALCULATED,
];

const FROZEN: readonly number[] = [
  PayrollRunStatus.FINALIZED,
  PayrollRunStatus.PUBLISHED,
  PayrollRunStatus.PAID,
];

/**
 * Passes when the status is in `allowed`; status 3, 4 or 5 → 423 `locked` with the finalizer's name, the
 * finalize instant and `correction_path` `reopen`; any other status → 409 `invalid_transition { status }`.
 * `nameOf` reads the display name of the finalizer, and is called only for a frozen run.
 */
export async function assertReviewable(
  run: GuardedRun,
  nameOf: (userId: string) => Promise<string>,
  allowed: readonly number[] = REVIEW_STATUSES,
): Promise<void> {
  if (allowed.includes(run.status)) return;
  if (FROZEN.includes(run.status)) {
    throw new ProblemException(ErrorCode.LOCKED, 423, {
      context: {
        locked_by:
          run.finalized_by_user_id === null ? null : await nameOf(run.finalized_by_user_id),
        locked_at: run.finalized_at === null ? null : toMmtIso(run.finalized_at),
        correction_path: 'reopen',
      },
    });
  }
  throw new ProblemException(ErrorCode.INVALID_TRANSITION, 409, {
    context: { status: run.status },
  });
}
