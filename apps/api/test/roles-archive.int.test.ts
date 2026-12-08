import { ScopeType } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { ROLE_PERMISSIONS_SET } from '../src/modules/people/roles/roles.js';
import { assignRole } from './helpers/roles.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-role-permission-matrix tasks 4.5, 4.6 and 4.8 — "A role is archived only when no assignment is active", "The last
// company admin's role cannot be archived" and "A role code of the five cannot be removed from the last company admin's role"
// (P1.RL.05 / 06 · P1-RULE-09 / 12 · design D4 / D5 step 4 · reading 5 · RM1 = A). Monday 05/Oct/2026, 9:30 AM MMT. U Kyaw Zin
// is the only company admin of the seed; Ko Zaw gets the other assignments the scenarios need and loses them again.
const E = FIXTURE_IDS.employees;
type Caller = { readonly cookie: string };
const ROLE_CODES = ['role.view', 'role.create', 'role.update', 'role.delete', 'role.assign'];
let t: SeededApp;
let kyawZin: Caller;
let adminId: string;

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T09:30:00+06:30') });
  kyawZin = await t.signIn('E001');
  adminId = (await t.prisma.roles.findFirstOrThrow({ where: { name_en: 'Admin' } })).id;
});
afterAll(async () => {
  await t.close();
});

const archive = (id: string, caller: Caller = kyawZin) =>
  t.http.post(`/api/v1/roles/${id}/archive`).set('Cookie', caller.cookie).send({});
const put = (id: string, codes: readonly string[]) =>
  t.http
    .put(`/api/v1/roles/${id}/permissions`)
    .set('Cookie', kyawZin.cookie)
    .send({ permission_codes: codes });
const codesOf = async (roleId: string) =>
  (
    await t.prisma.role_permissions.findMany({
      where: { role_id: roleId },
      select: { permissions: { select: { code: true } } },
    })
  )
    .map((link) => link.permissions.code)
    .sort();
const auditOf = (res: { headers: Record<string, unknown> }) =>
  t.prisma.audit_events.findMany({ where: { request_id: res.headers['x-request-id'] as string } });
/** Gives Ko Zaw an unrevoked company-scope assignment of `roleId` and returns a function that revokes it. */
async function zawHolds(roleId: string): Promise<() => Promise<unknown>> {
  const row = await t.prisma.employee_roles.create({
    data: {
      id: crypto.randomUUID(),
      employee_id: E.E003,
      role_id: roleId,
      scope_type: ScopeType.COMPANY,
      assigned_at: new Date('2026-09-01T00:00:00+06:30'),
    },
  });
  return () =>
    t.prisma.employee_roles.update({
      where: { id: row.id },
      data: { revoked_at: new Date('2026-10-05T09:31:00+06:30') },
    });
}
async function newRole(name: string): Promise<string> {
  const res = await t.http
    .post('/api/v1/roles')
    .set('Cookie', kyawZin.cookie)
    .send({ name_mm: name, permission_codes: ['employee.view'] });
  expect(res.status).toBe(201);
  return (res.body as { id: string }).id;
}

describe('add-role-permission-matrix · access · A role is archived only when no assignment is active', () => {
  it('Scenario: An unused role is archived — 200, archived_at, one audit row; a second archive is 200 with none', async () => {
    const id = await newRole('အသုံးမပြု ၁');
    const res = await archive(id);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id, status: 0, archived_at: '2026-10-05T09:30:00+06:30' });
    expect(
      (await auditOf(res)).map((row) => [row.action, row.entity_id, row.branch_id]),
    ).toStrictEqual([['role.archive', id, null]]);
    const again = await archive(id);
    expect([again.status, again.body.archived_at]).toStrictEqual([
      200,
      '2026-10-05T09:30:00+06:30',
    ]);
    expect(await auditOf(again)).toHaveLength(0);
  });

  it('Scenario: A role with active assignments is role_in_use with their number; revoked ones do not count', async () => {
    const barber = await t.prisma.roles.findFirstOrThrow({ where: { name_en: 'Barber' } });
    const open = await t.prisma.employee_roles.count({
      where: { role_id: barber.id, revoked_at: null },
    });
    expect(open).toBeGreaterThan(0);
    const res = await archive(barber.id);
    expect([res.status, res.body.code, res.body.context]).toStrictEqual([
      409,
      'role_in_use',
      { active_assignments: open },
    ]);
    expect(
      (await t.prisma.roles.findUniqueOrThrow({ where: { id: barber.id } })).archived_at,
    ).toBeNull();
    expect(await auditOf(res)).toHaveLength(0);
    const { roleId, assignmentId } = await assignRole(t.prisma, {
      name: 'Short lived',
      employeeId: E.E003,
      codes: ['employee.view'],
      scope: ScopeType.COMPANY,
    });
    expect((await archive(roleId)).body).toMatchObject({
      code: 'role_in_use',
      context: { active_assignments: 1 },
    });
    await t.prisma.employee_roles.update({
      where: { id: assignmentId },
      data: { revoked_at: new Date('2026-10-05T09:31:00+06:30') },
    });
    expect((await archive(roleId)).status).toBe(200);
  });

  it('Scenario: An unknown id is 404; a branch-scope holder is refused by the code, not by the rule', async () => {
    expect((await archive('0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e70')).status).toBe(404);
    const hnin = await t.signIn('E002');
    expect((await archive(adminId, hnin)).status).toBe(403);
  });
});

