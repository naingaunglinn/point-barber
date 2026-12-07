import { PayrollRunStatus, ScopeType, businessDateOf } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { buildFinalizedRun } from './builders/commission.js';
import { buildSalary } from './builders/salaries.js';
import { assignRole } from './helpers/roles.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';
import { statementsOf } from './helpers/statements.js';

// add-salaries-pay-tab tasks 2.4 – 2.7, 2.9 and 2.17 (set side) — spec "Setting a salary inserts a row…",
// "The same start date updates the row in place…", "Amount, date and note are validated…", "A salary may not
// start on or before the end of the last finalized period", "Nobody changes their own pay" and "Each salary
// write leaves one audit row…" (P5.EPY.03 · P5-RULE-03 · P5-RULE-10 · P5-RULE-18 · P5-RULE-19). Monday
// 05/Oct/2026, 9:30 AM MMT. U Kyaw Zin is the Admin (E001); Ko Htet (E006) holds a "Payroll editor" role at
// company scope; Ko Zaw (E003) one at B1 only. Ko Min = E005, Ko Aung = E004, Ma Thida = E008.
type Caller = { readonly cookie: string };
type Body = Record<string, unknown>;
type Res = { status: number; body: Record<string, unknown>; headers: Record<string, unknown> };
let t: SeededApp;
let kyawZin: Caller;
let htet: Caller;
let zaw: Caller;
const { employees } = FIXTURE_IDS;
const ROLE = 'Payroll editor';

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T09:30:00+06:30') });
  [kyawZin, htet, zaw] = await Promise.all([t.signIn('E001'), t.signIn('E006'), t.signIn('E003')]);
  await assignRole(t.prisma, {
    name: ROLE,
    employeeId: employees.E006,
    codes: ['payroll.update'],
    scope: ScopeType.COMPANY,
  });
  await assignRole(t.prisma, {
    name: ROLE,
    employeeId: employees.E003,
    codes: ['payroll.update'],
    scope: ScopeType.BRANCHES,
    branchIds: [FIXTURE_IDS.branches.B1],
  });
});
afterAll(async () => {
  await t.close();
});
afterEach(async () => {
  // hard-delete: CG-TEST-09 — test rows only; audit_events is append-only and is not touched
  await t.prisma.employee_salaries.deleteMany({});
  // hard-delete: CG-TEST-09 — test rows only
  await t.prisma.payroll_runs.deleteMany({});
});

const set = (who: Caller, employee: string, body: Body): Promise<Res> =>
  t.http.post(`/api/v1/employees/${employee}/salaries`).set('Cookie', who.cookie).send(body);
const raise = (employee: string, amount: number, from: string, more: Body = {}) =>
  set(kyawZin, employee, { basic_salary_amount: amount, effective_from: from, ...more });
const rows = (employee: string) =>
  t.prisma.employee_salaries.findMany({
    where: { employee_id: employee, archived_at: null },
    orderBy: { effective_from: 'asc' },
  });
const dayOf = (day: Date | null) => (day === null ? null : businessDateOf(day));
const audits = (entityId: string, action = 'payroll.salary_set') =>
  t.prisma.audit_events.findMany({ where: { entity_id: entityId, action } });

