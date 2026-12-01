import { randomUUID } from 'node:crypto';

import {
  AuditSource,
  EmployeeReceivableStatus,
  EmployeeStatus,
  PayrollRunStatus,
  ReceivableKind,
  ScopeType,
} from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import {
  buildCashRepayment,
  buildReceivable,
  buildReceivablePayroll,
} from './builders/receivables.js';
import { type ReceivablesHttp, receivablesHttp } from './helpers/receivables-http.js';
import { assignRole } from './helpers/roles.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-receivables tasks 4.4 – 4.6 and the repayment part of 4.11 — POST /v1/receivables/{id}/repayments
// (P5.RCV.05): amounts and states, the leaver, the pending lines, idempotency and the row lock (spec "A cash
// repayment records money handed to the owner or admin…", "…cannot exceed the balance and settles…",
// "…is idempotent…", "Receivable writes lock the receivable row first…"). Monday 05/Oct/2026 10:00 AM.
const { employees } = FIXTURE_IDS;
const NOW = '2026-10-05T10:00:00+06:30';

let s: SeededApp;
let api: ReceivablesHttp;
const ids: Record<string, string> = {};

beforeAll(async () => {
  s = await seededApp(new Date(NOW));
  api = receivablesHttp(s);
  await assignRole(s.prisma, {
    name: 'Advance issuer',
    employeeId: employees.E002,
    codes: ['receivable.issue'],
    scope: ScopeType.COMPANY,
  });
});
afterAll(() => s.close());

beforeEach(async () => {
  // hard-delete: CG-TEST-09 — clears the test tables before each case
  await s.prisma.employee_receivable_repayments.deleteMany();
  // hard-delete: CG-TEST-09 — clears the test tables before each case
  await s.prisma.payroll_lines.deleteMany();
  // hard-delete: CG-TEST-09 — clears the test tables before each case
  await s.prisma.payroll_entries.deleteMany();
  // hard-delete: CG-TEST-09 — clears the test tables before each case
  await s.prisma.payroll_runs.deleteMany();
  // hard-delete: CG-TEST-09 — clears the test tables before each case
  await s.prisma.employee_receivables.deleteMany();
  ids.min = await buildReceivable(s.prisma, {
    employee_id: employees.E005,
    kind: ReceivableKind.STAFF_LOAN,
    principal_amount: 90_000,
    installment_amount: 30_000,
  });
  ids.aung = await buildReceivable(s.prisma, {
    employee_id: employees.E004,
    principal_amount: 50_000,
  });
  ids.cancelled = await buildReceivable(s.prisma, {
    employee_id: employees.E004,
    principal_amount: 10_000,
    status: EmployeeReceivableStatus.CANCELLED,
  });
});

const repay = (
  id: string,
  amount: number,
  extra: Record<string, unknown> = {},
  key = randomUUID(),
) => api.post('E001', `/${id}/repayments`, { amount, ...extra }, key);
const rowOf = (id: string) => s.prisma.employee_receivables.findUniqueOrThrow({ where: { id } });
const repayments = (id: string) =>
  s.prisma.employee_receivable_repayments.count({ where: { employee_receivable_id: id } });