describe("add-role-permission-matrix · access · The last company admin's role cannot be archived", () => {
  it('Scenario: The Admin role of the only admin is last_admin, not role_in_use', async () => {
    const res = await archive(adminId);
    expect([res.status, res.body.code]).toStrictEqual([409, 'last_admin']);
    expect(res.body.context).toBeUndefined();
  });

  it('Scenario: Ko Zaw also holding Admin — still last_admin (archiving takes the role from both)', async () => {
    const revoke = await zawHolds(adminId);
    expect((await archive(adminId)).body.code).toBe('last_admin');
    await revoke();
  });

  it('Scenario: Ko Zaw holding "Admin copy" — role_in_use with active_assignments of the Admin role', async () => {
    const copy = await assignRole(t.prisma, {
      name: 'Admin copy',
      employeeId: E.E003,
      codes: ROLE_CODES,
      scope: ScopeType.COMPANY,
    });
    const open = await t.prisma.employee_roles.count({
      where: { role_id: adminId, revoked_at: null },
    });
    const res = await archive(adminId);
    expect([res.status, res.body.code, res.body.context]).toStrictEqual([
      409,
      'role_in_use',
      { active_assignments: open },
    ]);
    await t.prisma.employee_roles.update({
      where: { id: copy.assignmentId },
      data: { revoked_at: new Date('2026-10-05T09:31:00+06:30') },
    });
  });

  it('Scenario: An unused admin-shaped role is archived', async () => {
    const id = await newRole('အက်ဒမင်ပုံစံ');
    expect((await put(id, ROLE_CODES)).status).toBe(200);
    expect((await archive(id)).status).toBe(200);
  });
});

describe('add-role-permission-matrix · access · A role code of the five cannot be removed from the last admin role', () => {
  it.each(ROLE_CODES)(
    'Scenario: removing %s from the only admin role is last_admin',
    async (code) => {
      const stored = await codesOf(adminId);
      const res = await put(
        adminId,
        stored.filter((one) => one !== code),
      );
      expect([res.status, res.body.code]).toStrictEqual([409, 'last_admin']);
      expect(await codesOf(adminId)).toStrictEqual(stored);
      expect(await auditOf(res)).toHaveLength(0);
    },
  );

  it('Scenario: removing branch.view is 200 and puts it back', async () => {
    const stored = await codesOf(adminId);
    const res = await put(
      adminId,
      stored.filter((one) => one !== 'branch.view'),
    );
    expect(res.status).toBe(200);
    expect((await auditOf(res)).map((row) => row.action)).toStrictEqual([ROLE_PERMISSIONS_SET]);
    expect((await put(adminId, stored)).status).toBe(200);
  });

  it('Scenario: Ko Zaw holding "Admin copy" — removing role.assign from Admin is 200; also holding Admin it is 409', async () => {
    const stored = await codesOf(adminId);
    const copy = await assignRole(t.prisma, {
      name: 'Admin copy',
      employeeId: E.E003,
      codes: ROLE_CODES,
      scope: ScopeType.COMPANY,
    });
    const without = stored.filter((one) => one !== 'role.assign');
    expect((await put(adminId, without)).status).toBe(200);
    // U Kyaw Zin no longer holds role.assign, so he is no company admin and cannot add it back: restore the row itself.
    const assign = await t.prisma.permissions.findUniqueOrThrow({ where: { code: 'role.assign' } });
    await t.prisma.role_permissions.create({
      data: { id: crypto.randomUUID(), role_id: adminId, permission_id: assign.id },
    });
    await t.prisma.employee_roles.update({
      where: { id: copy.assignmentId },
      data: { revoked_at: new Date('2026-10-05T09:31:00+06:30') },
    });
    const revoke = await zawHolds(adminId);
    expect((await put(adminId, without)).body.code).toBe('last_admin');
    await revoke();
  });
});
