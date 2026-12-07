import { EmployeeStatus, RevokeReason, ScopeType, UserStatus, businessDateOf } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { DomainEvents } from '../src/common/events/domain-events.js';
import { BackgroundTasks } from '../src/common/http/background-tasks.js';
import { createPerson, testCompany } from './helpers/people.js';
import { assignRole } from './helpers/roles.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-employee-management tasks 5.1 – 5.3 — organization spec "A status change needs employee.delete in
// scope…", "Leaving ends the open assignments, signs the person out and disables the login…" and "The
// last active company admin cannot be switched off" (P1.EMP.05 · P1-RULE-04 · P1-RULE-12 · P1-RULE-14 ·
// design D3 / D7). Monday 05/Oct/2026, 5:00 PM MMT. The seed's only company admin is U Kyaw Zin; the
// admin tests act through Ma Hnin / Ko Htet (company-scope "Staff editor") so that no caller switches off
// the session they are using.
const E = FIXTURE_IDS.employees;
const U = FIXTURE_IDS.users;
const { B1, B3 } = FIXTURE_IDS.branches;
type Caller = { readonly cookie: string };
const ROLE_CODES = ['role.view', 'role.create', 'role.update', 'role.delete', 'role.assign'];
let t: SeededApp;
let kyawZin: Caller;
let hnin: Caller;
const raised: { name: string; payload: Record<string, unknown> }[] = [];

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T17:00:00+06:30') });
  [kyawZin, hnin] = await Promise.all([t.signIn('E001'), t.signIn('E002')]);
  const events = t.app.get(DomainEvents);
  for (const name of ['employee.deactivated', 'auth.session_revoked']) {
    events.on(name, (event) => {
      raised.push({ name: event.name, payload: { ...event.payload } });
    });
  }
});
afterAll(async () => {
  await t.close();
});

const setStatus = (id: string, body: object, caller: Caller = kyawZin) =>
  t.http.post(`/api/v1/employees/${id}/status`).set('Cookie', caller.cookie).send(body);
const rowsOf = (res: { headers: Record<string, unknown> }) =>
  t.prisma.audit_events.findMany({ where: { request_id: res.headers['x-request-id'] as string } });
const day = (value: Date | null) => (value === null ? null : businessDateOf(value));
const staffEditor = (employeeId: string, scope: ScopeType, branchIds?: readonly string[]) =>
  assignRole(t.prisma, {
    name: 'Staff editor',
    employeeId,
    codes: ['employee.view', 'employee.delete'],
    scope,
    ...(branchIds === undefined ? {} : { branchIds }),
  });

describe('add-employee-management · organization · A status change needs employee.delete in scope', () => {
  it('Scenario: Who may — Ma Hnin without the code, then with "Staff editor" for B3 only', async () => {
    const without = await setStatus(E.E005, { status: 0 }, hnin);
    expect([without.status, without.body.code]).toStrictEqual([403, 'forbidden']);
    expect(without.body.context).toMatchObject({ required: 'employee.delete' });

    await staffEditor(E.E002, ScopeType.BRANCHES, [B3]);
    // Ko Htet works at B1: outside the scope, so the action is 403.
    const outside = await setStatus(E.E006, { status: 0 }, hnin);
    expect([outside.status, outside.body.code]).toStrictEqual([403, 'forbidden']);
    expect((await t.prisma.employees.findUniqueOrThrow({ where: { id: E.E006 } })).status).toBe(1);

    const inside = await setStatus(E.E004, { status: 0 }, hnin); // Ko Aung, B3
    expect(inside.status).toBe(200);
    expect(inside.body).toMatchObject({ id: E.E004, status: 0, warnings: [] });
  });

  it('Scenario: The same status twice is 200 and writes nothing', async () => {
    raised.length = 0;
    const res = await setStatus(E.E009, { status: 0 }); // Ko Naing is already INACTIVE
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: E.E009, status: 0 });
    await t.app.get(BackgroundTasks).drain();
    expect(await rowsOf(res)).toHaveLength(0);
    expect(raised).toStrictEqual([]);
  });

  it('Scenario: Values and reason length', async () => {
    const bad = await setStatus(E.E007, { status: 4 });
    expect(bad.status).toBe(400);
    expect(bad.body.errors[0]).toMatchObject({ field: 'status', code: 'invalid_value' });
    const long = await setStatus(E.E007, { status: 1, reason: 'x'.repeat(501) });
    expect(long.status).toBe(400);
    expect(long.body.errors[0]).toStrictEqual({
      field: 'reason',
      code: 'too_big',
      params: { maximum: 500 },
    });
    const ok = await setStatus(E.E007, { status: 1, reason: 'x'.repeat(500) });
    expect(ok.status).toBe(200);
  });

  it('Scenario: An unknown employee is 404', async () => {
    const res = await setStatus('0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e70', { status: 0 });
    expect([res.status, res.body.code]).toStrictEqual([404, 'not_found']);
  });
});

