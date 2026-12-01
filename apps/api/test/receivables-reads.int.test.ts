import {
  EmployeeReceivableStatus,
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
import { assignRole } from './helpers/roles.js';
import { type FixturePerson, type SeededApp, seededApp } from './helpers/seeded.js';

// add-receivables tasks 2.6 / 2.7 — P5.RCV.01 / 02 / 08: the access matrix, the filters, the cursor,
// the detail and the self read (spec "Receivable reads need…", "The receivable list is private…",
// "The receivable detail…", "An employee sees only their own…"). Monday 05/Oct/2026 10:00 AM;
// U Kyaw Zin is the Admin, Ma Hnin the Manager of B3, Ko Zaw the Manager of B1, Ko Aung a Barber.
const { B1 } = FIXTURE_IDS.branches;
const { E002, E003, E004, E005, E006 } = FIXTURE_IDS.employees;
const API = '/api/v1/receivables';
const UNKNOWN = '00000000-0000-4000-8000-000000000999';

let s: SeededApp;
const cookies = new Map<FixturePerson, string>();
const ids: Record<string, string> = {};

beforeAll(async () => {
  s = await seededApp(new Date('2026-10-05T10:00:00+06:30'));
  await assignRole(s.prisma, {
    name: 'Payroll viewer',
    employeeId: E003,
    codes: ['payroll.view'],
    scope: ScopeType.BRANCHES,
    branchIds: [B1],
  });
  await assignRole(s.prisma, {
    name: 'Advance issuer',
    employeeId: E002,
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
  ids.aung = await buildReceivable(s.prisma, {
    employee_id: E004,
    principal_amount: 50_000,
    issued_at: '2026-10-05T09:30:00',
  });
  ids.min = await buildReceivable(s.prisma, {
    employee_id: E005,
    kind: ReceivableKind.STAFF_LOAN,
    principal_amount: 90_000,
    installment_amount: 30_000,
    issued_at: '2026-08-20T10:00:00',
  });
  ids.htet = await buildReceivable(s.prisma, {
    employee_id: E006,
    principal_amount: 20_000,
    issued_at: '2026-07-10T10:00:00',
    status: EmployeeReceivableStatus.SETTLED,
  });
  ids.cancelled = await buildReceivable(s.prisma, {
    employee_id: E004,
    principal_amount: 10_000,
    issued_at: '2026-09-01T10:00:00',
    status: EmployeeReceivableStatus.CANCELLED,
  });
});

const get = async (who: FixturePerson, path: string) => {
  const cookie = cookies.get(who) ?? (await s.signIn(who)).cookie;
  cookies.set(who, cookie);
  return s.http.get(path).set('Cookie', cookie);
};
const idsOf = (res: { body: { items: { id: string }[] } }) => res.body.items.map((i) => i.id);

describe('access (spec "Receivable reads need payroll.view⁺")', () => {
  it('U Kyaw Zin lists: 200 with { items, next_cursor, total: null }', async () => {
    const res = await get('E001', API);
    expect([res.status, res.body.next_cursor, res.body.total]).toStrictEqual([200, null, null]);
  });

  it('Ma Hnin (Manager, also "Advance issuer") is 403 forbidden with context.required payroll.view on list and detail', async () => {
    for (const path of [API, `${API}/${ids.aung}`]) {
      const res = await get('E002', path);
      expect([res.status, res.body.code, res.body.context]).toStrictEqual([
        403,
        'forbidden',
        { required: 'payroll.view' },
      ]);
    }
  });

  it('Ko Zaw (payroll.view at B1 only) is 403 company_scope_required on list and detail', async () => {
    for (const path of [API, `${API}/${ids.aung}`]) {
      const res = await get('E003', path);
      expect([res.status, res.body.code]).toStrictEqual([403, 'company_scope_required']);
    }
  });
});

describe('filters and the cursor (spec "The receivable list is private…")', () => {
  it('the default shows ACTIVE only, newest first', async () => {
    expect(idsOf(await get('E001', API))).toStrictEqual([ids.aung, ids.min]);
  });

  it('repeated status values', async () => {
    expect(idsOf(await get('E001', `${API}?status=0&status=2`))).toStrictEqual([
      ids.cancelled,
      ids.htet,
    ]);
  });

  it('the employee_id and kind filters, in separate requests', async () => {
    expect(idsOf(await get('E001', `${API}?employee_id=${E005}`))).toStrictEqual([ids.min]);
    expect(idsOf(await get('E001', `${API}?kind=2`))).toStrictEqual([ids.min]);
  });

  it('the cursor over Ko Aung with limit=1', async () => {
    const query = `?employee_id=${E004}&status=0&status=1&limit=1`;
    const first = await get('E001', `${API}${query}`);
    expect(idsOf(first)).toStrictEqual([ids.aung]);
    expect(first.body.next_cursor).toEqual(expect.any(String));
    const second = await get('E001', `${API}${query}&cursor=${first.body.next_cursor}`);
    expect([idsOf(second), second.body.next_cursor]).toStrictEqual([[ids.cancelled], null]);
  });

  it('limit 100 is 200; 101 and 0 are 400 validation on limit', async () => {
    expect((await get('E001', `${API}?limit=100`)).status).toBe(200);
    for (const limit of [101, 0]) {
      const res = await get('E001', `${API}?limit=${limit}`);
      expect([res.status, res.body.code, res.body.errors[0].field]).toStrictEqual([
        400,
        'validation',
        'limit',
      ]);
    }
  });
});

describe('the detail (spec "The receivable detail…")', () => {
  it('lists a payroll and a cash repayment with their source; balance 40,000', async () => {
    await buildReceivablePayroll(s.prisma, {
      receivable_id: ids.min as string,
      employee_id: E005,
      run_status: PayrollRunStatus.PAID,
      line_amount: 30_000,
      repaid: true,
    });
    await buildCashRepayment(s.prisma, ids.min as string, 20_000);
    const res = await get('E001', `${API}/${ids.min}`);
    expect(res.status).toBe(200);
    const body = res.body as {
      repayments: {
        source: string;
        amount: number;
        period_start: string | null;
        run_id: string | null;
      }[];
    } & Record<string, unknown>;
    expect(body.repayments.map((r) => [r.source, r.amount])).toStrictEqual([
      ['payroll', 30_000],
      ['cash', 20_000],
    ]);
    expect(body.repayments[0]?.period_start).toBe('2026-09-01');
    expect(body.repayments[1]?.run_id).toBeNull();
    expect([body.repaid_amount, body.pending_deduction_amount, body.balance_amount]).toStrictEqual([
      50_000, 0, 40_000,
    ]);
  });

  it('an unknown id is 404 not_found', async () => {
    const res = await get('E001', `${API}/${UNKNOWN}`);
    expect([res.status, res.body.code]).toStrictEqual([404, 'not_found']);
  });
});

describe('GET /v1/me/receivables (spec "An employee sees only their own…")', () => {
  it('Ko Aung sees both his rows, 50,000 first, and the employee_id parameter is ignored', async () => {
    const res = await get('E004', `/api/v1/me/receivables?employee_id=${E005}`);
    expect(res.status).toBe(200);
    expect(idsOf(res)).toStrictEqual([ids.aung, ids.cancelled]);
    expect(res.body.items[0].balance_amount).toBe(50_000);
    expect(res.body.items[1].balance_amount).toBe(0);
  });

  it('Ma Hnin, with none of her own, gets an empty list', async () => {
    const res = await get('E002', '/api/v1/me/receivables');
    expect([res.status, res.body.items]).toStrictEqual([200, []]);
  });
});
