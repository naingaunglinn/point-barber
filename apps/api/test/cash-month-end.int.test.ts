import { randomUUID } from 'node:crypto';

import { businessDateOf } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { TransactionRunner } from '../src/common/database/transaction-runner.js';
import { MonthEndMustReturn } from '../src/modules/cash-closing/jobs/month-end-must-return.js';
import { Expenses } from '../src/modules/finance/index.js';
import { NotificationTypesSync } from '../src/modules/platform/notifications/notification-types-sync.js';
import {
  buildClosedDay,
  convertMustReturn,
  insertCashOut,
  insertCashReturn,
} from './builders/cash-closing.js';
import type { SeededApp } from './helpers/seeded.js';
import { seededApp } from './helpers/seeded.js';

// add-cash-outs-returns tasks 7.1 and 7.3 (with the job's audit row of 8.4 and the conversion notice of 8.3) — the
// month-end job `closing.month_end_must_return` (spec "A must-return cash out is converted only after …", "The
// conversion writes one approved source-5 expense …", "Returns dated after the month end get their reversal …",
// "The job is idempotent, atomic per cash out …"). The gate is driven by CLOSED rows from the test builder. Each test
// owns a month, so the open days of one never hold back another. Ko Aung (E004) is a barber with a user.
const { branches, users } = FIXTURE_IDS;
const MUST_RETURN = 'Temporary withdrawal — to be returned (owner / staff)';
const at = (date: string, time = '01:00:00') => new Date(`${date}T${time}+06:30`);

let s: SeededApp;
const run = () => s.app.get(MonthEndMustReturn).run();
const owed = (
  date: string,
  amount = 60_000n,
  extra: { branch?: string; cancelled?: boolean } = {},
) => insertCashOut(s.prisma, { reason: MUST_RETURN, date, amount, ...extra });
const expensesOf = (cashOutId: string) =>
  s.prisma.expenses.findMany({ where: { cash_out_id: cashOutId, deleted_at: null } });
const reversalsOf = (cashOutId: string) =>
  s.prisma.expenses.findMany({
    where: { source: 6, cash_returns: { cash_out_id: cashOutId }, deleted_at: null },
  });
const close = async (...dates: string[]) => {
  for (const date of dates) await buildClosedDay(s.prisma, branches.B3, date);
};
const stored = (id: string) => s.prisma.cash_outs.findUniqueOrThrow({ where: { id } });

beforeAll(async () => {
  s = await seededApp(at('2026-12-05'));
  await s.app.get(TransactionRunner).run((tx) => s.app.get(NotificationTypesSync).run(tx));
}, 60_000);
afterAll(() => s.close());
beforeEach(() => {
  vi.restoreAllMocks();
  s.clock?.set(at('2026-12-05'));
});

