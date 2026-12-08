import { PayrollRunStatus } from '@point/shared';
import { describe, expect, it } from 'vitest';

import { runActions } from './payroll-run-actions.js';

// add-payroll-runs task 2.5 — the `actions` of "Run detail carries totals…" (AD-PERM-02).
const ADMIN = { update: true, delete: true };
const VIEWER = { update: false, delete: false };
const NONE = {
  calculate: false,
  finalize: false,
  publish: false,
  mark_paid: false,
  reopen: false,
  cancel: false,
};

describe('runActions', () => {
  it.each([PayrollRunStatus.DRAFT, PayrollRunStatus.CALCULATED])(
    'status %i for the Admin: calculate and cancel, nothing else',
    (status) => {
      expect(runActions(status, ADMIN)).toStrictEqual({ ...NONE, calculate: true, cancel: true });
    },
  );

  it('a holder of payroll.view only has every action false', () => {
    expect(runActions(PayrollRunStatus.DRAFT, VIEWER)).toStrictEqual(NONE);
  });

  it('each code opens its own action', () => {
    expect(runActions(PayrollRunStatus.DRAFT, { update: true, delete: false })).toStrictEqual({
      ...NONE,
      calculate: true,
    });
    expect(runActions(PayrollRunStatus.DRAFT, { update: false, delete: true })).toStrictEqual({
      ...NONE,
      cancel: true,
    });
  });

  it.each([
    PayrollRunStatus.CANCELLED,
    PayrollRunStatus.FINALIZED,
    PayrollRunStatus.PUBLISHED,
    PayrollRunStatus.PAID,
  ])('status %i has every action false, even for the Admin', (status) => {
    expect(runActions(status, ADMIN)).toStrictEqual(NONE);
  });
});
