import { ExpenseSource, ExpenseStatus } from '@point/shared';
import { describe, expect, it } from 'vitest';

import {
  correctionPathOf,
  decide,
  deletable,
  editable,
  initialStatus,
  previousMonthWarning,
  purchaseDescription,
  type PolicyGrants,
  type PolicyRow,
} from './approval-policy.js';

// add-expenses-incomes task 2.1 — the approval policy of design D5 (D-FIN-03 · owner E4 · P7-RULE-15 / 16).
const MA_HNIN = 'u-ma-hnin';
const KO_MIN = 'u-ko-min';
const U_KYAW_ZIN = 'u-kyaw-zin';
const APPROVED_AT = new Date('2026-10-05T11:20:00+06:30');

const grants = (company: readonly string[] = []): PolicyGrants => ({
  isCompany: (code) => company.includes(code),
});

const row = (change: Partial<PolicyRow> = {}): PolicyRow => ({
  source: ExpenseSource.MANUAL,
  status: ExpenseStatus.PENDING,
  requested_by_user_id: MA_HNIN,
  approved_by_user_id: null,
  approved_at: null,
  deleted_at: null,
  ...change,
});

const approvedBy = (change: Partial<PolicyRow> = {}): PolicyRow =>
  row({
    status: ExpenseStatus.APPROVED,
    approved_by_user_id: KO_MIN,
    approved_at: APPROVED_AT,
    ...change,
  });

describe('initialStatus — approved at once only for a company-scope approver (owner E4)', () => {
  it('a company-scope approver → APPROVED (2)', () => {
    expect(initialStatus(grants(['expense.approve']), 'expense.approve')).toBe(2);
    expect(initialStatus(grants(['income.approve']), 'income.approve')).toBe(2);
  });

  it('a branch-scope approver is not company scope → PENDING (1)', () => {
    expect(initialStatus(grants(), 'expense.approve')).toBe(1);
  });

  it('no approve code → PENDING (1); the other ledger’s code does not count', () => {
    expect(initialStatus(grants(), 'income.approve')).toBe(1);
    expect(initialStatus(grants(['income.approve']), 'expense.approve')).toBe(1);
  });
});

describe('decide — self, deleted, already, not pending, in this order', () => {
  it.each(['approve', 'reject'] as const)(
    '%s of one’s own row → self_approval, whatever its state',
    (action) => {
      for (const status of [1, 2, 3]) {
        expect(decide(row({ status, requested_by_user_id: KO_MIN }), KO_MIN, action)).toStrictEqual(
          {
            kind: 'self_approval',
          },
        );
      }
      expect(
        decide(row({ requested_by_user_id: KO_MIN, deleted_at: APPROVED_AT }), KO_MIN, action),
      ).toStrictEqual({ kind: 'self_approval' });
    },
  );

  it('the Admin’s own auto-approved row cannot be approved by the Admin', () => {
    const own = approvedBy({ requested_by_user_id: U_KYAW_ZIN, approved_by_user_id: U_KYAW_ZIN });
    expect(decide(own, U_KYAW_ZIN, 'approve')).toStrictEqual({ kind: 'self_approval' });
  });

  it('a PENDING row of someone else is applied', () => {
    expect(decide(row(), KO_MIN, 'approve')).toStrictEqual({ kind: 'apply' });
    expect(decide(row(), KO_MIN, 'reject')).toStrictEqual({ kind: 'apply' });
  });

  it.each([
    ['approve', ExpenseStatus.PENDING],
    ['reject', ExpenseStatus.PENDING],
    ['approve', ExpenseStatus.APPROVED],
    ['reject', ExpenseStatus.APPROVED],
    ['approve', ExpenseStatus.REJECTED],
    ['reject', ExpenseStatus.REJECTED],
  ] as const)(
    'a deleted %s of a status %s row → invalid_transition with its status',
    (action, status) => {
      expect(decide(row({ status, deleted_at: APPROVED_AT }), KO_MIN, action)).toStrictEqual({
        kind: 'invalid_transition',
        status,
      });
    },
  );

  it('a repeat in the target state is a no-op', () => {
    expect(decide(approvedBy(), U_KYAW_ZIN, 'approve')).toStrictEqual({ kind: 'noop' });
    expect(decide(row({ status: ExpenseStatus.REJECTED }), KO_MIN, 'reject')).toStrictEqual({
      kind: 'noop',
    });
  });

  it('the other way round is refused: approve a REJECTED row, reject an APPROVED one', () => {
    expect(decide(row({ status: ExpenseStatus.REJECTED }), KO_MIN, 'approve')).toStrictEqual({
      kind: 'invalid_transition',
      status: 3,
    });
    expect(decide(approvedBy(), U_KYAW_ZIN, 'reject')).toStrictEqual({
      kind: 'invalid_transition',
      status: 2,
    });
  });

  it('a purchase row (APPROVED by DB check) is a no-op to approve and 409 to reject', () => {
    const purchase = approvedBy({
      source: ExpenseSource.PURCHASE,
      requested_by_user_id: U_KYAW_ZIN,
    });
    expect(decide(purchase, KO_MIN, 'approve')).toStrictEqual({ kind: 'noop' });
    expect(decide(purchase, KO_MIN, 'reject')).toStrictEqual({
      kind: 'invalid_transition',
      status: 2,
    });
  });
});