describe('7.1 · selection', () => {
  it('the month has not ended at 31/Jul 01:00; the run of 01/Aug 01:00 converts, with the right row', async () => {
    const id = await owed('2026-07-05');
    await insertCashReturn(s.prisma, { cashOutId: id, date: '2026-07-06' });
    await close('2026-07-05', '2026-07-06');
    s.clock?.set(at('2026-07-31'));
    await run();
    expect((await stored(id)).converted_expense_at).toBeNull();
    s.clock?.set(at('2026-08-01'));
    await run();
    const row = await stored(id);
    expect(row.converted_expense_at?.getTime()).toBe(at('2026-08-01').getTime());
    const [expense, ...rest] = await expensesOf(id);
    expect(rest).toHaveLength(0);
    expect(expense).toMatchObject({
      source: 5,
      amount: 40_000n,
      branch_id: branches.B3,
      status: 2,
      paid_via: null,
      requested_by_user_id: users.E001,
      approved_by_user_id: users.E001,
    });
    expect(businessDateOf(expense?.expense_date as Date)).toBe('2026-07-31');
    expect(expense?.category_id).toBe(
      (await s.prisma.cash_out_reasons.findUniqueOrThrow({ where: { id: row.reason_id } }))
        .expense_category_id,
    );
  });

  it('an open day holds it back; the run after that day is closed converts it', async () => {
    const id = await owed('2026-08-05');
    await insertCashOut(s.prisma, { date: '2026-08-31' });
    await close('2026-08-05');
    s.clock?.set(at('2026-09-01'));
    await run();
    expect((await stored(id)).converted_expense_at).toBeNull();
    await close('2026-08-31');
    s.clock?.set(at('2026-09-02'));
    await run();
    expect((await stored(id)).converted_expense_at).not.toBeNull();
  });

  it('returned in full inside the month: nothing owed, no expense', async () => {
    const id = await owed('2026-03-05');
    await insertCashReturn(s.prisma, { cashOutId: id, date: '2026-03-06', amount: 20_000n });
    await insertCashReturn(s.prisma, { cashOutId: id, date: '2026-03-07', amount: 40_000n });
    await close('2026-03-05', '2026-03-06', '2026-03-07');
    await run();
    expect(await expensesOf(id)).toHaveLength(0);
    expect((await stored(id)).converted_expense_at).toBeNull();
  });

  it('a return after the month end does not count; it and only it gets a reversal; cancelled ones get none', async () => {
    const id = await owed('2026-02-05');
    const inside = await insertCashReturn(s.prisma, { cashOutId: id, date: '2026-02-06' });
    const later = await insertCashReturn(s.prisma, {
      cashOutId: id,
      date: '2026-03-01',
      amount: 40_000n,
    });
    await insertCashReturn(s.prisma, {
      cashOutId: id,
      date: '2026-03-02',
      amount: 5_000n,
      cancelled: true,
    });
    await s.prisma.cash_outs.update({ where: { id }, data: { settled_at: at('2026-03-01') } });
    await close('2026-02-05', '2026-02-06');
    s.clock?.set(at('2026-03-02'));
    await run();
    const [conversion] = await expensesOf(id);
    expect(conversion).toMatchObject({ source: 5, amount: 40_000n });
    expect(businessDateOf(conversion?.expense_date as Date)).toBe('2026-02-28');
    const reversals = await reversalsOf(id);
    expect(reversals).toHaveLength(1);
    expect(reversals[0]).toMatchObject({
      amount: -40_000n,
      cash_return_id: later,
      original_expense_id: conversion?.id,
    });
    expect(reversals.some((row) => row.cash_return_id === inside)).toBe(false);
    expect(businessDateOf(reversals[0]?.expense_date as Date)).toBe('2026-03-01');
  });

  it('a cancelled and an already converted cash out are left alone', async () => {
    const cancelled = await owed('2026-01-05', 60_000n, { cancelled: true });
    const done = await owed('2026-01-06');
    await convertMustReturn(s.app, s.prisma, done, 60_000n, '2026-01-31');
    const before = (await stored(done)).converted_expense_at;
    await close('2026-01-05', '2026-01-06');
    await run();
    expect(await expensesOf(cancelled)).toHaveLength(0);
    expect(await expensesOf(done)).toHaveLength(1);
    expect((await stored(done)).converted_expense_at).toStrictEqual(before);
  });

  it('an older month converted late is dated the last day of its own month; a closed last day does not block', async () => {
    const id = await owed('2026-04-28');
    await close('2026-04-28', '2026-04-30');
    await insertCashOut(s.prisma, { date: '2026-04-30' });
    s.clock?.set(at('2026-06-04'));
    await run();
    const [expense] = await expensesOf(id);
    expect(businessDateOf(expense?.expense_date as Date)).toBe('2026-04-30');
  });

  it('the return at ten past midnight of the first day is dated 01/Nov, not counted in October, reversed by the run', async () => {
    const id = await owed('2026-10-05');
    await insertCashReturn(s.prisma, { cashOutId: id, date: '2026-10-06' });
    await close('2026-10-05', '2026-10-06');
    s.clock?.set(at('2026-11-01', '00:15:00'));
    const { cookie } = await s.signIn('E002');
    const key = randomUUID();
    const res = await s.http
      .post(`/api/v1/cash-outs/${id}/returns`)
      .set('Cookie', cookie)
      .set('Idempotency-Key', key)
      .send({ amount: 40_000, returned_at: '2026-11-01T00:10:00+06:30' });
    expect(res.status).toBe(201);
    expect(await reversalsOf(id)).toHaveLength(0);
    s.clock?.set(at('2026-11-01'));
    await run();
    const [conversion] = await expensesOf(id);
    expect(conversion?.amount).toBe(40_000n);
    expect(businessDateOf(conversion?.expense_date as Date)).toBe('2026-10-31');
    const [reversal, ...rest] = await reversalsOf(id);
    expect(rest).toHaveLength(0);
    expect(reversal?.amount).toBe(-40_000n);
    expect(businessDateOf(reversal?.expense_date as Date)).toBe('2026-11-01');
  });

  it("the conversion takes the reason's current category, also when it is archived (N1 = A)", async () => {
    const reason = await s.prisma.cash_out_reasons.findFirstOrThrow({
      where: { name_en: MUST_RETURN },
    });
    const other = await s.prisma.expense_categories.findFirstOrThrow({
      where: { id: { not: reason.expense_category_id as string }, archived_at: null },
    });
    await s.prisma.cash_out_reasons.update({
      where: { id: reason.id },
      data: { expense_category_id: other.id },
    });
    await s.prisma.expense_categories.update({
      where: { id: other.id },
      data: { archived_at: new Date() },
    });
    try {
      const id = await owed('2026-09-05');
      await close('2026-09-05');
      await run();
      expect((await expensesOf(id))[0]?.category_id).toBe(other.id);
    } finally {
      await s.prisma.expense_categories.update({
        where: { id: other.id },
        data: { archived_at: null },
      });
      await s.prisma.cash_out_reasons.update({
        where: { id: reason.id },
        data: { expense_category_id: reason.expense_category_id },
      });
    }
  });
});