describe('add-salaries-pay-tab · Setting a salary', () => {
  it('Scenario: A raise from 15/Oct — 201, the 01/Sep row ends 14/Oct, one audit row with branch NULL', async () => {
    const first = await buildSalary(t.prisma, {
      employee: 'E005',
      amount: 300_000,
      from: '2026-09-01',
    });
    const res = await raise(employees.E005, 350_000, '2026-10-15');
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      basic_salary_amount: 350_000,
      effective_from: '2026-10-15',
      effective_to: null,
      current: false,
      locked: false,
      set_by: { user_id: FIXTURE_IDS.users.E001 },
    });
    const stored = await rows(employees.E005);
    expect(stored.map((row) => dayOf(row.effective_to))).toStrictEqual(['2026-10-14', null]);
    const [audit, ...more] = await audits(res.body.id as string);
    expect(more).toHaveLength(0);
    expect(audit).toMatchObject({ branch_id: null, before_data: null });
    expect(audit?.after_data).toMatchObject({
      basic_salary_amount: 350_000,
      closed_previous: { id: first, effective_to: '2026-10-14' },
    });
  });

  it('Scenario: A first salary for a joiner — 201, open, nothing else changes', async () => {
    const res = await raise(employees.E008, 300_000, '2026-10-16');
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ effective_to: null, current: false, locked: false });
    expect(await rows(employees.E008)).toHaveLength(1);
  });

  it('Scenario: Between two rows — the new row ends 31/Oct and the first ends 14/Oct', async () => {
    await buildSalary(t.prisma, {
      employee: 'E005',
      amount: 300_000,
      from: '2026-09-01',
      to: '2026-10-31',
    });
    await buildSalary(t.prisma, { employee: 'E005', amount: 400_000, from: '2026-11-01' });
    const res = await raise(employees.E005, 350_000, '2026-10-15');
    expect(res.status).toBe(201);
    expect(res.body.effective_to).toBe('2026-10-31');
    const stored = await rows(employees.E005);
    expect(stored.map((row) => dayOf(row.effective_to))).toStrictEqual([
      '2026-10-14',
      '2026-10-31',
      null,
    ]);
  });

  it('Scenario: Before every row — the new row runs 10/Oct to 15/Oct', async () => {
    await buildSalary(t.prisma, { employee: 'E008', amount: 300_000, from: '2026-10-16' });
    const res = await raise(employees.E008, 280_000, '2026-10-10');
    expect(res.status).toBe(201);
    expect(res.body.effective_to).toBe('2026-10-15');
    expect((await rows(employees.E008)).map((row) => dayOf(row.effective_to))).toStrictEqual([
      '2026-10-15',
      null,
    ]);
  });

  it('Scenario: A branch-scope editor gets 403 company_scope_required and nothing is written', async () => {
    const res = await set(zaw, employees.E006, {
      basic_salary_amount: 1,
      effective_from: '2026-10-16',
    });
    expect([res.status, res.body.code]).toStrictEqual([403, 'company_scope_required']);
    expect(await rows(employees.E006)).toHaveLength(0);
  });

  it('Scenario: An unknown employee is 404 not_found', async () => {
    const res = await raise('0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e70', 1, '2026-10-16');
    expect([res.status, res.body.code]).toStrictEqual([404, 'not_found']);
  });

  it('Scenario: Archived rows never block a new row on their date', async () => {
    await buildSalary(t.prisma, {
      employee: 'E005',
      amount: 380_000,
      from: '2026-10-20',
      archive: { reason: 'Entered by mistake' },
    });
    const res = await raise(employees.E005, 360_000, '2026-10-20');
    expect(res.status).toBe(201);
  });
});

describe('add-salaries-pay-tab · The same start date updates in place', () => {
  it('Scenario: A correction is 200 with the same id, the identical repeat writes nothing', async () => {
    const created = await raise(employees.E005, 350_000, '2026-10-15', { note: 'Raise' });
    const fixed = await raise(employees.E005, 360_000, '2026-10-15');
    expect(fixed.status).toBe(200);
    expect(fixed.body).toMatchObject({
      id: created.body.id,
      basic_salary_amount: 360_000,
      note: 'Raise',
    });
    expect(await rows(employees.E005)).toHaveLength(1);
    const [update] = (await audits(created.body.id as string)).slice(-1);
    expect(update?.before_data).toMatchObject({ basic_salary_amount: 350_000 });
    const count = (await audits(created.body.id as string)).length;
    const repeat = await raise(employees.E005, 360_000, '2026-10-15');
    expect(repeat.status).toBe(200);
    expect(repeat.body.updated_at).toBe(fixed.body.updated_at);
    expect(await audits(created.body.id as string)).toHaveLength(count);
  });

  it('Scenario: The note survives an omitted member; null clears it', async () => {
    await raise(employees.E005, 350_000, '2026-10-15', { note: 'Raise' });
    expect((await raise(employees.E005, 365_000, '2026-10-15')).body.note).toBe('Raise');
    expect(
      (await raise(employees.E005, 365_000, '2026-10-15', { note: null })).body.note,
    ).toBeNull();
    expect(
      (await raise(employees.E005, 365_000, '2026-10-15', { note: '   ' })).body.note,
    ).toBeNull();
  });

  it('Scenario: A dated row ended by an earlier row keeps its end on update', async () => {
    await buildSalary(t.prisma, {
      employee: 'E005',
      amount: 300_000,
      from: '2026-09-01',
      to: '2026-10-31',
    });
    const res = await raise(employees.E005, 310_000, '2026-09-01');
    expect([res.status, res.body.effective_to]).toStrictEqual([200, '2026-10-31']);
  });
});

