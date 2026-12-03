import { randomUUID } from 'node:crypto';

import { ExpenseSource, type Mmk, moneyFromWire } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { TransactionRunner } from '../src/common/database/transaction-runner.js';
import { DomainEvents } from '../src/common/events/domain-events.js';
import { Expenses } from '../src/modules/finance/index.js';
import { insertCashOut } from './builders/cash-closing.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-cash-outs-returns tasks 3.1a and 3.1b — `Expenses.postCashOut`, `deleteForCashOut`, `liveForCashOuts`,
// `replaceCashOut`, `postMustReturn`, `postCashReturnReversal` and `deleteReversal` (design D1 · P7-RULE-09 –
// 12 · owner N1 = A): the rows as the spec gives them, the soft-delete reasons, the events and the CHECKs.
const { branches, users } = FIXTURE_IDS;
const NOW = new Date('2026-10-05T10:00:00+06:30');
const mmk = (amount: number): Mmk => moneyFromWire(amount);
const ADMIN = users.E001;
const MA_HNIN = users.E002;

let s: SeededApp;
let expenses: Expenses;
let run: <T>(work: Parameters<TransactionRunner['run']>[0]) => Promise<T>;
const events: { payload: Record<string, unknown>; rooms?: readonly string[] }[] = [];

beforeAll(async () => {
  s = await seededApp(NOW);
  expenses = s.app.get(Expenses);
  const runner = s.app.get(TransactionRunner);
  run = <T>(work: Parameters<TransactionRunner['run']>[0]) => runner.run(work) as Promise<T>;
  s.app.get(DomainEvents).on('expense.updated', (event) => {
    events.push({
      payload: event.payload,
      ...(event.rooms === undefined ? {} : { rooms: event.rooms }),
    });
  });
}, 60_000);
afterAll(() => s.close());

