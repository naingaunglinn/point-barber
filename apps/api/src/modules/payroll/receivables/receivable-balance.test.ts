import { EmployeeReceivableStatus, type Mmk } from '@point/shared';
import { describe, expect, it } from 'vitest';

import { amountDue, receivableBalance } from './receivable-balance.js';

// add-receivables task 2.1 — spec "The balance of a receivable is principal minus repayments minus
// pending deductions" and "The amount due at a payroll run" (P5-RULE-11 · design D3 · RV2 = A, owner
// 20/Nov/2026). Whole MMK as BigInt; table-driven, with values above 2^31 (CG-MONEY-02).

const mmk = (value: bigint) => value as Mmk;
const { CANCELLED, ACTIVE, SETTLED } = EmployeeReceivableStatus;

describe('add-receivables · receivableBalance (task 2.1)', () => {
  it.each([
    ['nothing deducted', 90_000n, 0n, 0n, ACTIVE, 90_000n],
    ['a line pending in a finalized run', 90_000n, 0n, 30_000n, ACTIVE, 60_000n],
    ['repaid', 90_000n, 30_000n, 0n, ACTIVE, 60_000n],
    ['repaid and pending', 90_000n, 20_000n, 30_000n, ACTIVE, 40_000n],
    ['fully pending', 90_000n, 0n, 90_000n, ACTIVE, 0n],
    ['one kyat left', 90_000n, 45_000n, 44_999n, ACTIVE, 1n],
    ['a cancelled receivable owes nothing', 90_000n, 0n, 0n, CANCELLED, 0n],
    ['a cancelled receivable with a stray pending sum', 90_000n, 0n, 30_000n, CANCELLED, 0n],
    ['settled with every row repaid', 90_000n, 90_000n, 0n, SETTLED, 0n],
    [
      'repaid + pending above the principal is 0, not an error',
      90_000n,
      20_000n,
      80_000n,
      ACTIVE,
      0n,
    ],
    ['one kyat above the principal', 90_000n, 90_000n, 1n, ACTIVE, 0n],
    ['above 2^31', 10_000_000_000n, 3_000_000_000n, 2_000_000_000n, ACTIVE, 5_000_000_000n],
    ['the largest wire integer', 9_007_199_254_740_991n, 1n, 0n, ACTIVE, 9_007_199_254_740_990n],
  ])('%s', (_name, principal, repaid, pending, status, expected) => {
    const balance = receivableBalance({
      principal_amount: mmk(principal),
      repaid_amount: mmk(repaid),
      pending_deduction_amount: mmk(pending),
      status,
    });
    expect(balance).toBe(expected);
    expect(typeof balance).toBe('bigint');
  });
});

describe('add-receivables · amountDue (task 2.1)', () => {
  const due = (
    instalment: bigint | null,
    start: string | null,
    balance: bigint,
    periodEnd = '2026-10-31',
  ) =>
    amountDue(
      {
        installment_amount: instalment === null ? null : mmk(instalment),
        repayment_start_date: start,
      },
      mmk(balance),
      periodEnd,
    );

  it.each([
    ['instalment below the balance', 30_000n, null, 90_000n, '2026-10-31', 30_000n],
    ['balance below the instalment', 30_000n, null, 20_000n, '2026-10-31', 20_000n],
    ['balance equal to the instalment', 30_000n, null, 30_000n, '2026-10-31', 30_000n],
    ['no instalment: the whole balance', null, null, 30_000n, '2026-10-31', 30_000n],
    ['start after the period end', 30_000n, '2026-11-01', 90_000n, '2026-10-31', 0n],
    ['start after the period end, no instalment', null, '2026-11-01', 90_000n, '2026-10-31', 0n],
    ['start on the period end', 30_000n, '2026-10-31', 90_000n, '2026-10-31', 30_000n],
    ['start inside a later period', 30_000n, '2026-11-01', 90_000n, '2026-11-30', 30_000n],
    ['start long before', 30_000n, '2025-01-01', 90_000n, '2026-10-31', 30_000n],
    ['balance 0 with an instalment', 30_000n, null, 0n, '2026-10-31', 0n],
    ['balance 0 without an instalment', null, null, 0n, '2026-10-31', 0n],
    ['above 2^31', 5_000_000_000n, null, 9_000_000_000n, '2026-10-31', 5_000_000_000n],
    [
      'above 2^31, balance smaller',
      5_000_000_000n,
      null,
      4_000_000_001n,
      '2026-10-31',
      4_000_000_001n,
    ],
  ])('%s', (_name, instalment, start, balance, periodEnd, expected) => {
    const result = due(instalment, start, balance, periodEnd);
    expect(result).toBe(expected);
    expect(typeof result).toBe('bigint');
  });
});
