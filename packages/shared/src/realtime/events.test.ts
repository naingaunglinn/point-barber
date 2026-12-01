import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import {
  CashOutAccountingType,
  CashOutState,
  EmployeeReceivableStatus,
} from '../constants/status.js';

import {
  REALTIME_EVENTS,
  cashOutCreated,
  cashOutUpdated,
  cashReturnCancelled,
  cashReturnCreated,
  expenseUpdated,
  receivableChanged,
} from './events.js';
import { moneyMember } from './guards.js';

// add-receivables task 1.5 — spec "`receivable.changed` goes to the employee and the payroll holders"
// (API-RT-02 · ADR-008): the row of the catalogue and its payload without an amount.

const ID = '5a1d2f0e-6c0b-4b8e-9d57-0c1f2f3a4b5c';

describe('add-receivables · the receivable.changed catalogue row (task 1.5)', () => {
  it('is registered once, with the employee_receivables entity', () => {
    expect(REALTIME_EVENTS.filter((entry) => entry.name === 'receivable.changed')).toHaveLength(1);
    expect(receivableChanged.entity).toStrictEqual({
      type: 'employee_receivables',
      id_member: 'receivable_id',
    });
  });

  it('accepts { receivable_id, employee_id, status } and nothing else', () => {
    const payload = { receivable_id: ID, employee_id: ID, status: EmployeeReceivableStatus.ACTIVE };
    expect(receivableChanged.payload.safeParse(payload).success).toBe(true);
    expect(receivableChanged.payload.safeParse({ ...payload, balance_amount: 1 }).success).toBe(
      false,
    );
    expect(receivableChanged.payload.safeParse({ ...payload, reason: 'Rent' }).success).toBe(false);
    expect(receivableChanged.payload.safeParse({ ...payload, status: 3 }).success).toBe(false);
  });

  it('has no _amount member: no member of the payload is a money member', () => {
    const names = Object.keys(receivableChanged.payload.shape);
    expect(names).toStrictEqual(['receivable_id', 'employee_id', 'status']);
    for (const name of names) expect(moneyMember(name, 1)).toBe(false);
    expect(names.some((name) => name.endsWith('_amount'))).toBe(false);
  });
});

// add-cash-outs-returns task 2.3 — spec "Cash-out events reach the branch rooms after commit and carry no amounts"
// (API-RT-02 · P7 §11): four names in the catalogue, payloads exactly as the spec gives them, no money member.
describe('add-cash-outs-returns · the cash-out catalogue rows (task 2.3)', () => {
  const cashOut = {
    cash_out_id: ID,
    branch_id: ID,
    business_date: '2026-10-05',
    accounting_type: CashOutAccountingType.EXPENSE,
    state: CashOutState.DONE,
  };
  const cashReturn = {
    cash_return_id: ID,
    cash_out_id: ID,
    branch_id: ID,
    business_date: '2026-10-06',
  };

  it('registers the four names and expense.updated once each', () => {
    for (const name of [
      'cash_out.created',
      'cash_out.updated',
      'cash_return.created',
      'cash_return.cancelled',
      'expense.updated',
    ])
      expect(REALTIME_EVENTS.filter((entry) => entry.name === name)).toHaveLength(1);
  });

  it('keeps the catalogue in alphabetical order', () => {
    const names = REALTIME_EVENTS.map((entry) => entry.name);
    expect(names).toStrictEqual([...names].sort());
  });

  it('cash_out.created and .updated carry { cash_out_id, branch_id, business_date, accounting_type, state }', () => {
    for (const event of [cashOutCreated, cashOutUpdated]) {
      expect(Object.keys(event.payload.shape)).toStrictEqual([
        'cash_out_id',
        'branch_id',
        'business_date',
        'accounting_type',
        'state',
      ]);
      expect(event.payload.safeParse(cashOut).success).toBe(true);
      expect(event.payload.safeParse({ ...cashOut, amount: 3_500 }).success).toBe(false);
      expect(event.payload.safeParse({ ...cashOut, note: 'Rent' }).success).toBe(false);
      expect(event.payload.safeParse({ ...cashOut, state: 'open' }).success).toBe(false);
      expect(event.entity).toStrictEqual({ type: 'cash_outs', id_member: 'cash_out_id' });
    }
  });

  it('cash_return.created and .cancelled carry { cash_return_id, cash_out_id, branch_id, business_date }', () => {
    for (const event of [cashReturnCreated, cashReturnCancelled]) {
      expect(event.payload.safeParse(cashReturn).success).toBe(true);
      expect(event.payload.safeParse({ ...cashReturn, amount: 20_000 }).success).toBe(false);
      expect(event.entity).toStrictEqual({ type: 'cash_returns', id_member: 'cash_return_id' });
    }
  });

  it('no payload member is a money member', () => {
    for (const event of [
      cashOutCreated,
      cashOutUpdated,
      cashReturnCreated,
      cashReturnCancelled,
      expenseUpdated,
    ])
      for (const [name, member] of Object.entries(event.payload.shape))
        // A string member (an enum such as `change`) is not money; only a number can be.
        expect(moneyMember(name, member instanceof z.ZodNumber ? 1 : 'x')).toBe(false);
  });
});