describe('add-employee-management · organization · Leaving ends the open assignments and the login', () => {
  it('Scenario: Ko Min leaves today — status, user, assignment, sessions, events, audit', async () => {
    const phone = await t.signIn('E005');
    const laptop = await t.signIn('E005');
    raised.length = 0;
    const res = await setStatus(E.E005, { status: 2, reason: 'Moved to another city' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 2, user: { status: 0 }, warnings: [] });
    await t.app.get(BackgroundTasks).drain();

    expect((await t.prisma.users.findUniqueOrThrow({ where: { id: U.E005 } })).status).toBe(
      UserStatus.DISABLED,
    );
    const assignment = await t.prisma.employee_branches.findFirstOrThrow({
      where: { employee_id: E.E005, branch_id: B3 },
    });
    expect(day(assignment.effective_to)).toBe('2026-10-05');
    const sessions = await t.prisma.user_sessions.findMany({ where: { user_id: U.E005 } });
    expect(sessions.length).toBeGreaterThanOrEqual(2);
    for (const session of sessions) {
      expect(session).toMatchObject({
        revoke_reason: RevokeReason.ACCOUNT_INACTIVE,
        revoked_by_user_id: U.E001,
      });
      expect(session.revoked_at).toStrictEqual(new Date('2026-10-05T17:00:00+06:30'));
    }
    const rows = await rowsOf(res);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      action: 'employee.status',
      reason: 'Moved to another city',
      actor_user_id: U.E001,
      before_data: { status: EmployeeStatus.ACTIVE },
      after_data: { status: EmployeeStatus.RESIGNED },
    });
    expect(raised.filter((e) => e.name === 'employee.deactivated')).toStrictEqual([
      { name: 'employee.deactivated', payload: { employee_id: E.E005, user_id: U.E005 } },
    ]);
    const revoked = raised.filter((e) => e.name === 'auth.session_revoked');
    expect(revoked).toHaveLength(sessions.length);
    expect(revoked.every((e) => e.payload.revoke_reason === RevokeReason.ACCOUNT_INACTIVE)).toBe(
      true,
    );

    for (const person of [phone, laptop]) {
      const next = await t.http.get('/api/v1/me').set('Cookie', person.cookie);
      expect(next.status).toBe(401);
      expect(next.body).toMatchObject({ code: 'session_revoked', reason: 4 });
    }
  });

  it('Scenario: A later end date — the status changes at once, the assignment ends on that date', async () => {
    const res = await setStatus(E.E007, { status: 3, effective_date: '2026-10-31' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 3 });
    const rows = await t.prisma.employee_branches.findMany({ where: { employee_id: E.E007 } });
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.map((row) => day(row.effective_to))).not.toContain(null);
    expect(rows.map((row) => day(row.effective_to))).toContain('2026-10-31');
    expect((await t.prisma.employees.findUniqueOrThrow({ where: { id: E.E007 } })).status).toBe(3);
  });

  it('Scenario: A date before the assignment started is 400 and nothing changes', async () => {
    const company = await testCompany(t.prisma);
    const person = await createPerson(t.prisma, company, {
      branches: [{ id: B3, from: '2026-09-01' }],
    });
    const res = await setStatus(person.employeeId, { status: 2, effective_date: '2026-08-31' });
    expect(res.status).toBe(400);
    expect(res.body.errors[0]).toStrictEqual({
      field: 'effective_date',
      code: 'too_small',
      params: { minimum: '2026-09-01' },
    });
    expect(
      (await t.prisma.employees.findUniqueOrThrow({ where: { id: person.employeeId } })).status,
    ).toBe(EmployeeStatus.ACTIVE);
    const row = await t.prisma.employee_branches.findFirstOrThrow({
      where: { employee_id: person.employeeId },
    });
    expect(row.effective_to).toBeNull();
    const session = await t.prisma.user_sessions.findUniqueOrThrow({
      where: { id: person.sessionId },
    });
    expect(session.revoked_at).toBeNull();
  });

  it('Scenario: A closed assignment is left alone', async () => {
    const res = await setStatus(E.E009, { status: 3 }); // Ko Naing, B3 ended 30/Sep
    expect(res.status).toBe(200);
    const row = await t.prisma.employee_branches.findFirstOrThrow({
      where: { employee_id: E.E009, branch_id: B3 },
    });
    expect(day(row.effective_to)).toBe('2026-09-30');
  });

  it('Scenario: Several branches — Ma Khin has both assignments ended', async () => {
    const company = await testCompany(t.prisma);
    const khin = await createPerson(t.prisma, company, {
      branches: [
        { id: B1, from: '2026-09-01' },
        { id: B3, from: '2026-09-01' },
      ],
    });
    const res = await setStatus(khin.employeeId, { status: 0 });
    expect(res.status).toBe(200);
    const rows = await t.prisma.employee_branches.findMany({
      where: { employee_id: khin.employeeId },
    });
    expect(rows.map((r) => day(r.effective_to))).toStrictEqual(['2026-10-05', '2026-10-05']);
  });
});

