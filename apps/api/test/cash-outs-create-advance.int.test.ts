import { randomUUID } from 'node:crypto';

import { ErrorCode } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import type { Response } from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { ProblemException } from '../src/common/http/problem.exception.js';
import { ReceivableLedger, ReceivableLedgerRegistry } from '../src/modules/cash-closing/index.js';
import { FakeReceivableLedger, reasonId } from './builders/cash-closing.js';
import type { FixturePerson, SeededApp } from './helpers/seeded.js';
import { seededApp } from './helpers/seeded.js';

// add-cash-outs-returns tasks 4.3 and 4.4 — the type 2 create (spec "An advance or loan from the drawer needs
// `receivable.issue` …", "Cash-out and cash-return creates are idempotent …", "The writes are branch data …"). The
// ledger is the recording fake of the builders; the real one is row 52's. Monday 05/Oct/2026 10:00 AM.
const { branches, employees } = FIXTURE_IDS;
const NOW = '2026-10-05T10:00:00+06:30';

let s: SeededApp;
let ledger: FakeReceivableLedger;
const cookies = new Map<FixturePerson, string>();

beforeAll(async () => {
  s = await seededApp(new Date(NOW));
}, 60_000);
afterAll(() => s.close());

beforeEach(() => {
  ledger = new FakeReceivableLedger();
  s.app.get(ReceivableLedgerRegistry).use(ledger as unknown as ReceivableLedger);
});

const post = async (
  who: FixturePerson,
  reason: string,
  extra: Record<string, unknown> = {},
  options: { key?: string; branch?: string } = {},
): Promise<Response> => {
  const known = cookies.get(who) ?? (await s.signIn(who)).cookie;
  cookies.set(who, known);
  return s.http
    .post('/api/v1/cash-outs')
    .set('Cookie', known)
    .set('Idempotency-Key', options.key ?? randomUUID())
    .send({
      branch_id: options.branch ?? branches.B3,
      reason_id: await reasonId(s.prisma, reason),
      amount: 30_000,
      employee_id: employees.E004,
      ...extra,
    });
};

const problem = (res: Response) => [res.status, res.body.code];
const cashOuts = () => s.prisma.cash_outs.count({ where: { accounting_type: 2 } });

describe('4.3 · who may issue and what the ledger is given', () => {
  it('a Manager without receivable.issue is 403 forbidden with context.required = receivable.issue and nothing is written', async () => {
    const before = await cashOuts();
    const res = await post('E002', 'Salary advance');
    expect(problem(res)).toStrictEqual([403, 'forbidden']);
    expect(res.body.context).toMatchObject({ required: 'receivable.issue' });
    expect(await cashOuts()).toBe(before);
    expect(ledger.calls).toStrictEqual([]);
  });

  it('the Admin records a salary advance: 201, the employee shown, the ledger called once with the exact input', async () => {
    const res = await post('E001', 'Salary advance', { note: 'Rent' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      accounting_type: 2,
      employee: { id: employees.E004 },
      employee_hidden: false,
      state: 'done',
      expense_id: null,
    });
    expect(ledger.calls).toHaveLength(1);
    expect(ledger.calls[0]).toMatchObject({
      method: 'issueForCashOut',
      input: {
        kind: 1,
        principal_amount: 30_000n,
        reason: 'Rent',
        employee_id: employees.E004,
        cash_out_id: res.body.id,
        actor_user_id: FIXTURE_IDS.users.E001,
      },
    });
    expect(res.body.receivable_id).toBe(
      [...(await ledger.idsForCashOuts(null, [res.body.id]))][0]?.[1],
    );
    const stored = await s.prisma.cash_outs.findUniqueOrThrow({ where: { id: res.body.id } });
    expect([stored.taken_by_user_id, stored.taken_by_name]).toStrictEqual([null, null]);
  });

  it('a loan with instalments passes kind 2, the instalment and the start date', async () => {
    const res = await post('E001', 'Staff loan', {
      amount: 90_000,
      employee_id: employees.E005,
      receivable: { installment_amount: 30_000, repayment_start_date: '2026-11-01' },
    });
    expect(res.status).toBe(201);
    expect(ledger.calls[0]).toMatchObject({
      input: {
        kind: 2,
        principal_amount: 90_000n,
        installment_amount: 30_000n,
        repayment_start_date: '2026-11-01',
      },
    });
  });

  it('an advance with no note calls the ledger without a reason', async () => {
    const res = await post('E001', 'Salary advance');
    expect(res.status).toBe(201);
    const call = ledger.calls[0];
    expect(call?.method === 'issueForCashOut' && 'reason' in call.input).toBe(false);
  });

  it('never to oneself: 422 self_issue and nothing is written', async () => {
    const before = await cashOuts();
    const res = await post('E001', 'Salary advance', { employee_id: employees.E001 });
    expect(problem(res)).toStrictEqual([422, 'self_issue']);
    expect(await cashOuts()).toBe(before);
    expect(ledger.calls).toStrictEqual([]);
  });

  it('a required employee that is missing, or a taker member, is 400 validation', async () => {
    const missing = await post('E001', 'Salary advance', { employee_id: undefined });
    expect([missing.status, missing.body.errors[0].field]).toStrictEqual([400, 'employee_id']);
    const taker = await post('E001', 'Salary advance', { taken_by_name: 'Ko Aung' });
    expect([taker.status, taker.body.errors[0].field]).toStrictEqual([400, 'taken_by_name']);
  });
});

