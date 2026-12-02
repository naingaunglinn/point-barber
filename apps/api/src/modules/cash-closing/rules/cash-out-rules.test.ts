import { CashOutAccountingType as Type, CashOutState, type Mmk } from '@point/shared';
import { describe, expect, it } from 'vitest';

import {
  TYPE_MEMBERS,
  actionsOf,
  ageDays,
  cashOutState,
  fieldsByType,
  isEmployeeVisible,
  outstandingAmount,
  outstandingAtMonthEnd,
  returnedAmount,
} from './cash-out-rules.js';

// add-cash-outs-returns task 1.7 — tests first for the pure rules (CG-TEST-02 · P7-RULE-09 step 4 ·
// P7-RULE-01 · spec "The fields of a cash out …", "A cash out shows its state …", "Who took a staff advance
// is private …", "The `actions` flags …").
const mmk = (value: number) => BigInt(value) as Mmk;
const at = new Date('2026-10-05T10:00:00+06:30');

describe('fieldsByType — the member order of design D6', () => {
  it('lists the five members in the order employee_id, receivable, taken_by_user_id, taken_by_name, expected_return_date', () => {
    expect([...TYPE_MEMBERS]).toStrictEqual([
      'employee_id',
      'receivable',
      'taken_by_user_id',
      'taken_by_name',
      'expected_return_date',
    ]);
  });

  it.each([Type.EXPENSE, Type.CASH_MOVEMENT])(
    'type %i accepts none of the five and each is refused',
    (type) => {
      expect(fieldsByType(type, {}, false)).toStrictEqual({ ok: true, taken_by_name: null });
      for (const member of TYPE_MEMBERS) {
        expect(fieldsByType(type, { [member]: 'x' }, true)).toStrictEqual({
          ok: false,
          error: 'validation',
          field: member,
        });
      }
    },
  );

  it('reports the first offending member in order when several are present', () => {
    expect(
      fieldsByType(
        Type.CASH_MOVEMENT,
        { taken_by_name: 'Ko Aung', expected_return_date: '2026-10-06' },
        false,
      ),
    ).toMatchObject({ field: 'taken_by_name' });
    expect(
      fieldsByType(Type.EXPENSE, { receivable: {}, employee_id: 'e', taken_by_user_id: 'u' }, true),
    ).toMatchObject({ field: 'employee_id' });
  });

  it('type 2 requires employee_id, accepts receivable, refuses the type 4 members', () => {
    expect(fieldsByType(Type.EMPLOYEE_BALANCE, {}, false)).toMatchObject({ field: 'employee_id' });
    expect(
      fieldsByType(Type.EMPLOYEE_BALANCE, { employee_id: 'e', receivable: {} }, false).ok,
    ).toBe(true);
    expect(
      fieldsByType(Type.EMPLOYEE_BALANCE, { employee_id: 'e', taken_by_name: 'x' }, false),
    ).toMatchObject({ field: 'taken_by_name' });
  });

  it('type 4 refuses employee_id and receivable (the first offender is employee_id)', () => {
    expect(
      fieldsByType(
        Type.MUST_RETURN,
        { taken_by_user_id: 'u', employee_id: 'e', receivable: {} },
        true,
      ),
    ).toMatchObject({ field: 'employee_id' });
    expect(
      fieldsByType(Type.MUST_RETURN, { taken_by_user_id: 'u', receivable: {} }, true),
    ).toMatchObject({
      field: 'receivable',
    });
  });

  it('type 4 needs an active user or a non-blank typed name, else taker_required', () => {
    expect(fieldsByType(Type.MUST_RETURN, {}, false)).toStrictEqual({
      ok: false,
      error: 'taker_required',
    });
    expect(fieldsByType(Type.MUST_RETURN, { taken_by_name: '   ' }, false)).toStrictEqual({
      ok: false,
      error: 'taker_required',
    });
    expect(fieldsByType(Type.MUST_RETURN, { taken_by_user_id: 'u' }, false)).toStrictEqual({
      ok: false,
      error: 'taker_required',
    });
    expect(fieldsByType(Type.MUST_RETURN, { taken_by_user_id: 'u' }, true)).toStrictEqual({
      ok: true,
      taken_by_name: null,
    });
  });

  it('trims the typed name and keeps the expected return date optional', () => {
    expect(
      fieldsByType(
        Type.MUST_RETURN,
        { taken_by_name: ' Driver Ko Lin ', expected_return_date: null },
        false,
      ),
    ).toStrictEqual({ ok: true, taken_by_name: 'Driver Ko Lin' });
  });

  it('a disabled user with a typed name still passes on the name', () => {
    expect(
      fieldsByType(Type.MUST_RETURN, { taken_by_user_id: 'u', taken_by_name: 'Ko Naing' }, false),
    ).toStrictEqual({ ok: true, taken_by_name: 'Ko Naing' });
  });
});

