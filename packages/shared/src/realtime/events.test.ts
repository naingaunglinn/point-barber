/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import {
  CashOutAccountingType,
  CashOutState,
  EmployeeReceivableStatus,
} from '../constants/status.js';
import { PERMISSIONS } from '../permissions/catalogue.js';
import {
  REALTIME_EVENT_NAMES,
  REALTIME_EVENTS,
  cashOutCreated,
  cashOutUpdated,
  cashReturnCancelled,
  cashReturnCreated,
  expenseUpdated,
  incomeUpdated,
  receivableChanged,
} from './events.js';
import { moneyMember } from './guards.js';

// add-expenses-incomes task 1.8 — spec "Changes are announced to the right rooms without an amount"
// (API-RT-02 · P7 §11 · P7-RULE-19): the two entries are in the catalogue, strict, entity-named, and no
// member is an amount or a text.
const B3 = '3f9a2c1e-5b7d-4e8f-9a0b-1c2d3e4f5a6b';
const ID = '7c8d9e0f-1a2b-4c3d-8e4f-5a6b7c8d9e0f';

describe('realtime catalogue — finance entries', () => {
  it('holds expense.updated, income.updated and receivable.changed', () => {
    expect(REALTIME_EVENT_NAMES).toStrictEqual([
      'cash_out.created',
      'cash_out.updated',
      'cash_return.cancelled',
      'cash_return.created',
      'expense.updated',
      'income.updated',
      'receivable.changed',
    ]);
  });

  it('names the entity of each entry', () => {
    expect(expenseUpdated.entity).toStrictEqual({ type: 'expenses', id_member: 'expense_id' });
    expect(incomeUpdated.entity).toStrictEqual({ type: 'manual_incomes', id_member: 'income_id' });
  });

  it('accepts the payloads of the spec, a company-wide row included', () => {
    const expense = { expense_id: ID, branch_id: B3, status: 1, source: 1, change: 'created' };
    expect(expenseUpdated.payload.safeParse(expense).success).toBe(true);
    expect(expenseUpdated.payload.safeParse({ ...expense, branch_id: null }).success).toBe(true);
    const income = {
      income_id: ID,
      branch_id: null,
      status: 1,
      in_drawer: false,
      change: 'edited',
    };
    expect(incomeUpdated.payload.safeParse(income).success).toBe(true);
  });

  it('refuses an undeclared member, an amount, a text and a change outside the list', () => {
    const expense = { expense_id: ID, branch_id: B3, status: 2, source: 4, change: 'approved' };
    expect(expenseUpdated.payload.safeParse({ ...expense, amount: 150000 }).success).toBe(false);
    expect(expenseUpdated.payload.safeParse({ ...expense, description: 'x' }).success).toBe(false);
    expect(expenseUpdated.payload.safeParse({ ...expense, change: 'attached' }).success).toBe(
      false,
    );
    expect(expenseUpdated.payload.safeParse({ ...expense, source: 7 }).success).toBe(false);
    expect(expenseUpdated.payload.safeParse({ ...expense, status: 0 }).success).toBe(false);
  });

  it('has no member named like an amount or a text', () => {
    for (const event of REALTIME_EVENTS) {
      const members = Object.keys(event.payload.shape);
      expect(
        members.filter((name) => /amount|total|price|text|description|reason|name/.test(name)),
      ).toStrictEqual([]);
    }
  });
});

// add-expenses-incomes task 1.8 — spec "Approvers are told of a pending entry and the requester of the
// decision" (D-NTF-01 – 03 · P7 §11): the four catalogue rows.
const shared = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const rows = z
  .array(
    z.looseObject({
      code: z.string(),
      category: z.number(),
      mandatory: z.boolean(),
      recipient_rule: z.number(),
      related_code: z.string().optional(),
      template_key: z.string(),
      link_pattern: z.string().nullable(),
      toast: z.boolean(),
      emitted_by: z.string(),
    }),
  )
  .parse(JSON.parse(readFileSync(join(shared, 'definitions/notifications.json'), 'utf8')));

describe('notifications.json — expense and income rows', () => {
  const byCode = (code: string) => rows.find((row) => row.code === code);

  it('holds the four types: category 3, not mandatory, no toast', () => {
    for (const code of ['expense.pending', 'expense.decided', 'income.pending', 'income.decided']) {
      expect(byCode(code)).toMatchObject({
        category: 3,
        mandatory: false,
        toast: false,
        template_key: `notification.${code}`,
      });
    }
  });

  it('pending is rule 2 with the approve code, decided is rule 3', () => {
    expect(byCode('expense.pending')).toMatchObject({
      recipient_rule: 2,
      related_code: 'expense.approve',
    });
    expect(byCode('income.pending')).toMatchObject({
      recipient_rule: 2,
      related_code: 'income.approve',
    });
    expect(byCode('expense.decided')?.recipient_rule).toBe(3);
    expect(byCode('income.decided')?.recipient_rule).toBe(3);
  });

  it('links to the detail screens', () => {
    expect(byCode('expense.pending')?.link_pattern).toBe('/finance/expenses/{expense_id}');
    expect(byCode('expense.decided')?.link_pattern).toBe('/finance/expenses/{expense_id}');
    expect(byCode('income.pending')?.link_pattern).toBe('/finance/incomes/{income_id}');
    expect(byCode('income.decided')?.link_pattern).toBe('/finance/incomes/{income_id}');
  });

  it('names a related code that is in the permission catalogue, and who emits it', () => {
    const codes = new Set<string>(PERMISSIONS.map((entry) => entry.code));
    // Only the finance rows; other changes add their own rows (receivable.issued is Part 5).
    for (const row of rows.filter((r) => /^(expense|income)\./.test(r.code))) {
      if (row.related_code !== undefined) expect(codes.has(row.related_code)).toBe(true);
      expect(row.emitted_by.startsWith('Part 7 · P7.')).toBe(true);
    }
  });
});

// add-receivables task 1.5 — spec "`receivable.changed` goes to the employee and the payroll holders"
// (API-RT-02 · ADR-008): the row of the catalogue and its payload without an amount.

const RECEIVABLE_ID = '5a1d2f0e-6c0b-4b8e-9d57-0c1f2f3a4b5c';

describe('add-receivables · the receivable.changed catalogue row (task 1.5)', () => {
  it('is registered once, with the employee_receivables entity', () => {
    expect(REALTIME_EVENTS.filter((entry) => entry.name === 'receivable.changed')).toHaveLength(1);
    expect(receivableChanged.entity).toStrictEqual({
      type: 'employee_receivables',
      id_member: 'receivable_id',
    });
  });

  it('accepts { receivable_id, employee_id, status } and nothing else', () => {
    const payload = {
      receivable_id: RECEIVABLE_ID,
      employee_id: RECEIVABLE_ID,
      status: EmployeeReceivableStatus.ACTIVE,
    };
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