describe('add-salaries-pay-tab · Amount, date and note are validated', () => {
  it.each([
    [-1, 'too_small'],
    [300_000.5, 'invalid_type'],
    ['300000', 'invalid_type'],
    [9_007_199_254_740_992, 'too_big'],
  ])('Scenario: the amount %s is 400 validation (%s)', async (amount, code) => {
    const res = await raise(employees.E008, amount as number, '2026-10-16');
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({
      code: 'validation',
      errors: [{ field: 'basic_salary_amount', code }],
    });
    expect(await rows(employees.E008)).toHaveLength(0);
  });

  it('Scenario: 0 and the safe-integer ceiling are accepted', async () => {
    expect((await raise(employees.E008, 0, '2026-10-16')).status).toBe(201);
    expect((await raise(employees.E008, 9_007_199_254_740_991, '2026-11-16')).status).toBe(201);
  });

  it('Scenario: A date that does not exist, or none, is 400 on effective_from', async () => {
    for (const body of [
      { basic_salary_amount: 1, effective_from: '2026-02-30' },
      { basic_salary_amount: 1 },
    ]) {
      const res = await set(kyawZin, employees.E008, body);
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ errors: [{ field: 'effective_from' }] });
    }
  });

  it('Scenario: A note of 1,000 characters is accepted, 1,001 is too_big, Zawgyi is refused', async () => {
    expect((await raise(employees.E008, 1, '2026-10-16', { note: 'a'.repeat(1_000) })).status).toBe(
      201,
    );
    const long = await raise(employees.E008, 1, '2026-11-16', { note: 'a'.repeat(1_001) });
    expect(long.body).toMatchObject({ errors: [{ field: 'note', code: 'too_big' }] });
    const zawgyi = await raise(employees.E008, 1, '2026-11-16', {
      note: '\u1021\u1019\u103d\u1010\u1039 \u1043\u104a \u1005\u1019\u1039\u1038\u101e\u1015\u1039\u101c\u1019\u1039\u1038',
    });
    expect(zawgyi.body).toMatchObject({ code: 'zawgyi_text' });
  });
});

