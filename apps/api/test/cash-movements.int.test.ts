import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  CashMovements,
  ReceivableLedger,
  ReceivableLedgerRegistry,
} from '../src/modules/cash-closing/index.js';
import { FakeReceivableLedger, insertCashOut, insertCashReturn } from './builders/cash-closing.js';
import type { SeededApp } from './helpers/seeded.js';
import { seededApp } from './helpers/seeded.js';

// add-cash-outs-returns task 8.1 — CashMovements.dayFigures / dayLines (spec "The closing reads the day's cash outs
// and returns through `CashMovements`"). B3 on 05/Oct/2026 holds ① 3,500, ⑦ 200,000, ② 45,000, a cancelled ① 12,000 and
// returns of 20,000 (B3 drawer) and a cancelled 5,000; Ko Zaw returned 20,000 into B1 for a B3 cash out.
const { branches, employees } = FIXTURE_IDS;
const DAY = '2026-10-05';
const MUST_RETURN = 'Temporary withdrawal — to be returned (owner / staff)';

let s: SeededApp;
let movements: CashMovements;
let advanceId: string;

beforeAll(async () => {
  s = await seededApp(new Date('2026-10-05T10:00:00+06:30'));
  const ledger = new FakeReceivableLedger();
  s.app.get(ReceivableLedgerRegistry).use(ledger as unknown as ReceivableLedger);
  movements = s.app.get(CashMovements);
  await insertCashOut(s.prisma, { amount: 3_500n });
  const owed = await insertCashOut(s.prisma, { reason: MUST_RETURN, amount: 200_000n });
  await insertCashOut(s.prisma, { reason: 'Bank deposit', amount: 45_000n });
  await insertCashOut(s.prisma, { amount: 12_000n, cancelled: true });
  advanceId = await insertCashOut(s.prisma, {
    reason: 'Salary advance',
    amount: 30_000n,
    date: '2026-10-06',
  });
  await insertCashReturn(s.prisma, { cashOutId: owed, amount: 20_000n });
  await insertCashReturn(s.prisma, { cashOutId: owed, amount: 5_000n, cancelled: true });
  await insertCashReturn(s.prisma, {
    cashOutId: owed,
    branch: branches.B1,
    amount: 20_000n,
    date: '2026-10-07',
  });
}, 60_000);
afterAll(() => s.close());

describe('8.1 · CashMovements', () => {
  it('the day figures of the cash-out branch: cancelled rows are not counted', async () => {
    expect(await movements.dayFigures(s.prisma, branches.B3, DAY)).toStrictEqual({
      cash_outs_amount: 248_500n,
      cash_outs_count: 3,
      cash_returns_amount: 20_000n,
      cash_returns_count: 1,
    });
  });

  it('a return into B1 counts in the B1 day, not in the B3 day', async () => {
    const b1 = await movements.dayFigures(s.prisma, branches.B1, '2026-10-07');
    expect(b1).toMatchObject({ cash_returns_amount: 20_000n, cash_returns_count: 1 });
    expect(
      (await movements.dayFigures(s.prisma, branches.B3, '2026-10-07')).cash_returns_amount,
    ).toBe(0n);
  });

  it('the lines are masked for the viewer: no person for a Manager, the person for the private-code holder', async () => {
    const manager = await movements.dayLines(
      s.prisma,
      { employee_id: employees.E002, privateCode: false },
      branches.B3,
      '2026-10-06',
    );
    expect(manager.cash_outs[0]).toMatchObject({
      amount: 30_000,
      employee: null,
      employee_hidden: true,
    });
    const admin = await movements.dayLines(
      s.prisma,
      { employee_id: employees.E001, privateCode: true },
      branches.B3,
      '2026-10-06',
    );
    expect(admin.cash_outs[0]?.employee?.id).toBe(employees.E004);
    expect(admin.cash_outs[0]?.id).toBe(advanceId);
    const day = await movements.dayLines(
      s.prisma,
      { employee_id: null, privateCode: false },
      branches.B3,
      DAY,
    );
    expect(day.cash_outs).toHaveLength(3);
    expect(day.cash_returns).toHaveLength(1);
  });

  it('runs on the snapshot of the transaction it is given', async () => {
    const figures = await s.prisma.$transaction(
      async (tx) => {
        await movements.dayFigures(tx, branches.B2, DAY);
        await insertCashOut(s.prisma, { branch: branches.B2, amount: 3_500n });
        return movements.dayFigures(tx, branches.B2, DAY);
      },
      { isolationLevel: 'RepeatableRead' },
    );
    expect(figures.cash_outs_count).toBe(0);
    expect((await movements.dayFigures(s.prisma, branches.B2, DAY)).cash_outs_count).toBe(1);
  });
});
