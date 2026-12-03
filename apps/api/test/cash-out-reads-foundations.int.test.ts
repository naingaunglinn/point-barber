import { randomUUID } from 'node:crypto';

import { CashOutState, businessDateOf } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { TransactionRunner } from '../src/common/database/transaction-runner.js';
import { DailyClosings } from '../src/modules/cash-closing/index.js';
import {
  CashOutsRepository,
  statePredicate,
} from '../src/modules/cash-closing/repositories/cash-outs.repository.js';
import { CashReturnsRepository } from '../src/modules/cash-closing/repositories/cash-returns.repository.js';
import { CashOutDatesRegistry } from '../src/modules/finance/index.js';
import { buildClosedDay, insertCashOut } from './builders/cash-closing.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-cash-outs-returns tasks 3.3, 3.4 and 3.5 — `DailyClosings.openDays` (design D10), the repositories of the
// two tables and the port `CashOutDates.origins` (design D1 · D3 · D12). Real PostgreSQL.
const { branches, users } = FIXTURE_IDS;
const NOW = new Date('2026-10-05T10:00:00+06:30');
const MUST_RETURN = 'Temporary withdrawal — to be returned (owner / staff)';

let s: SeededApp;
let run: <T>(work: Parameters<TransactionRunner['run']>[0]) => Promise<T>;

beforeAll(async () => {
  s = await seededApp(NOW);
  const runner = s.app.get(TransactionRunner);
  run = <T>(work: Parameters<TransactionRunner['run']>[0]) => runner.run(work) as Promise<T>;
}, 60_000);
afterAll(() => s.close());

const insertReturn = async (cashOutId: string, branch: string, date: string, cancelled = false) => {
  const id = randomUUID();
  await s.prisma.cash_returns.create({
    data: {
      id,
      client_request_id: randomUUID(),
      cash_out_id: cashOutId,
      branch_id: branch,
      amount: 20_000n,
      returned_at: new Date(`${date}T10:00:00+06:30`),
      business_date: new Date(`${date}T00:00:00Z`),
      received_by_user_id: users.E001,
      ...(cancelled
        ? {
            cancelled_at: new Date(`${date}T11:00:00+06:30`),
            cancelled_by_user_id: users.E001,
            cancel_reason: 'Counted twice',
          }
        : {}),
    },
  });
  return id;
};

describe('3.3 · DailyClosings.openDays (P7-RULE-03 · P7-RULE-12)', () => {
  it('returns a pair for a day with a cash out and no closing row', async () => {
    await insertCashOut(s.prisma, { branch: branches.B2, date: '2026-10-05' });
    const days = await run((tx) =>
      s.app.get(DailyClosings).openDays(tx, [branches.B2], '2026-10-01', '2026-10-31'),
    );
    expect(days).toStrictEqual([{ branch_id: branches.B2, business_date: '2026-10-05' }]);
  });

  it('returns nothing for a closed day, a cancelled cash out or another branch', async () => {
    await insertCashOut(s.prisma, { branch: branches.B3, date: '2026-09-05' });
    await buildClosedDay(s.prisma, branches.B3, '2026-09-05');
    await insertCashOut(s.prisma, { branch: branches.B3, date: '2026-09-06', cancelled: true });
    await insertCashOut(s.prisma, { branch: branches.B1, date: '2026-09-07' });
    const days = await run((tx) =>
      s.app.get(DailyClosings).openDays(tx, [branches.B3], '2026-09-01', '2026-09-30'),
    );
    expect(days).toStrictEqual([]);
  });

  it("counts a return for the returning drawer, not the cash out's", async () => {
    const cashOut = await insertCashOut(s.prisma, {
      reason: MUST_RETURN,
      branch: branches.B3,
      date: '2026-08-05',
    });
    await buildClosedDay(s.prisma, branches.B3, '2026-08-05');
    await insertReturn(cashOut, branches.B1, '2026-08-06');
    const closing = s.app.get(DailyClosings);
    expect(
      await run((tx) => closing.openDays(tx, [branches.B1], '2026-08-01', '2026-08-31')),
    ).toStrictEqual([{ branch_id: branches.B1, business_date: '2026-08-06' }]);
    expect(
      await run((tx) => closing.openDays(tx, [branches.B3], '2026-08-01', '2026-08-31')),
    ).toStrictEqual([]);
  });

  it('an empty branch list or a reversed range answers nothing without a query', async () => {
    const closing = s.app.get(DailyClosings);
    expect(await run((tx) => closing.openDays(tx, [], '2026-10-01', '2026-10-31'))).toStrictEqual(
      [],
    );
    expect(
      await run((tx) => closing.openDays(tx, [branches.B3], '2026-10-31', '2026-10-01')),
    ).toStrictEqual([]);
  });
});