describe('amounts and states (spec "A cash repayment records money handed to…")', () => {
  it("20,000 on Ko Min's loan: 201, balance 70,000, source cash, received by U Kyaw Zin", async () => {
    const res = await repay(ids.min as string, 20_000, { note: 'Handed over at B3' });
    expect([res.status, res.body.repaid_amount, res.body.balance_amount]).toStrictEqual([
      201, 20_000, 70_000,
    ]);
    expect(res.body.repayments).toMatchObject([
      {
        amount: 20_000,
        source: 'cash',
        note: 'Handed over at B3',
        received_by: { user_id: FIXTURE_IDS.users.E001 },
      },
    ]);
    const stored = await s.prisma.employee_receivable_repayments.findFirstOrThrow();
    expect([stored.payroll_line_id, stored.received_at?.getTime()]).toStrictEqual([
      null,
      new Date(NOW).getTime(),
    ]);
  });

  it('the drawer is untouched: no cash_outs, cash_returns, expenses or manual_incomes row, closing unchanged', async () => {
    const counts = () =>
      Promise.all([
        s.prisma.cash_outs.count(),
        s.prisma.cash_returns.count(),
        s.prisma.expenses.count(),
        s.prisma.manual_incomes.count(),
        s.prisma.daily_closings.count(),
      ]);
    const before = await counts();
    expect((await repay(ids.min as string, 20_000)).status).toBe(201);
    expect(await counts()).toStrictEqual(before);
  });

  it('exactly the balance settles it: status 2, settled_at set, balance 0', async () => {
    const res = await repay(ids.aung as string, 50_000);
    expect([res.status, res.body.status, res.body.balance_amount]).toStrictEqual([201, 2, 0]);
    expect((await rowOf(ids.aung as string)).settled_at?.getTime()).toBe(new Date(NOW).getTime());
  });

  it('one kyat more is 422 repayment_exceeds_balance with the balance and writes nothing', async () => {
    const res = await repay(ids.aung as string, 50_001);
    expect([res.status, res.body.code, res.body.context]).toStrictEqual([
      422,
      'repayment_exceeds_balance',
      { balance_amount: 50_000 },
    ]);
    expect(await repayments(ids.aung as string)).toBe(0);
  });

  it('a CANCELLED advance is 409 invalid_transition with context.status 0', async () => {
    const res = await repay(ids.cancelled as string, 1_000);
    expect([res.status, res.body.code, res.body.context]).toStrictEqual([
      409,
      'invalid_transition',
      { status: 0 },
    ]);
  });

  it('a future received_at is 422 date_in_future; a 1,001-character note is 400 too_big', async () => {
    const future = await repay(ids.min as string, 1_000, {
      received_at: '2026-10-05T10:00:01+06:30',
    });
    const long = await repay(ids.min as string, 1_000, { note: 'x'.repeat(1001) });
    expect([future.status, future.body.code]).toStrictEqual([422, 'date_in_future']);
    expect([long.status, long.body.code, long.body.errors[0].code]).toStrictEqual([
      400,
      'validation',
      'too_big',
    ]);
  });
});

describe('the leaver and the pending lines (spec "…cannot exceed the balance and settles…")', () => {
  it('a RESIGNED employee can hand money over: 201', async () => {
    await s.prisma.employees.update({
      where: { id: employees.E005 },
      data: { status: EmployeeStatus.RESIGNED },
    });
    expect((await repay(ids.min as string, 10_000)).status).toBe(201);
  });

  it('pending counts: 60,001 is refused with 60,000; 60,000 is 201, balance 0, still ACTIVE', async () => {
    await buildReceivablePayroll(s.prisma, {
      receivable_id: ids.min as string,
      employee_id: employees.E005,
      run_status: PayrollRunStatus.FINALIZED,
      line_amount: 30_000,
    });
    const over = await repay(ids.min as string, 60_001);
    expect([over.status, over.body.context]).toStrictEqual([422, { balance_amount: 60_000 }]);
    const res = await repay(ids.min as string, 60_000);
    expect([
      res.status,
      res.body.repaid_amount,
      res.body.pending_deduction_amount,
      res.body.balance_amount,
      res.body.status,
    ]).toStrictEqual([201, 60_000, 30_000, 0, 1]);
  });

  it('200,000 with a 180,000 pending line and 20,000 in cash: balance 0, ACTIVE; reopened, 180,000', async () => {
    const id = await buildReceivable(s.prisma, {
      employee_id: employees.E007,
      principal_amount: 200_000,
    });
    const { run_id: runId } = await buildReceivablePayroll(s.prisma, {
      receivable_id: id,
      employee_id: employees.E007,
      run_status: PayrollRunStatus.FINALIZED,
      line_amount: 180_000,
    });
    const res = await repay(id, 20_000);
    expect([res.body.balance_amount, res.body.status]).toStrictEqual([0, 1]);
    await s.prisma.payroll_runs.update({
      where: { id: runId },
      // payroll_runs_status_fields_chk and payroll_runs_reopen_chk: a reopened draft has no stamps.
      data: {
        status: PayrollRunStatus.DRAFT,
        calculated_at: null,
        finalized_at: null,
        finalized_by_user_id: null,
        reopen_count: 1,
        last_reopened_at: new Date('2026-10-02T09:00:00+06:30'),
        last_reopened_by_user_id: FIXTURE_IDS.users.E001,
        last_reopen_reason: 'Reopened for a correction',
      },
    });
    expect((await api.get('E001', `/${id}`)).body.balance_amount).toBe(180_000);
  });
});

