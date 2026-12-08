import { ErrorCode, PayrollRunStatus } from '@point/shared';
import { describe, expect, it } from 'vitest';

import { ProblemException } from '../../../common/http/problem.exception.js';
import { CALCULATE_STATUSES, assertReviewable } from './payroll-run-guard.js';

// add-payroll-runs task 2.7 — "Review writes need status 2; a locked run answers 423" (P5-RULE-05 ·
// API-PERM-05): the table over status 0 – 5, for a review write and for Calculate.
const FINALIZED_AT = new Date('2026-10-05T11:00:00+06:30');
const run = (status: number) => ({
  status,
  finalized_at: status >= PayrollRunStatus.FINALIZED ? FINALIZED_AT : null,
  finalized_by_user_id: status >= PayrollRunStatus.FINALIZED ? 'user-1' : null,
});
const names = (): Promise<string> => Promise.resolve('U Kyaw Zin');

const outcome = async (status: number, allowed?: readonly number[]) => {
  try {
    await assertReviewable(run(status), names, allowed);
    return 'pass';
  } catch (error) {
    if (!(error instanceof ProblemException)) throw error;
    return [error.status, error.code, error.options.context];
  }
};

describe('assertReviewable — a review write', () => {
  it.each([
    [0, [409, ErrorCode.INVALID_TRANSITION, { status: 0 }]],
    [1, [409, ErrorCode.INVALID_TRANSITION, { status: 1 }]],
    [2, 'pass'],
    [3, [423, ErrorCode.LOCKED, lockedContext()]],
    [4, [423, ErrorCode.LOCKED, lockedContext()]],
    [5, [423, ErrorCode.LOCKED, lockedContext()]],
  ])('status %i', async (status, expected) => {
    expect(await outcome(status)).toStrictEqual(expected);
  });
});

describe('assertReviewable — Calculate', () => {
  it.each([
    [0, [409, ErrorCode.INVALID_TRANSITION, { status: 0 }]],
    [1, 'pass'],
    [2, 'pass'],
    [3, [423, ErrorCode.LOCKED, lockedContext()]],
    [5, [423, ErrorCode.LOCKED, lockedContext()]],
  ])('status %i', async (status, expected) => {
    expect(await outcome(status, CALCULATE_STATUSES)).toStrictEqual(expected);
  });
});

function lockedContext() {
  return {
    locked_by: 'U Kyaw Zin',
    locked_at: '2026-10-05T11:00:00+06:30',
    correction_path: 'reopen',
  };
}
