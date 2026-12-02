import { AuditSource, EmployeeReceivableStatus, ReceivableKind, ScopeType } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { buildCashOut, buildReceivable } from './builders/receivables.js';
import { type ReceivablesHttp, receivablesHttp } from './helpers/receivables-http.js';
import { assignRole } from './helpers/roles.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-receivables tasks 4.1 – 4.2 and the PATCH part of 4.11 — PATCH /v1/receivables/{id} (P5.RCV.04):
// the instalment, the start date and the reason; refusals in the order of design D5; self_action and
// cash_out_linked (spec "The instalment, the start date and the reason… can be changed", "Nobody changes,
// repays or cancels their own receivable…"). Monday 05/Oct/2026 10:00 AM.
const { employees } = FIXTURE_IDS;

let s: SeededApp;
let api: ReceivablesHttp;
const ids: Record<string, string> = {};

beforeAll(async () => {
  s = await seededApp(new Date('2026-10-05T10:00:00+06:30'));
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
  ids.min = await buildReceivable(s.prisma, {
    employee_id: employees.E005,
    kind: ReceivableKind.STAFF_LOAN,
    principal_amount: 90_000,
    installment_amount: 30_000,
  });
  ids.aung = await buildReceivable(s.prisma, {
    employee_id: employees.E004,
    principal_amount: 30_000,
    reason: 'October rent',
  });
  ids.settled = await buildReceivable(s.prisma, {
    employee_id: employees.E006,
    principal_amount: 20_000,
    status: EmployeeReceivableStatus.SETTLED,
  });
  ids.cancelled = await buildReceivable(s.prisma, {
    employee_id: employees.E004,
    principal_amount: 10_000,
    status: EmployeeReceivableStatus.CANCELLED,
  });
});

const stamp = async (id: string): Promise<string> =>
  (await api.get('E001', `/${id}`)).body.updated_at as string;
const patch = async (id: string, change: Record<string, unknown>, expected?: string) =>
  api.patch('E001', `/${id}`, { expected_updated_at: expected ?? (await stamp(id)), ...change });
const audits = (id: string) =>
  s.prisma.audit_events.findMany({
    where: { action: 'receivable.update', entity_id: id, source: AuditSource.APP },
  });

describe('instalment and shape (spec "…can be changed")', () => {
  it('30,000 → 20,000: 200, a new updated_at and one audit row with before and after', async () => {
    const before = await stamp(ids.min as string);
    const res = await patch(ids.min as string, { installment_amount: 20_000 });
    expect([res.status, res.body.installment_amount]).toStrictEqual([200, 20_000]);
    expect(res.body.updated_at).not.toBe(before);
    const [row, ...more] = await audits(ids.min as string);
    expect(more).toHaveLength(0);
    expect([row?.before_data, row?.after_data]).toStrictEqual([
      { installment_amount: 30_000 },
      { installment_amount: 20_000 },
    ]);
  });

  it('null clears the instalment (the whole balance at the next payroll)', async () => {
    const res = await patch(ids.min as string, { installment_amount: null });
    expect([res.status, res.body.installment_amount]).toStrictEqual([200, null]);
  });

  it('90,001 on the 90,000 loan is 400 validation, installment_amount, too_big', async () => {
    const res = await patch(ids.min as string, { installment_amount: 90_001 });
    expect([res.status, res.body.code, res.body.errors[0]]).toMatchObject([
      400,
      'validation',
      { field: 'installment_amount', code: 'too_big' },
    ]);
  });

  it('the start date changes and clears', async () => {
    const set = await patch(ids.min as string, { repayment_start_date: '2026-11-01' });
    const cleared = await patch(ids.min as string, { repayment_start_date: null });
    expect([set.body.repayment_start_date, cleared.body.repayment_start_date]).toStrictEqual([
      '2026-11-01',
      null,
    ]);
  });

  it('the same instalment again is 200, updated_at stays and no audit row is written', async () => {
    const before = await stamp(ids.min as string);
    const res = await patch(ids.min as string, { installment_amount: 30_000 }, before);
    expect([res.status, res.body.updated_at]).toStrictEqual([200, before]);
    expect(await audits(ids.min as string)).toHaveLength(0);
  });

  it('a principal_amount member is 400 validation (never changed); a missing stamp too', async () => {
    const principal = await patch(ids.min as string, { principal_amount: 1 });
    const missing = await api.patch('E001', `/${ids.min}`, { installment_amount: 1 });
    expect([principal.status, principal.body.code]).toStrictEqual([400, 'validation']);
    expect([missing.status, missing.body.errors[0].field]).toStrictEqual([
      400,
      'expected_updated_at',
    ]);
  });

  it('Ko Zaw without receivable.issue is 403 and an unknown id is 404', async () => {
    const stampNow = await stamp(ids.min as string);
    const refused = await api.patch('E003', `/${ids.min}`, { expected_updated_at: stampNow });
    const unknown = await api.patch('E001', '/00000000-0000-4000-8000-000000000999', {
      expected_updated_at: stampNow,
    });
    expect([refused.status, unknown.status, unknown.body.code]).toStrictEqual([
      403,
      404,
      'not_found',
    ]);
  });
});

