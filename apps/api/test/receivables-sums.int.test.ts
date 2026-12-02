import { EmployeeReceivableStatus, PayrollRunStatus, ReceivableKind } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { TransactionRunner } from '../src/common/database/transaction-runner.js';
import { ReceivableReads } from '../src/modules/payroll/index.js';
import { ReceivablesRepository } from '../src/modules/payroll/receivables/receivables.repository.js';
import {
  buildCashRepayment,
  buildReceivable,
  buildReceivablePayroll,
} from './builders/receivables.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-receivables tasks 2.3 / 2.4 — ReceivablesRepository.sums and ReceivableReads.balances (design D3 ·
// spec "The balance of a receivable is…"). Monday 05/Oct/2026 10:00 AM. Ko Min's STAFF_LOAN of 90,000 in
// each run state; the overdrawn row; two receivables in one call.
const { E004, E005 } = FIXTURE_IDS.employees;

let s: SeededApp;
let repository: ReceivablesRepository;
let reads: ReceivableReads;
let runner: TransactionRunner;

beforeAll(async () => {
  s = await seededApp(new Date('2026-10-05T10:00:00+06:30'));
  repository = s.app.get(ReceivablesRepository);
  reads = s.app.get(ReceivableReads);
  runner = s.app.get(TransactionRunner);
});
afterAll(() => s.close());

const loan = (principal = 90_000) =>
  buildReceivable(s.prisma, {
    employee_id: E005,
    kind: ReceivableKind.STAFF_LOAN,
    principal_amount: principal,
    installment_amount: 30_000,
    issued_at: '2026-08-20T10:00:00',
  });

const balanceOf = async (id: string) =>
  runner.run(async (tx) => {
    const found = (await reads.balances(tx, [id])).get(id);
    if (found === undefined) throw new Error('no balance');
    return [found.repaid_amount, found.pending_deduction_amount, found.balance_amount] as const;
  });

describe('the balance in the five run states (spec "A line in a finalized run is pending" …)', () => {
  it.each([
    ['no line', null, 0n, 0n, 90_000n],
    ['FINALIZED', PayrollRunStatus.FINALIZED, 0n, 30_000n, 60_000n],
    ['PUBLISHED', PayrollRunStatus.PUBLISHED, 0n, 30_000n, 60_000n],
    ['DRAFT (reopened)', PayrollRunStatus.DRAFT, 0n, 0n, 90_000n],
    ['CALCULATED', PayrollRunStatus.CALCULATED, 0n, 0n, 90_000n],
  ])('%s', async (_name, runStatus, repaid, pending, balance) => {
    const id = await loan();
    if (runStatus !== null) {
      await buildReceivablePayroll(s.prisma, {
        receivable_id: id,
        employee_id: E005,
        run_status: runStatus,
        line_amount: 30_000,
      });
    }
    expect(await balanceOf(id)).toStrictEqual([repaid, pending, balance]);
  });

  it('PAID with the repayment row: repaid 30,000, pending 0, balance 60,000', async () => {
    const id = await loan();
    await buildReceivablePayroll(s.prisma, {
      receivable_id: id,
      employee_id: E005,
      run_status: PayrollRunStatus.PAID,
      line_amount: 30_000,
      repaid: true,
    });
    expect(await balanceOf(id)).toStrictEqual([30_000n, 0n, 60_000n]);
  });

  it('a cash repayment of 60,000 and a pending line of 30,000 give balance 0 and stay ACTIVE', async () => {
    const id = await loan();
    await buildCashRepayment(s.prisma, id, 60_000);
    await buildReceivablePayroll(s.prisma, {
      receivable_id: id,
      employee_id: E005,
      run_status: PayrollRunStatus.FINALIZED,
      line_amount: 30_000,
    });
    expect(await balanceOf(id)).toStrictEqual([60_000n, 30_000n, 0n]);
    const row = await s.prisma.employee_receivables.findUniqueOrThrow({ where: { id } });
    expect(row.status).toBe(EmployeeReceivableStatus.ACTIVE);
  });

  it('overdrawn (repaid 20,000 + pending 80,000 on 90,000): balance 0, not an error', async () => {
    const id = await loan();
    await buildCashRepayment(s.prisma, id, 20_000);
    await buildReceivablePayroll(s.prisma, {
      receivable_id: id,
      employee_id: E005,
      run_status: PayrollRunStatus.FINALIZED,
      line_amount: 80_000,
    });
    expect(await balanceOf(id)).toStrictEqual([20_000n, 80_000n, 0n]);
  });

  it('a CANCELLED receivable owes nothing', async () => {
    const id = await buildReceivable(s.prisma, {
      employee_id: E004,
      principal_amount: 10_000,
      status: EmployeeReceivableStatus.CANCELLED,
    });
    expect(await balanceOf(id)).toStrictEqual([0n, 0n, 0n]);
  });

  it('keeps amounts above 2^31 exact', async () => {
    const id = await loan(5_000_000_000);
    await buildCashRepayment(s.prisma, id, 2_000_000_000);
    expect(await balanceOf(id)).toStrictEqual([2_000_000_000n, 0n, 3_000_000_000n]);
  });
});

describe('two receivables in one call (design D3)', () => {
  it('sums and repayments of a set of ids, one answer per id, no lock', async () => {
    const first = await loan();
    const second = await buildReceivable(s.prisma, { employee_id: E004, principal_amount: 50_000 });
    await buildCashRepayment(s.prisma, first, 20_000);
    const found = await runner.run((tx) => reads.balances(tx, [first, second]));
    expect(found.get(first)?.balance_amount).toBe(70_000n);
    expect(found.get(second)?.balance_amount).toBe(50_000n);
    const sums = await runner.run((tx) => repository.sums(tx, []));
    expect(sums.size).toBe(0);
  });
});
