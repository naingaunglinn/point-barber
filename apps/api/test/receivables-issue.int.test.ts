import { randomUUID } from 'node:crypto';

import { ReceivableKind, ScopeType, receivableSchema } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { type ReceivablesHttp, receivablesHttp } from './helpers/receivables-http.js';
import { assignRole } from './helpers/roles.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-receivables tasks 3.1 – 3.3 — POST /v1/receivables (P5.RCV.03): validation, the issue itself and
// its idempotency (spec "An advance or loan is issued outside the drawer…", "The issue body is
// validated…", "…never issued to the caller's own employee", "…only to an ACTIVE employee", "Issuing is
// idempotent…"). Monday 05/Oct/2026 10:00 AM; U Kyaw Zin (E001) is the Admin, Ma Hnin (E002) holds the
// test role "Advance issuer", Ko Zaw (E003) is a plain Manager. Ko Naing (E009) is INACTIVE.
const { employees } = FIXTURE_IDS;
const NOW = '2026-10-05T10:00:00+06:30';

let s: SeededApp;
let api: ReceivablesHttp;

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
  await s.prisma.employee_receivables.deleteMany();
});

const body = (extra: Record<string, unknown> = {}) => ({
  employee_id: employees.E004,
  kind: ReceivableKind.SALARY_ADVANCE,
  principal_amount: 50_000,
  reason: 'October rent',
  ...extra,
});
const issue = (extra: Record<string, unknown> = {}, key: string = randomUUID()) =>
  api.post('E001', '', body(extra), key);
const rows = () => s.prisma.employee_receivables.count();
const problem = (res: { status: number; body: { code: string } }) => [res.status, res.body.code];
const first = (res: { body: { errors: { field: string; code: string }[] } }) => [
  res.body.errors[0]?.field,
  res.body.errors[0]?.code,
];

describe('validation (spec "The issue body is validated…")', () => {
  it('principal: 1 is created; 0, 50000.5, "50000" and 2^53 are refused with their Zod names', async () => {
    expect((await issue({ principal_amount: 1 })).status).toBe(201);
    const cases: [unknown, string][] = [
      [0, 'too_small'],
      [50_000.5, 'invalid_type'],
      ['50000', 'invalid_type'],
      [9_007_199_254_740_992, 'too_big'],
    ];
    for (const [principal, code] of cases) {
      const res = await issue({ principal_amount: principal });
      expect([res.status, res.body.code, first(res)]).toStrictEqual([
        400,
        'validation',
        ['principal_amount', code],
      ]);
    }
    expect(await rows()).toBe(1);
  });

  it('instalment: equal to the principal is created; above it is too_big and 0 is too_small', async () => {
    expect((await issue({ principal_amount: 90_000, installment_amount: 90_000 })).status).toBe(
      201,
    );
    for (const [amount, code] of [
      [90_001, 'too_big'],
      [0, 'too_small'],
    ] as const) {
      const res = await issue({ principal_amount: 90_000, installment_amount: amount });
      expect([res.status, res.body.code, first(res)]).toStrictEqual([
        400,
        'validation',
        ['installment_amount', code],
      ]);
    }
  });

  it('reason: 1,000 characters pass; 1,001 is too_big; blank and missing are reason_required', async () => {
    expect((await issue({ reason: 'x'.repeat(1000) })).status).toBe(201);
    const long = await issue({ reason: 'x'.repeat(1001) });
    expect([long.status, long.body.code, first(long)]).toStrictEqual([
      400,
      'validation',
      ['reason', 'too_big'],
    ]);
    expect(problem(await issue({ reason: '   ' }))).toStrictEqual([400, 'reason_required']);
    expect(problem(await issue({ reason: undefined }))).toStrictEqual([400, 'reason_required']);
  });

  it('dates: now and a past time are created; one second ahead is date_in_future; 2026-02-30 is invalid', async () => {
    expect((await issue({ issued_at: NOW })).status).toBe(201);
    expect(problem(await issue({ issued_at: '2026-10-05T10:00:01+06:30' }))).toStrictEqual([
      422,
      'date_in_future',
    ]);
    expect((await issue({ issued_at: '2026-09-28T09:00:00+06:30' })).status).toBe(201);
    const bad = await issue({ repayment_start_date: '2026-02-30' });
    expect([bad.status, bad.body.code, bad.body.errors[0].field]).toStrictEqual([
      400,
      'validation',
      'repayment_start_date',
    ]);
  });

  it('an unknown employee and a missing kind are 400 on their field, and write nothing', async () => {
    const unknown = await issue({ employee_id: '00000000-0000-4000-8000-000000000999' });
    expect([unknown.status, unknown.body.code, unknown.body.errors[0].field]).toStrictEqual([
      400,
      'validation',
      'employee_id',
    ]);
    const missing = await issue({ kind: undefined });
    expect([missing.status, missing.body.errors[0].field]).toStrictEqual([400, 'kind']);
    expect(await rows()).toBe(0);
  });
});

