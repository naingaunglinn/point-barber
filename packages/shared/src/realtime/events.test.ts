/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { PERMISSIONS } from '../permissions/catalogue.js';
import { REALTIME_EVENT_NAMES, REALTIME_EVENTS, expenseUpdated, incomeUpdated } from './events.js';

// add-expenses-incomes task 1.8 — spec "Changes are announced to the right rooms without an amount"
// (API-RT-02 · P7 §11 · P7-RULE-19): the two entries are in the catalogue, strict, entity-named, and no
// member is an amount or a text.
const B3 = '3f9a2c1e-5b7d-4e8f-9a0b-1c2d3e4f5a6b';
const ID = '7c8d9e0f-1a2b-4c3d-8e4f-5a6b7c8d9e0f';

describe('realtime catalogue — finance entries', () => {
  it('holds expense.updated and income.updated', () => {
    expect(REALTIME_EVENT_NAMES).toStrictEqual(['expense.updated', 'income.updated']);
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
    for (const row of rows) {
      if (row.related_code !== undefined) expect(codes.has(row.related_code)).toBe(true);
      expect(row.emitted_by.startsWith('Part 7 · P7.')).toBe(true);
    }
  });
});