describe('editable — PENDING manual only; APPROVED is locked with its path', () => {
  it('a PENDING manual row is editable', () => {
    expect(editable(row())).toStrictEqual({ kind: 'ok' });
  });

  it('an APPROVED manual row is locked: locked_by the approver, locked_at approved_at, delete_and_recreate', () => {
    expect(editable(approvedBy())).toStrictEqual({
      kind: 'locked',
      locked_by_user_id: KO_MIN,
      locked_at: APPROVED_AT,
      correction_path: 'delete_and_recreate',
    });
  });

  it.each([
    [ExpenseSource.MANUAL, 'delete_and_recreate'],
    [ExpenseSource.CASH_OUT, 'cancel_cash_out'],
    [ExpenseSource.PAYROLL, 'payroll_reopen'],
    [ExpenseSource.PURCHASE, 'delete_and_recreate'],
    [ExpenseSource.MUST_RETURN_AUTO, 'cash_return'],
    [ExpenseSource.CASH_RETURN_REVERSAL, 'cancel_cash_return'],
  ] as const)('source %s locked → correction_path %s', (source, path) => {
    expect(correctionPathOf(source)).toBe(path);
    expect(editable(approvedBy({ source }))).toMatchObject({
      kind: 'locked',
      correction_path: path,
    });
  });

  it('a REJECTED row and a deleted row are final (409), a deleted APPROVED row too', () => {
    expect(editable(row({ status: ExpenseStatus.REJECTED }))).toStrictEqual({
      kind: 'invalid_transition',
      status: 3,
    });
    expect(editable(row({ deleted_at: APPROVED_AT }))).toStrictEqual({
      kind: 'invalid_transition',
      status: 1,
    });
    expect(editable(approvedBy({ deleted_at: APPROVED_AT }))).toStrictEqual({
      kind: 'invalid_transition',
      status: 2,
    });
  });

  it('a row with no source (an income) is manual', () => {
    const { source: _source, ...income } = row();
    expect(editable(income)).toStrictEqual({ kind: 'ok' });
    expect(
      editable({ ...income, status: 2, approved_by_user_id: KO_MIN, approved_at: APPROVED_AT }),
    ).toMatchObject({
      kind: 'locked',
      correction_path: 'delete_and_recreate',
    });
  });
});

describe('deletable — manual rows, a purchase row at company scope, the rest locked', () => {
  it('a manual row is deletable in any status (who may is the guard’s rule)', () => {
    for (const status of [1, 2, 3]) {
      expect(deletable(row({ status }), grants())).toStrictEqual({ kind: 'ok' });
    }
  });

  it('a purchase row: company-scope expense.delete → ok; branch scope → company_scope_required', () => {
    const purchase = approvedBy({ source: ExpenseSource.PURCHASE });
    expect(deletable(purchase, grants(['expense.delete']))).toStrictEqual({ kind: 'ok' });
    expect(deletable(purchase, grants())).toStrictEqual({ kind: 'company_scope_required' });
  });

  it.each([
    [ExpenseSource.CASH_OUT, 'cancel_cash_out'],
    [ExpenseSource.PAYROLL, 'payroll_reopen'],
    [ExpenseSource.MUST_RETURN_AUTO, 'cash_return'],
    [ExpenseSource.CASH_RETURN_REVERSAL, 'cancel_cash_return'],
  ] as const)('source %s → locked with %s, even for a company-scope deleter', (source, path) => {
    expect(deletable(approvedBy({ source }), grants(['expense.delete']))).toMatchObject({
      kind: 'locked',
      correction_path: path,
    });
  });
});

describe('previousMonthWarning — the month of the P&L (Myanmar dates)', () => {
  const today = '2026-10-05';

  it('30/Sep warns with the date', () => {
    expect(previousMonthWarning('2026-09-30', today)).toStrictEqual({
      code: 'previous_month_pnl',
      params: { date: '2026-09-30' },
    });
  });

  it('01/Oct and 31/Oct are this month: no warning', () => {
    expect(previousMonthWarning('2026-10-01', today)).toBeNull();
    expect(previousMonthWarning('2026-10-31', today)).toBeNull();
  });

  it('the same month of an earlier year warns; the month edge follows today', () => {
    expect(previousMonthWarning('2025-10-15', today)?.params).toStrictEqual({ date: '2025-10-15' });
    expect(previousMonthWarning('2026-10-31', '2026-11-01')?.params).toStrictEqual({
      date: '2026-10-31',
    });
    expect(previousMonthWarning('2026-10-31', '2026-10-31')).toBeNull();
  });
});

describe('purchaseDescription — "Purchase <invoice> — <supplier>", a missing part dropped (EI3)', () => {
  it('with both', () => {
    expect(
      purchaseDescription({ invoice_reference: 'INV-0042', supplier_name: 'Shwe Hla Trading' }),
    ).toBe('Purchase INV-0042 — Shwe Hla Trading');
  });

  it('with the supplier only, the invoice only, or neither', () => {
    expect(
      purchaseDescription({ invoice_reference: null, supplier_name: 'Shwe Hla Trading' }),
    ).toBe('Purchase — Shwe Hla Trading');
    expect(purchaseDescription({ invoice_reference: 'INV-0042', supplier_name: null })).toBe(
      'Purchase INV-0042',
    );
    expect(purchaseDescription({ invoice_reference: null, supplier_name: null })).toBe('Purchase');
  });

  it('a blank part counts as missing', () => {
    expect(purchaseDescription({ invoice_reference: '  ', supplier_name: ' ' })).toBe('Purchase');
  });
});