describe('add-employee-management · organization · The last active company admin cannot be switched off', () => {
  const adminOf = (employeeId: string) =>
    assignRole(t.prisma, {
      name: 'Company admin',
      employeeId,
      codes: ROLE_CODES,
      scope: ScopeType.COMPANY,
    });

  beforeAll(async () => {
    // Ma Hnin and Ko Htet can switch people off at company scope (never admins themselves).
    await staffEditor(E.E002, ScopeType.COMPANY);
    await staffEditor(E.E006, ScopeType.COMPANY);
  });

  it('Scenario: A manager is not an admin', async () => {
    const res = await setStatus(E.E003, { status: 2 }); // Ko Zaw, a Manager at that point
    expect(res.status).toBe(200);
    await t.prisma.employees.update({ where: { id: E.E003 }, data: { status: 1 } });
    await t.prisma.users.update({ where: { id: U.E003 }, data: { status: UserStatus.INVITED } });
  });

  it('Scenario: The only admin — himself, and by another caller', async () => {
    raised.length = 0;
    const self = await setStatus(E.E001, { status: 0 });
    expect([self.status, self.body.code]).toStrictEqual([409, 'last_admin']);
    const other = await setStatus(E.E001, { status: 0 }, hnin);
    expect([other.status, other.body.code]).toStrictEqual([409, 'last_admin']);
    expect((await t.prisma.employees.findUniqueOrThrow({ where: { id: E.E001 } })).status).toBe(1);
    expect(await rowsOf(self)).toHaveLength(0);
    await t.app.get(BackgroundTasks).drain();
    expect(raised).toStrictEqual([]);
    // Still signed in: nothing was revoked.
    expect((await t.http.get('/api/v1/me').set('Cookie', kyawZin.cookie)).status).toBe(200);
  });

  it('Scenario: An INVITED second admin counts (P1-RULE-14), then the first may leave', async () => {
    // Ko Zaw's user is INVITED (set by the previous scenario).
    const assignment = await adminOf(E.E003);
    const res = await setStatus(E.E001, { status: 0 }, hnin);
    expect(res.status).toBe(200);
    expect((await t.prisma.employees.findUniqueOrThrow({ where: { id: E.E001 } })).status).toBe(0);
    // Put the first admin back for the next scenarios, and remove Ko Zaw's admin role.
    await t.prisma.employees.update({ where: { id: E.E001 }, data: { status: 1 } });
    await t.prisma.users.update({ where: { id: U.E001 }, data: { status: UserStatus.ACTIVE } });
    await t.prisma.employee_roles.update({
      where: { id: assignment.assignmentId },
      data: { revoked_at: new Date('2026-10-05T17:05:00+06:30') },
    });
  });

  it('Scenario: A second admin is allowed, then the first is refused', async () => {
    const assignment = await adminOf(E.E003);
    const second = await setStatus(E.E003, { status: 0 }, hnin);
    expect(second.status).toBe(200);
    const first = await setStatus(E.E001, { status: 0 }, hnin);
    expect([first.status, first.body.code]).toStrictEqual([409, 'last_admin']);
    await t.prisma.employee_roles.update({
      where: { id: assignment.assignmentId },
      data: { revoked_at: new Date('2026-10-05T17:06:00+06:30') },
    });
  });

  it('Scenario: Two admins at once — one 200 and one 409', async () => {
    await t.prisma.employees.update({ where: { id: E.E003 }, data: { status: 1 } });
    await adminOf(E.E003);
    const htet = await t.signIn('E006');
    const results = await Promise.all([
      setStatus(E.E001, { status: 0 }, hnin),
      setStatus(E.E003, { status: 0 }, htet),
    ]);
    expect(results.map((r) => r.status).sort()).toStrictEqual([200, 409]);
    expect(results.find((r) => r.status === 409)?.body.code).toBe('last_admin');
    const active = await t.prisma.employees.count({
      where: { id: { in: [E.E001, E.E003] }, status: 1 },
    });
    expect(active).toBe(1);
  });
});