describe('3.4 · CashOutsRepository and CashReturnsRepository (design D12)', () => {
  it('state predicates are exclusive and cover every row', async () => {
    const done = await insertCashOut(s.prisma, { branch: branches.B2, date: '2026-07-01' });
    const outstanding = await insertCashOut(s.prisma, {
      reason: MUST_RETURN,
      branch: branches.B2,
      date: '2026-07-01',
    });
    const returned = await insertCashOut(s.prisma, {
      reason: MUST_RETURN,
      branch: branches.B2,
      date: '2026-07-01',
    });
    await s.prisma.cash_outs.update({ where: { id: returned }, data: { settled_at: NOW } });
    const charged = await insertCashOut(s.prisma, {
      reason: MUST_RETURN,
      branch: branches.B2,
      date: '2026-07-01',
    });
    await s.prisma.cash_outs.update({
      where: { id: charged },
      data: { converted_expense_at: NOW },
    });
    const cancelled = await insertCashOut(s.prisma, {
      branch: branches.B2,
      date: '2026-07-01',
      cancelled: true,
    });
    const mine = { branch_id: branches.B2, business_date: new Date('2026-07-01T00:00:00Z') };
    const idsOf = async (state: CashOutState) =>
      (
        await s.prisma.cash_outs.findMany({
          where: { AND: [mine, statePredicate(state)] },
          select: { id: true },
        })
      )
        .map((row) => row.id)
        .sort();
    expect(await idsOf(CashOutState.DONE)).toStrictEqual([done]);
    expect(await idsOf(CashOutState.OUTSTANDING)).toStrictEqual([outstanding]);
    expect(await idsOf(CashOutState.RETURNED)).toStrictEqual([returned]);
    expect(await idsOf(CashOutState.CHARGED_TO_EXPENSE)).toStrictEqual([charged]);
    expect(await idsOf(CashOutState.CANCELLED)).toStrictEqual([cancelled]);
  });

  it('liveReturns and sumActiveReturns skip cancelled returns and answer 0 for a cash out with none, one statement each', async () => {
    const withReturns = await insertCashOut(s.prisma, { reason: MUST_RETURN, date: '2026-06-01' });
    const without = await insertCashOut(s.prisma, { reason: MUST_RETURN, date: '2026-06-01' });
    await insertReturn(withReturns, branches.B3, '2026-06-02');
    await insertReturn(withReturns, branches.B3, '2026-06-03');
    await insertReturn(withReturns, branches.B3, '2026-06-04', true);
    const returns = s.app.get(CashReturnsRepository);
    const live = await run<Awaited<ReturnType<CashReturnsRepository['liveReturns']>>>((tx) =>
      returns.liveReturns(tx, [withReturns, without]),
    );
    expect(live.map((row) => businessDateOf(row.business_date))).toStrictEqual([
      '2026-06-02',
      '2026-06-03',
    ]);
    const sums = await run<ReadonlyMap<string, bigint>>((tx) =>
      returns.sumActiveReturns(tx, [withReturns, without]),
    );
    expect([...sums]).toStrictEqual([
      [withReturns, 40_000n],
      [without, 0n],
    ]);
  });

  it('locks a cash out FOR UPDATE and FOR SHARE and answers null for an unknown id', async () => {
    const id = await insertCashOut(s.prisma);
    const repo = s.app.get(CashOutsRepository);
    const [update, share, none] = await run<[unknown, unknown, unknown]>(async (tx) => [
      await repo.lockForUpdate(tx, id),
      await repo.lockForShare(tx, id),
      await repo.lockForUpdate(tx, randomUUID()),
    ]);
    expect(update).toMatchObject({ id });
    expect(share).toMatchObject({ id });
    expect(none).toBeNull();
  });

  it('page reads limit + 1 rows, newest first, and continues after a cursor', async () => {
    const ids: string[] = [];
    for (const day of ['01', '02', '03']) {
      ids.push(await insertCashOut(s.prisma, { branch: branches.B1, date: `2026-05-${day}` }));
    }
    const repo = s.app.get(CashOutsRepository);
    const filter = {
      branch_id: branches.B1,
      business_date: {
        gte: new Date('2026-05-01T00:00:00Z'),
        lte: new Date('2026-05-31T00:00:00Z'),
      },
    };
    const first = await run<Awaited<ReturnType<CashOutsRepository['page']>>>((tx) =>
      repo.page(tx, filter, null, 2),
    );
    expect(first.map((row) => row.id)).toStrictEqual([ids[2], ids[1], ids[0]]);
    const last = first[1];
    if (last === undefined) throw new Error('page too short');
    const next = await run<Awaited<ReturnType<CashOutsRepository['page']>>>((tx) =>
      repo.page(tx, filter, { occurred_at: last.occurred_at, id: last.id }, 2),
    );
    expect(next.map((row) => row.id)).toStrictEqual([ids[0]]);
  });
});

describe('3.5 · CashOutDates.origins (ADR-001 rule 1 · CG-ARCH-04)', () => {
  it('answers two cash outs and leaves out an unknown id; a cancelled cash out is still answered', async () => {
    const mustReturn = await insertCashOut(s.prisma, { reason: MUST_RETURN, amount: 60_000n });
    const meal = await insertCashOut(s.prisma, { amount: 3_500n, cancelled: true });
    const dates = s.app.get(CashOutDatesRegistry).dates;
    const origins = await run<Awaited<ReturnType<typeof dates.origins>>>((tx) =>
      dates.origins(tx, [mustReturn, meal, randomUUID()]),
    );
    expect([...origins].sort(([a], [b]) => a.localeCompare(b))).toStrictEqual(
      [
        [mustReturn, { business_date: '2026-10-05', amount: 60_000n }],
        [meal, { business_date: '2026-10-05', amount: 3_500n }],
      ].sort(([a], [b]) => String(a).localeCompare(String(b))),
    );
  });

  it('no ids, no statement and an empty map', async () => {
    const dates = s.app.get(CashOutDatesRegistry).dates;
    expect((await run<ReadonlyMap<string, unknown>>((tx) => dates.origins(tx, []))).size).toBe(0);
  });
});