describe('outstandingAmount and returnedAmount', () => {
  const owed = { accounting_type: Type.MUST_RETURN, amount: mmk(60_000), cancelled_at: null };

  it('60,000 less 20,000 returned is 40,000; fully returned is 0', () => {
    expect(returnedAmount([{ amount: mmk(20_000) }])).toBe(20_000n);
    expect(outstandingAmount(owed, mmk(20_000))).toBe(40_000n);
    expect(outstandingAmount(owed, mmk(60_000))).toBe(0n);
  });

  it('is 0 for types 1 – 3 and for a cancelled type 4', () => {
    for (const type of [Type.EXPENSE, Type.EMPLOYEE_BALANCE, Type.CASH_MOVEMENT])
      expect(outstandingAmount({ ...owed, accounting_type: type }, mmk(0))).toBe(0n);
    expect(outstandingAmount({ ...owed, cancelled_at: at }, mmk(0))).toBe(0n);
  });
});

describe('cashOutState', () => {
  const base = {
    accounting_type: Type.MUST_RETURN,
    cancelled_at: null,
    settled_at: null,
    converted_expense_at: null,
  };

  it.each([
    [{}, CashOutState.OUTSTANDING],
    [{ settled_at: at }, CashOutState.RETURNED],
    [{ converted_expense_at: at }, CashOutState.CHARGED_TO_EXPENSE],
    [{ converted_expense_at: at, settled_at: at }, CashOutState.RETURNED],
    [{ cancelled_at: at, settled_at: at }, CashOutState.CANCELLED],
    [{ accounting_type: Type.EXPENSE }, CashOutState.DONE],
    [{ accounting_type: Type.CASH_MOVEMENT, cancelled_at: at }, CashOutState.CANCELLED],
  ])('%j → %s', (change, state) => {
    expect(cashOutState({ ...base, ...change })).toBe(state);
  });
});

describe('ageDays', () => {
  const owed = {
    accounting_type: Type.MUST_RETURN,
    cancelled_at: null,
    settled_at: null,
    converted_expense_at: null,
    business_date: '2026-10-05',
  };

  it('counts Myanmar calendar days: 12/Oct is 7 days after 05/Oct, the same day is 0', () => {
    expect(ageDays(owed, '2026-10-12')).toBe(7);
    expect(ageDays(owed, '2026-10-05')).toBe(0);
  });

  it('crosses a month end and a leap day', () => {
    expect(ageDays(owed, '2026-11-03')).toBe(29);
    expect(ageDays({ ...owed, business_date: '2028-02-28' }, '2028-03-01')).toBe(2);
  });

  it('is kept while charged to expense, null when returned, cancelled or not type 4', () => {
    expect(ageDays({ ...owed, converted_expense_at: at }, '2026-11-03')).toBe(29);
    expect(ageDays({ ...owed, settled_at: at }, '2026-10-12')).toBeNull();
    expect(ageDays({ ...owed, cancelled_at: at }, '2026-10-12')).toBeNull();
    expect(ageDays({ ...owed, accounting_type: Type.EXPENSE }, '2026-10-12')).toBeNull();
  });
});