/** Domain events run as background tasks after the commit; poll for at most one second. */
async function settled(count: number): Promise<void> {
  for (let tries = 0; tries < 100 && events.length < count; tries += 1) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

const category = async (nameEn: string): Promise<string> => {
  const reason = await s.prisma.cash_out_reasons.findFirstOrThrow({ where: { name_en: nameEn } });
  if (reason.expense_category_id === null) throw new Error('the reason has no category');
  return reason.expense_category_id;
};

const post = (
  cashOutId: string,
  categoryId: string,
  amount = 3_500,
  note: string | null = 'Lunch',
) =>
  run<Awaited<ReturnType<Expenses['postCashOut']>>>((tx) =>
    expenses.postCashOut(tx, {
      cash_out_id: cashOutId,
      branch_id: branches.B3,
      category_id: categoryId,
      amount: mmk(amount),
      business_date: '2026-10-05',
      note,
      actor_user_id: MA_HNIN,
    }),
  );

describe('3.1a · postCashOut, deleteForCashOut, liveForCashOuts (P7-RULE-09 · P7-RULE-10)', () => {
  it('writes one APPROVED source-2 row: no payment method, requested_by = approved_by, the date and note of the cash out', async () => {
    const cashOut = await insertCashOut(s.prisma);
    const staffMeals = await category('Staff meal');
    events.length = 0;
    const row = await post(cashOut, staffMeals);
    expect(row).toMatchObject({
      source: ExpenseSource.CASH_OUT,
      status: 2,
      amount: 3_500n,
      branch_id: branches.B3,
      category_id: staffMeals,
      cash_out_id: cashOut,
      description_mm: 'Lunch',
      paid_via: null,
      requested_by_user_id: MA_HNIN,
      approved_by_user_id: MA_HNIN,
      deleted_at: null,
    });
    expect(row.expense_date.getTime()).toBe(new Date('2026-10-05T00:00:00Z').getTime());
    expect(row.approved_at?.getTime()).toBe(NOW.getTime());
    await settled(1);
    expect(events).toStrictEqual([
      {
        payload: {
          expense_id: row.id,
          branch_id: branches.B3,
          status: 2,
          source: 2,
          change: 'created',
        },
        rooms: [`branch:${branches.B3}`],
      },
    ]);
    expect(JSON.stringify(events)).not.toContain('3500');
  });

  it('a second live row for the same cash out is refused by expenses_one_per_cash_out', async () => {
    const cashOut = await insertCashOut(s.prisma);
    const staffMeals = await category('Staff meal');
    await post(cashOut, staffMeals);
    await expect(post(cashOut, staffMeals)).rejects.toThrow();
    expect(await s.prisma.expenses.count({ where: { cash_out_id: cashOut } })).toBe(1);
  });

  it('a rollback leaves no row and delivers no event', async () => {
    const cashOut = await insertCashOut(s.prisma);
    const staffMeals = await category('Staff meal');
    events.length = 0;
    await expect(
      run(async (tx) => {
        await expenses.postCashOut(tx, {
          cash_out_id: cashOut,
          branch_id: branches.B3,
          category_id: staffMeals,
          amount: mmk(3_500),
          business_date: '2026-10-05',
          note: null,
          actor_user_id: MA_HNIN,
        });
        throw new Error('roll back');
      }),
    ).rejects.toThrow('roll back');
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(events).toStrictEqual([]);
    expect(await s.prisma.expenses.count({ where: { cash_out_id: cashOut } })).toBe(0);
  });

  it('deleteForCashOut soft-deletes with "Cash out cancelled — <reason>" and one deleted event; a second call finds nothing', async () => {
    const cashOut = await insertCashOut(s.prisma);
    const row = await post(cashOut, await category('Staff meal'));
    events.length = 0;
    const deleted = await run<Awaited<ReturnType<Expenses['deleteForCashOut']>>>((tx) =>
      expenses.deleteForCashOut(tx, cashOut, ADMIN, 'Typed twice'),
    );
    expect(deleted).toMatchObject({
      id: row.id,
      deleted_by_user_id: ADMIN,
      deletion_reason: 'Cash out cancelled — Typed twice',
    });
    expect(deleted?.deleted_at?.getTime()).toBe(NOW.getTime());
    await settled(1);
    expect(events.map((e) => [e.payload.change, e.payload.source])).toStrictEqual([['deleted', 2]]);
    const again = await run((tx) => expenses.deleteForCashOut(tx, cashOut, ADMIN, 'Again'));
    expect(again).toBeNull();
  });

  it('liveForCashOuts answers the live row of each cash out from one call and leaves out a cash out with none', async () => {
    const withExpense = await insertCashOut(s.prisma);
    const without = await insertCashOut(s.prisma, { reason: 'Bank deposit' });
    const row = await post(withExpense, await category('Staff meal'));
    const live = await run<Awaited<ReturnType<Expenses['liveForCashOuts']>>>((tx) =>
      expenses.liveForCashOuts(tx, [withExpense, without, randomUUID()]),
    );
    expect([...live]).toStrictEqual([
      [withExpense, { id: row.id, source: 2, category_id: row.category_id }],
    ]);
  });
});

describe('3.1b · replaceCashOut, postMustReturn, postCashReturnReversal, deleteReversal (P7-RULE-10 – 12 · N1 = A)', () => {
  it('replaceCashOut soft-deletes the old row ("Cash out edited — …") and inserts the new one: one live row, a deleted and a created event', async () => {
    const cashOut = await insertCashOut(s.prisma);
    const staffMeals = await category('Staff meal');
    const old = await post(cashOut, staffMeals);
    const electricity = await category('Electricity');
    events.length = 0;
    const next = await run<Awaited<ReturnType<Expenses['replaceCashOut']>>>((tx) =>
      expenses.replaceCashOut(tx, {
        cash_out_id: cashOut,
        editor_user_id: ADMIN,
        edit_reason: 'Entered wrong amount',
        next: {
          branch_id: branches.B3,
          category_id: electricity,
          amount: mmk(4_000),
          business_date: '2026-10-05',
          note: null,
        },
      }),
    );
    const oldAfter = await s.prisma.expenses.findUniqueOrThrow({ where: { id: old.id } });
    expect(oldAfter).toMatchObject({
      deleted_by_user_id: ADMIN,
      deletion_reason: 'Cash out edited — Entered wrong amount',
    });
    expect(next).toMatchObject({
      source: 2,
      amount: 4_000n,
      category_id: electricity,
      requested_by_user_id: ADMIN,
      approved_by_user_id: ADMIN,
    });
    const live = await s.prisma.expenses.findMany({
      where: { cash_out_id: cashOut, deleted_at: null },
    });
    expect(live.map((r) => r.id)).toStrictEqual([next.id]);
    await settled(2);
    expect(events.map((e) => e.payload.change)).toStrictEqual(['deleted', 'created']);
  });

  it('replaceCashOut on a cash out with no live expense is a programming error', async () => {
    const cashOut = await insertCashOut(s.prisma, { reason: 'Bank deposit' });
    await expect(
      run((tx) =>
        expenses.replaceCashOut(tx, {
          cash_out_id: cashOut,
          editor_user_id: ADMIN,
          edit_reason: 'x',
          next: {
            branch_id: branches.B3,
            category_id: randomUUID(),
            amount: mmk(1),
            business_date: '2026-10-05',
            note: null,
          },
        }),
      ),
    ).rejects.toThrow(/no live expense/);
  });

  it('postMustReturn writes a source-5 row dated the month end into the given category, also when it is archived', async () => {
    const cashOut = await insertCashOut(s.prisma, {
      reason: 'Temporary withdrawal — to be returned (owner / staff)',
      amount: 60_000n,
    });
    const unreturned = await category('Temporary withdrawal — to be returned (owner / staff)');
    await s.prisma.expense_categories.update({
      where: { id: unreturned },
      data: { archived_at: NOW },
    });
    events.length = 0;
    const row = await run<Awaited<ReturnType<Expenses['postMustReturn']>>>((tx) =>
      expenses.postMustReturn(tx, {
        cash_out_id: cashOut,
        branch_id: branches.B3,
        category_id: unreturned,
        amount: mmk(40_000),
        expense_date: '2026-10-31',
        recorded_by_user_id: MA_HNIN,
      }),
    );
    expect(row).toMatchObject({
      source: ExpenseSource.MUST_RETURN_AUTO,
      status: 2,
      amount: 40_000n,
      category_id: unreturned,
      cash_out_id: cashOut,
      requested_by_user_id: MA_HNIN,
      approved_by_user_id: MA_HNIN,
    });
    expect(row.expense_date.getTime()).toBe(new Date('2026-10-31T00:00:00Z').getTime());
    await settled(1);
    expect(events.map((e) => [e.payload.source, e.payload.change])).toStrictEqual([[5, 'created']]);
  });

  it('the reversal of a return is negative, in the conversion expense\'s branch and category, and its soft delete says "Cash return cancelled"', async () => {
    const cashOut = await insertCashOut(s.prisma, {
      reason: 'Temporary withdrawal — to be returned (owner / staff)',
      amount: 60_000n,
    });
    const categoryId = await category('Temporary withdrawal — to be returned (owner / staff)');
    const conversion = await run<Awaited<ReturnType<Expenses['postMustReturn']>>>((tx) =>
      expenses.postMustReturn(tx, {
        cash_out_id: cashOut,
        branch_id: branches.B3,
        category_id: categoryId,
        amount: mmk(40_000),
        expense_date: '2026-10-31',
        recorded_by_user_id: MA_HNIN,
      }),
    );
    // The cash came back into the B1 drawer: the reversal still belongs to B3.
    const cashReturnId = randomUUID();
    await s.prisma.cash_returns.create({
      data: {
        id: cashReturnId,
        client_request_id: randomUUID(),
        cash_out_id: cashOut,
        branch_id: branches.B1,
        amount: 40_000n,
        returned_at: new Date('2026-11-03T10:00:00+06:30'),
        business_date: new Date('2026-11-03T00:00:00Z'),
        received_by_user_id: users.E003,
      },
    });
    events.length = 0;
    const reversal = await run<Awaited<ReturnType<Expenses['postCashReturnReversal']>>>((tx) =>
      expenses.postCashReturnReversal(tx, {
        cash_return_id: cashReturnId,
        cash_out_id: cashOut,
        amount: mmk(40_000),
        expense_date: '2026-11-03',
        receiver_user_id: users.E003,
      }),
    );
    expect(reversal).toMatchObject({
      source: ExpenseSource.CASH_RETURN_REVERSAL,
      amount: -40_000n,
      branch_id: branches.B3,
      category_id: categoryId,
      original_expense_id: conversion.id,
      cash_return_id: cashReturnId,
      cash_out_id: null,
      status: 2,
      requested_by_user_id: users.E003,
      approved_by_user_id: users.E003,
    });
    expect(reversal.expense_date.getTime()).toBe(new Date('2026-11-03T00:00:00Z').getTime());

    const deleted = await run<Awaited<ReturnType<Expenses['deleteReversal']>>>((tx) =>
      expenses.deleteReversal(tx, cashReturnId, ADMIN, 'Counted twice'),
    );
    expect(deleted).toMatchObject({
      id: reversal.id,
      deletion_reason: 'Cash return cancelled — Counted twice',
      deleted_by_user_id: ADMIN,
    });
    await settled(2);
    expect(events.map((e) => [e.payload.source, e.payload.change, e.rooms])).toStrictEqual([
      [6, 'created', [`branch:${branches.B3}`]],
      [6, 'deleted', [`branch:${branches.B3}`]],
    ]);
    expect(await run((tx) => expenses.deleteReversal(tx, cashReturnId, ADMIN, 'Again'))).toBeNull();
  });

  it('a reversal without a conversion expense, or with a zero amount, is a programming error', async () => {
    const cashOut = await insertCashOut(s.prisma, {
      reason: 'Temporary withdrawal — to be returned (owner / staff)',
    });
    const input = {
      cash_return_id: randomUUID(),
      cash_out_id: cashOut,
      amount: mmk(10),
      expense_date: '2026-11-03',
      receiver_user_id: ADMIN,
    };
    await expect(run((tx) => expenses.postCashReturnReversal(tx, input))).rejects.toThrow(
      /no conversion expense/,
    );
    await expect(
      run((tx) => expenses.postCashReturnReversal(tx, { ...input, amount: mmk(0) })),
    ).rejects.toThrow(/above 0/);
  });
});