describe('the issue (spec "An advance or loan is issued outside the drawer…")', () => {
  it("Ko Aung's 50,000 advance is 201 with every member", async () => {
    const res = await issue({}, '0199a3f2-0000-4000-8000-0000000000a1');
    expect(res.status).toBe(201);
    const receivable = receivableSchema.parse(res.body);
    expect(receivable).toMatchObject({
      employee: { id: employees.E004 },
      kind: 1,
      principal_amount: 50_000,
      installment_amount: null,
      repayment_start_date: null,
      status: 1,
      settled_at: null,
      cash_out_id: null,
      reason: 'October rent',
      repaid_amount: 0,
      pending_deduction_amount: 0,
      balance_amount: 50_000,
      repayments: [],
      issued_by: { user_id: FIXTURE_IDS.users.E001 },
    });
    expect(new Date(receivable.issued_at).getTime()).toBe(new Date(NOW).getTime());
    const stored = await s.prisma.employee_receivables.findUniqueOrThrow({
      where: { id: receivable.id },
    });
    expect(stored.client_request_id).toBe('0199a3f2-0000-4000-8000-0000000000a1');
  });

  it("Ko Htet's 60,000 loan keeps its instalment and start date", async () => {
    const res = await issue({
      employee_id: employees.E006,
      kind: ReceivableKind.STAFF_LOAN,
      principal_amount: 60_000,
      installment_amount: 20_000,
      repayment_start_date: '2026-11-01',
    });
    expect([res.status, res.body.kind, res.body.installment_amount]).toStrictEqual([
      201, 2, 20_000,
    ]);
    expect(res.body.repayment_start_date).toBe('2026-11-01');
  });

  it('two kinds and a second advance for one employee are allowed, each with its own balance', async () => {
    await issue();
    const loan = await issue({ kind: ReceivableKind.STAFF_LOAN, principal_amount: 30_000 });
    const second = await issue({ principal_amount: 20_000 });
    expect([loan.status, loan.body.balance_amount]).toStrictEqual([201, 30_000]);
    expect([second.status, second.body.balance_amount]).toStrictEqual([201, 20_000]);
    expect(await rows()).toBe(3);
  });

  it('U Kyaw Zin for himself is 422 self_issue, before the status check, and writes nothing', async () => {
    const res = await issue({ employee_id: employees.E001 });
    expect(problem(res)).toStrictEqual([422, 'self_issue']);
    expect(await rows()).toBe(0);
  });

  it('Ko Naing (INACTIVE) is 422 employee_inactive; Ma Thida (user INVITED) is 201', async () => {
    expect(problem(await issue({ employee_id: employees.E009 }))).toStrictEqual([
      422,
      'employee_inactive',
    ]);
    expect((await issue({ employee_id: employees.E008 })).status).toBe(201);
    expect(await rows()).toBe(1);
  });

  it('Ma Hnin as "Advance issuer" issues to U Kyaw Zin: 201 (the guard is the own employee only)', async () => {
    const res = await api.post('E002', '', body({ employee_id: employees.E001 }), randomUUID());
    expect(res.status).toBe(201);
  });

  it('a Manager without receivable.issue is 403 forbidden', async () => {
    const res = await api.post('E003', '', body(), randomUUID());
    expect([res.status, res.body.code]).toStrictEqual([403, 'forbidden']);
  });
});

describe('idempotency (spec "Issuing is idempotent…")', () => {
  it('a double tap: 201, then 200 with Idempotent-Replayed and the same id; one row', async () => {
    const key = randomUUID();
    const created = await issue({}, key);
    const again = await issue({}, key);
    expect([created.status, again.status]).toStrictEqual([201, 200]);
    expect(again.headers['idempotent-replayed']).toBe('true');
    expect(again.body.id).toBe(created.body.id);
    expect(await rows()).toBe(1);
  });

  it('no key is 400 idempotency_key_required', async () => {
    const res = await api.post('E001', '', body());
    expect(problem(res)).toStrictEqual([400, 'idempotency_key_required']);
  });

  it('the same key with another amount is 422 idempotency_mismatch and the row is unchanged', async () => {
    const key = randomUUID();
    await issue({}, key);
    const res = await issue({ principal_amount: 60_000 }, key);
    expect(problem(res)).toStrictEqual([422, 'idempotency_mismatch']);
    expect((await s.prisma.employee_receivables.findFirstOrThrow()).principal_amount).toBe(50_000n);
  });

  it('two connections with one key: one row, one 201, the other 200 or 409', async () => {
    const key = randomUUID();
    const [a, b] = await Promise.all([issue({}, key), issue({}, key)]);
    const statuses = [a.status, b.status].sort();
    expect(statuses[0]).toBe(201);
    expect([200, 409]).toContain(statuses[1]);
    expect(await rows()).toBe(1);
  });

  it('a refused request leaves no key behind: the same key then creates the row', async () => {
    const key = randomUUID();
    expect(problem(await issue({ employee_id: employees.E009 }, key))).toStrictEqual([
      422,
      'employee_inactive',
    ]);
    expect((await issue({}, key)).status).toBe(201);
    expect(await rows()).toBe(1);
  });
});