describe('7.3 · idempotence, failure and pages', () => {
  it("a second run writes nothing new; the audit row is the job's (source 3, no actor); the notice reaches the admin and the taker", async () => {
    const id = await owed('2026-05-05');
    await close('2026-05-05');
    await run();
    const first = (await stored(id)).converted_expense_at;
    await run();
    expect(await expensesOf(id)).toHaveLength(1);
    expect((await stored(id)).converted_expense_at).toStrictEqual(first);
    const audits = await s.prisma.audit_events.findMany({
      where: { entity_id: id, action: 'cash_out.convert' },
    });
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ source: 3, actor_user_id: null, branch_id: branches.B3 });
    for (let tries = 0; tries < 100; tries += 1) {
      if ((await s.prisma.notifications.count({ where: { entity_id: id } })) > 0) break;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    const rows = await s.prisma.notifications.findMany({
      where: { entity_id: id, notification_types: { code: 'cash_out.must_return_converted' } },
    });
    expect(rows.map((row) => row.user_id)).toContain(users.E001);
    expect(rows.every((row) => row.link_path === null)).toBe(true);
    expect(JSON.stringify(rows.map((row) => row.payload))).toContain('Ko Lin');
  });

  it('one failing cash out rolls back alone, the run reports it, the next run converts it', async () => {
    const first = await owed('2025-11-05');
    const second = await owed('2025-11-06');
    await close('2025-11-05', '2025-11-06');
    const real = Expenses.prototype.postMustReturn;
    vi.spyOn(Expenses.prototype, 'postMustReturn').mockImplementation(function (
      this: Expenses,
      tx,
      input,
    ) {
      if (input.cash_out_id === first) return Promise.reject(new Error('insert failed'));
      return real.call(this, tx, input);
    });
    await expect(run()).rejects.toThrow(first);
    expect(await expensesOf(first)).toHaveLength(0);
    expect((await stored(first)).converted_expense_at).toBeNull();
    expect(await expensesOf(second)).toHaveLength(1);
    vi.restoreAllMocks();
    await run();
    expect(await expensesOf(first)).toHaveLength(1);
  });

  it('250 owed cash outs of a closed month are all converted once, in pages of 100', async () => {
    const reason = await s.prisma.cash_out_reasons.findFirstOrThrow({
      where: { name_en: MUST_RETURN },
    });
    const ids = Array.from({ length: 250 }, () => randomUUID());
    await s.prisma.cash_outs.createMany({
      data: ids.map((id) => ({
        id,
        client_request_id: randomUUID(),
        branch_id: branches.B2,
        reason_id: reason.id,
        accounting_type: 4,
        amount: 1_000n,
        taken_by_name: 'Ko Lin',
        occurred_at: at('2026-06-10', '10:00:00'),
        business_date: new Date('2026-06-10T00:00:00Z'),
        recorded_by_user_id: users.E001,
      })),
    });
    await buildClosedDay(s.prisma, branches.B2, '2026-06-10');
    await run();
    const rows = await s.prisma.expenses.findMany({
      where: { cash_out_id: { in: ids }, source: 5 },
    });
    expect(rows).toHaveLength(250);
    expect(new Set(rows.map((row) => row.cash_out_id)).size).toBe(250);
  });

  it('the job first, a return second: the return writes its reversal', async () => {
    const id = await owed('2026-12-01');
    await close('2026-12-01');
    s.clock?.set(at('2027-01-02'));
    await run();
    const { cookie } = await s.signIn('E002', { at: at('2027-01-03', '09:00:00') });
    s.clock?.set(at('2027-01-03', '09:00:00'));
    const res = await s.http
      .post(`/api/v1/cash-outs/${id}/returns`)
      .set('Cookie', cookie)
      .set('Idempotency-Key', randomUUID())
      .send({ amount: 60_000 });
    expect(res.status).toBe(201);
    expect((await reversalsOf(id))[0]?.amount).toBe(-60_000n);
  });
});