describe('refusals (spec "…can be changed", design D5 order)', () => {
  it('a stamp one millisecond older is 409 conflict and the row is unchanged', async () => {
    const stored = await stamp(ids.min as string);
    const older = new Date(new Date(stored).getTime() - 1).toISOString();
    const res = await patch(ids.min as string, { installment_amount: 20_000 }, older);
    expect([res.status, res.body.code]).toStrictEqual([409, 'conflict']);
    expect((await stamp(ids.min as string)) === stored).toBe(true);
  });

  it('SETTLED and CANCELLED are 409 invalid_transition with context.status 2 and 0', async () => {
    const settled = await patch(ids.settled as string, { installment_amount: 1_000 });
    const cancelled = await patch(ids.cancelled as string, { installment_amount: 1_000 });
    expect([settled.status, settled.body.code, settled.body.context]).toStrictEqual([
      409,
      'invalid_transition',
      { status: 2 },
    ]);
    expect(cancelled.body.context).toStrictEqual({ status: 0 });
  });

  it('an instalment above the principal on a CANCELLED 10,000 advance is 409, not 400', async () => {
    const res = await patch(ids.cancelled as string, { installment_amount: 10_001 });
    expect([res.status, res.body.code]).toStrictEqual([409, 'invalid_transition']);
  });
});

describe('the reason (spec "…and its reason when no cash out holds the note")', () => {
  it('a new text is 200 with one audit row holding the old and the new reason', async () => {
    const res = await patch(ids.aung as string, { reason: 'October rent, paid by KBZ' });
    expect([res.status, res.body.reason]).toStrictEqual([200, 'October rent, paid by KBZ']);
    const [row] = await audits(ids.aung as string);
    expect([row?.before_data, row?.after_data]).toStrictEqual([
      { reason: 'October rent' },
      { reason: 'October rent, paid by KBZ' },
    ]);
  });

  it('null and blank are 400 reason_required; 1,001 characters is 400 validation too_big', async () => {
    for (const reason of [null, '   ']) {
      const res = await patch(ids.aung as string, { reason });
      expect([res.status, res.body.code]).toStrictEqual([400, 'reason_required']);
    }
    const long = await patch(ids.aung as string, { reason: 'x'.repeat(1001) });
    expect([long.status, long.body.code, long.body.errors[0].code]).toStrictEqual([
      400,
      'validation',
      'too_big',
    ]);
  });
});

describe('a drawer-issued receivable (RV4 = B)', () => {
  const drawer = async () =>
    buildReceivable(s.prisma, {
      employee_id: employees.E004,
      principal_amount: 30_000,
      reason: 'Rent',
      cash_out_id: await buildCashOut(s.prisma, employees.E004, 30_000),
    });

  it('a reason text is 409 cash_out_linked with the cash_out_id; reason null is still reason_required', async () => {
    const id = await drawer();
    const linked = await patch(id, { reason: 'Rent and bus fare' });
    const stored = await s.prisma.employee_receivables.findUniqueOrThrow({ where: { id } });
    expect([linked.status, linked.body.code, linked.body.context]).toStrictEqual([
      409,
      'cash_out_linked',
      { cash_out_id: stored.cash_out_id },
    ]);
    expect(stored.reason).toBe('Rent');
    expect((await patch(id, { reason: null })).body.code).toBe('reason_required');
  });

  it('the instalment stays changeable, with no reason member', async () => {
    const id = await drawer();
    const res = await patch(id, { installment_amount: 10_000 });
    expect([res.status, res.body.installment_amount, res.body.reason]).toStrictEqual([
      200,
      10_000,
      'Rent',
    ]);
  });
});

describe('self_action (spec "Nobody changes, repays or cancels their own receivable")', () => {
  it('U Kyaw Zin on an advance issued to him is 422 self_action and nothing is written', async () => {
    const id = await buildReceivable(s.prisma, {
      employee_id: employees.E001,
      principal_amount: 20_000,
    });
    const res = await patch(id, { installment_amount: 5_000 });
    expect([res.status, res.body.code]).toStrictEqual([422, 'self_action']);
    expect(await audits(id)).toHaveLength(0);
  });

  it('Ma Hnin as "Advance issuer" changes the same advance: 200', async () => {
    const id = await buildReceivable(s.prisma, {
      employee_id: employees.E001,
      principal_amount: 20_000,
    });
    const res = await api.patch('E002', `/${id}`, {
      installment_amount: 5_000,
      expected_updated_at: await stamp(id),
    });
    expect([res.status, res.body.installment_amount]).toStrictEqual([200, 5_000]);
  });
});