describe('outstandingAtMonthEnd (P7-RULE-12)', () => {
  const returns = [
    { amount: mmk(20_000), business_date: '2026-10-06' },
    { amount: mmk(40_000), business_date: '2026-11-01' },
  ];

  it('counts only the returns dated on or before the last day of the month', () => {
    expect(outstandingAtMonthEnd(mmk(60_000), returns, '2026-10-31')).toBe(40_000n);
    expect(outstandingAtMonthEnd(mmk(60_000), returns, '2026-11-30')).toBe(0n);
  });

  it('a return on the month end itself counts; none leaves the whole amount', () => {
    expect(
      outstandingAtMonthEnd(
        mmk(60_000),
        [{ amount: mmk(60_000), business_date: '2026-10-31' }],
        '2026-10-31',
      ),
    ).toBe(0n);
    expect(outstandingAtMonthEnd(mmk(60_000), [], '2026-10-31')).toBe(60_000n);
  });
});

describe('isEmployeeVisible (P7-RULE-01 · owner C1)', () => {
  const row = { employee_id: 'emp-aung' };

  it('a company-scope private code sees the person', () => {
    expect(isEmployeeVisible({ employee_id: 'emp-zin', privateCode: true }, row)).toBe(true);
  });

  it('the employee sees their own advance only', () => {
    expect(isEmployeeVisible({ employee_id: 'emp-aung', privateCode: false }, row)).toBe(true);
    expect(isEmployeeVisible({ employee_id: 'emp-min', privateCode: false }, row)).toBe(false);
  });

  it('a Manager (Ma Hnin, no private code) and a viewer without an employee do not', () => {
    expect(isEmployeeVisible({ employee_id: 'emp-hnin', privateCode: false }, row)).toBe(false);
    expect(isEmployeeVisible({ employee_id: null, privateCode: false }, row)).toBe(false);
    expect(
      isEmployeeVisible({ employee_id: null, privateCode: false }, { employee_id: null }),
    ).toBe(false);
  });
});

describe('actionsOf', () => {
  const open = {
    accounting_type: Type.EXPENSE,
    cancelled_at: null,
    converted_expense_at: null,
    dayClosed: false,
    activeReturnCount: 0,
    outstanding: mmk(0),
    canUpdate: true,
    canDelete: true,
    canReturn: true,
    canIssue: false,
  };

  it('a Manager on an open-day expense: edit and cancel, no return', () => {
    expect(actionsOf(open)).toStrictEqual({ can_edit: true, can_cancel: true, can_return: false });
  });

  it('a staff advance needs receivable.issue for edit and cancel', () => {
    const advance = { ...open, accounting_type: Type.EMPLOYEE_BALANCE };
    expect(actionsOf(advance)).toMatchObject({ can_edit: false, can_cancel: false });
    expect(actionsOf({ ...advance, canIssue: true })).toMatchObject({
      can_edit: true,
      can_cancel: true,
    });
  });

  it('owed overnight cash with one active return: can_return, not can_cancel', () => {
    expect(
      actionsOf({
        ...open,
        accounting_type: Type.MUST_RETURN,
        outstanding: mmk(40_000),
        activeReturnCount: 1,
      }),
    ).toStrictEqual({ can_edit: true, can_cancel: false, can_return: true });
  });

  it('a closed day, a converted or a cancelled cash out: no edit, no cancel', () => {
    expect(actionsOf({ ...open, dayClosed: true })).toMatchObject({
      can_edit: false,
      can_cancel: false,
    });
    expect(actionsOf({ ...open, converted_expense_at: at })).toMatchObject({
      can_edit: false,
      can_cancel: false,
    });
    expect(actionsOf({ ...open, cancelled_at: at })).toMatchObject({
      can_edit: false,
      can_cancel: false,
    });
  });

  it('no return when nothing is owed, when cancelled or without the code', () => {
    const owed = { ...open, accounting_type: Type.MUST_RETURN, outstanding: mmk(1) };
    expect(actionsOf(owed).can_return).toBe(true);
    expect(actionsOf({ ...owed, outstanding: mmk(0) }).can_return).toBe(false);
    expect(actionsOf({ ...owed, cancelled_at: at, outstanding: mmk(0) }).can_return).toBe(false);
    expect(actionsOf({ ...owed, canReturn: false }).can_return).toBe(false);
  });

  it('without the update and delete codes the flags are false', () => {
    expect(actionsOf({ ...open, canUpdate: false, canDelete: false })).toMatchObject({
      can_edit: false,
      can_cancel: false,
    });
  });
});