describe('add-salaries-pay-tab · A salary may not start on or before the end of the last finalized period', () => {
  const septemberLocked = async () => {
    await buildSalary(t.prisma, { employee: 'E005', amount: 300_000, from: '2026-09-01' });
    return buildFinalizedRun(t.prisma);
  };

  it.each(['2026-09-30', '2026-09-01'])(
    'Scenario: %s is 423 payroll_finalized with the full context',
    async (day) => {
      const run = await septemberLocked();
      const res = await raise(employees.E005, 350_000, day);
      expect(res.status).toBe(423);
      expect(res.body).toMatchObject({
        code: 'payroll_finalized',
        context: {
          employee_id: employees.E005,
          run_id: run,
          period: { start: '2026-09-01', end: '2026-09-30' },
          status: PayrollRunStatus.FINALIZED,
        },
      });
      expect(await rows(employees.E005)).toHaveLength(1);
    },
  );

  it('Scenario: The first open day is 201 and the locked row is closed on 30/Sep', async () => {
    await septemberLocked();
    const res = await raise(employees.E005, 350_000, '2026-10-01');
    expect(res.status).toBe(201);
    expect((await rows(employees.E005)).map((row) => dayOf(row.effective_to))).toStrictEqual([
      '2026-09-30',
      null,
    ]);
  });

  it('Scenario: An in-place update inside the lock is 423 and the row keeps 300,000', async () => {
    await septemberLocked();
    const res = await raise(employees.E005, 310_000, '2026-09-01');
    expect(res.status).toBe(423);
    expect((await rows(employees.E005))[0]?.basic_salary_amount).toBe(300_000n);
  });

  it('Scenario: A date in a gap before the latest run gets the latest run in the context', async () => {
    await septemberLocked();
    const custom = await buildFinalizedRun(t.prisma, { start: '2026-10-03', end: '2026-10-04' });
    const res = await raise(employees.E005, 350_000, '2026-10-01');
    expect(res.status).toBe(423);
    expect(res.body).toMatchObject({
      context: { run_id: custom, period: { start: '2026-10-03', end: '2026-10-04' } },
    });
  });

  it('Scenario: A DRAFT run is ignored, a PUBLISHED run counts', async () => {
    await buildFinalizedRun(t.prisma, { status: PayrollRunStatus.DRAFT });
    expect((await raise(employees.E008, 1, '2026-09-15')).status).toBe(201);
    await buildFinalizedRun(t.prisma, {
      start: '2026-10-01',
      end: '2026-10-31',
      status: PayrollRunStatus.PUBLISHED,
    });
    expect((await raise(employees.E008, 1, '2026-10-31')).status).toBe(423);
  });

  it('Scenario: A finalize wins the race — the waiting write answers 423 and writes nothing', async () => {
    const company = (await t.prisma.companies.findFirstOrThrow({ select: { id: true } })).id;
    let answer: Promise<Res> | undefined;
    await t.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`payroll:${company}`}, 0))`;
      // A supertest request is lazy: `.then` sends it now, so it reaches the lock while this one is held.
      answer = raise(employees.E008, 1, '2026-10-04').then((res) => res);
      let seen = false;
      // Well inside the 5,000 ms interactive-transaction timeout; a write that never waits fails here.
      for (let waited = 0; waited < 3_000 && !seen; waited += 25) {
        const [waiting] = await tx.$queryRaw<{ n: number }[]>`
          SELECT count(*)::int AS n FROM pg_locks WHERE locktype = 'advisory' AND NOT granted`;
        seen = (waiting?.n ?? 0) > 0;
        if (!seen) await new Promise((resolve) => setTimeout(resolve, 25));
      }
      if (!seen) throw new Error('the salary write never waited on the payroll lock');
      const at = new Date('2026-10-05T09:00:00+06:30');
      await tx.payroll_runs.create({
        data: {
          id: '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e71',
          company_id: company,
          period_start: new Date('2026-10-03T00:00:00Z'),
          period_end: new Date('2026-10-04T00:00:00Z'),
          status: PayrollRunStatus.FINALIZED,
          created_by_user_id: FIXTURE_IDS.users.E001,
          rules_snapshot: {},
          calculated_at: at,
          calculated_by_user_id: FIXTURE_IDS.users.E001,
          finalized_at: at,
          finalized_by_user_id: FIXTURE_IDS.users.E001,
        },
      });
    });
    const res = await (answer as Promise<Res>);
    expect([res.status, res.body.code]).toStrictEqual([423, 'payroll_finalized']);
    expect(await rows(employees.E008)).toHaveLength(0);
  });

  it('Scenario: The lock order of D1 — the shared payroll lock comes before the employee row', async () => {
    const sql = await statementsOf(() => raise(employees.E008, 1, '2026-10-16'));
    const lockAt = sql.findIndex((one) => one.includes('pg_advisory_xact_lock_shared'));
    const employeeAt = sql.findIndex(
      (one) => /FROM employees\b/.test(one) && one.includes('FOR UPDATE'),
    );
    const rowsAt = sql.findIndex(
      (one) => one.includes('employee_salaries') && one.includes('FOR UPDATE'),
    );
    expect(lockAt).toBeGreaterThanOrEqual(0);
    expect(lockAt).toBeLessThan(employeeAt);
    expect(employeeAt).toBeLessThan(rowsAt);
  });
});

describe('add-salaries-pay-tab · Nobody changes their own pay', () => {
  it('Scenario: The Admin sets his own salary — 422 self_action, nothing written, no audit row', async () => {
    const res = await raise(employees.E001, 500_000, '2026-10-16');
    expect([res.status, res.body.code]).toStrictEqual([422, 'self_action']);
    expect(await rows(employees.E001)).toHaveLength(0);
    const sent = await t.prisma.audit_events.findMany({
      where: { request_id: res.headers['x-request-id'] as string },
    });
    expect(sent).toHaveLength(0);
  });

  it('Scenario: Another holder does it — Ko Htet sets U Kyaw Zin and gets 201', async () => {
    const res = await set(htet, employees.E001, {
      basic_salary_amount: 500_000,
      effective_from: '2026-10-16',
    });
    expect(res.status).toBe(201);
  });

  it('Scenario: A branch-scope holder is refused first — 403 before the self check', async () => {
    const res = await set(zaw, employees.E003, {
      basic_salary_amount: 1,
      effective_from: '2026-10-16',
    });
    expect([res.status, res.body.code]).toStrictEqual([403, 'company_scope_required']);
  });
});