describe('4.3 · what the ledger refuses rolls the cash out back', () => {
  it('an inactive employee: 422 employee_inactive and no row', async () => {
    const before = await cashOuts();
    ledger.failNextWith(new ProblemException(ErrorCode.EMPLOYEE_INACTIVE, 422));
    const res = await post('E001', 'Salary advance', { employee_id: employees.E009 });
    expect(problem(res)).toStrictEqual([422, 'employee_inactive']);
    expect(await cashOuts()).toBe(before);
  });

  it('an instalment above the principal: 400 validation on receivable.installment_amount and no row', async () => {
    const before = await cashOuts();
    ledger.failNextWith(
      new ProblemException(ErrorCode.VALIDATION, 400, {
        errors: [{ field: 'receivable.installment_amount', code: 'too_big' }],
      }),
    );
    const res = await post('E001', 'Staff loan', {
      amount: 90_000,
      employee_id: employees.E005,
      receivable: { installment_amount: 100_000 },
    });
    expect([res.status, res.body.code, res.body.errors[0].field]).toStrictEqual([
      400,
      'validation',
      'receivable.installment_amount',
    ]);
    expect(await cashOuts()).toBe(before);
  });

  it('no ledger registered: a clear internal error (500) and no row', async () => {
    s.app.get(ReceivableLedgerRegistry).use(undefined as unknown as ReceivableLedger);
    const before = await cashOuts();
    const res = await post('E001', 'Salary advance');
    expect(problem(res)).toStrictEqual([500, 'internal_error']);
    expect(await cashOuts()).toBe(before);
  });
});

describe('4.3 · idempotency and reach', () => {
  it('a replay is 200 with Idempotent-Replayed, the same receivable, one ledger call and one cash out', async () => {
    const key = randomUUID();
    const first = await post('E001', 'Salary advance', {}, { key });
    const again = await post('E001', 'Salary advance', {}, { key });
    expect([first.status, again.status]).toStrictEqual([201, 200]);
    expect(again.headers['idempotent-replayed']).toBe('true');
    expect([again.body.id, again.body.receivable_id]).toStrictEqual([
      first.body.id,
      first.body.receivable_id,
    ]);
    expect(ledger.calls).toHaveLength(1);
    expect(await s.prisma.cash_outs.count({ where: { client_request_id: key } })).toBe(1);
  });

  it('the same key with another reason is 422 idempotency_mismatch', async () => {
    const key = randomUUID();
    await post('E001', 'Salary advance', {}, { key });
    expect(problem(await post('E001', 'Staff loan', {}, { key }))).toStrictEqual([
      422,
      'idempotency_mismatch',
    ]);
  });

  it('reach: Ma Hnin at B3 and B1, Ko Zaw, Ko Aung are 403; U Kyaw Zin at B2 is 201', async () => {
    for (const [who, branch] of [
      ['E002', branches.B3],
      ['E002', branches.B1],
      ['E003', branches.B1],
      ['E004', branches.B3],
    ] as const) {
      const res = await post(who, 'Salary advance', {}, { branch });
      expect([who, branch, res.status]).toStrictEqual([who, branch, 403]);
    }
    expect((await post('E001', 'Salary advance', {}, { branch: branches.B2 })).status).toBe(201);
  });
});