describe('idempotency and locks (spec "A cash repayment is idempotent…", "Receivable writes lock…")', () => {
  it('a double tap: 201, then 200 with Idempotent-Replayed and repaid 20,000, not 40,000', async () => {
    const key = randomUUID();
    const first = await repay(ids.min as string, 20_000, {}, key);
    const again = await repay(ids.min as string, 20_000, {}, key);
    expect([first.status, again.status, again.body.repaid_amount]).toStrictEqual([
      201, 200, 20_000,
    ]);
    expect(again.headers['idempotent-replayed']).toBe('true');
    expect(await repayments(ids.min as string)).toBe(1);
  });

  it('the same key with 25,000 is 422 idempotency_mismatch; no key is 400', async () => {
    const key = randomUUID();
    await repay(ids.min as string, 20_000, {}, key);
    expect((await repay(ids.min as string, 25_000, {}, key)).body.code).toBe(
      'idempotency_mismatch',
    );
    const none = await api.post('E001', `/${ids.min}/repayments`, { amount: 1_000 });
    expect(none.body.code).toBe('idempotency_key_required');
  });

  it('two connections with one key write one row', async () => {
    const key = randomUUID();
    const [a, b] = await Promise.all([
      repay(ids.min as string, 20_000, {}, key),
      repay(ids.min as string, 20_000, {}, key),
    ]);
    expect([a.status, b.status].sort()[0]).toBe(201);
    expect(await repayments(ids.min as string)).toBe(1);
  });

  it('two connections with different keys on a balance of 50,000: one 201, one 422 with 10,000', async () => {
    const [a, b] = await Promise.all([
      repay(ids.aung as string, 40_000),
      repay(ids.aung as string, 40_000),
    ]);
    const lost = a.status === 422 ? a : b;
    expect([a.status, b.status].sort()).toStrictEqual([201, 422]);
    expect([lost.body.code, lost.body.context]).toStrictEqual([
      'repayment_exceeds_balance',
      { balance_amount: 10_000 },
    ]);
  });

  it('a repayment racing a change of the instalment: both effects are in the final row', async () => {
    const stamp = (await api.get('E001', `/${ids.min}`)).body.updated_at as string;
    const [paid, changed] = await Promise.all([
      repay(ids.min as string, 20_000),
      api.patch('E001', `/${ids.min}`, { installment_amount: 10_000, expected_updated_at: stamp }),
    ]);
    // The repayment moves updated_at too, so the change loses the stale check when it runs second.
    expect(paid.status).toBe(201);
    expect([200, 409]).toContain(changed.status);
    const row = await rowOf(ids.min as string);
    expect(row.installment_amount).toBe(changed.status === 200 ? 10_000n : 30_000n);
    expect(await repayments(ids.min as string)).toBe(1);
  });
});

describe('audit and self_action', () => {
  it('the repayment leaves one receivable.repay row with the DB trigger rows', async () => {
    const id = ids.min as string;
    await repay(id, 20_000, { note: 'Cash' });
    const app = await s.prisma.audit_events.findMany({
      where: { action: 'receivable.repay', entity_id: id, source: AuditSource.APP },
    });
    expect(app).toHaveLength(1);
    expect(app[0]?.after_data).toStrictEqual({ amount: 20_000, status: 1 });
    expect(app[0]?.reason).toBe('Cash');
    const triggers = await s.prisma.audit_events.count({
      where: { source: AuditSource.DB_TRIGGER, entity_type: 'employee_receivable_repayments' },
    });
    expect(triggers).toBeGreaterThan(0);
  });

  it('U Kyaw Zin on his own advance is 422 self_action; Ma Hnin records 5,000 on it: 201', async () => {
    const id = await buildReceivable(s.prisma, {
      employee_id: employees.E001,
      principal_amount: 20_000,
    });
    const own = await repay(id, 5_000);
    expect([own.status, own.body.code]).toStrictEqual([422, 'self_action']);
    expect(await repayments(id)).toBe(0);
    const colleague = await api.post('E002', `/${id}/repayments`, { amount: 5_000 }, randomUUID());
    expect(colleague.status).toBe(201);
  });

  it('an earlier cash repayment counts in the balance of the next', async () => {
    await buildCashRepayment(s.prisma, ids.aung as string, 30_000);
    const res = await repay(ids.aung as string, 20_001);
    expect([res.status, res.body.context]).toStrictEqual([422, { balance_amount: 20_000 }]);
  });
});
