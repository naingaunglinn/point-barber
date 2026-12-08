import { PERMISSIONS, ScopeType } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { RoleDirectory } from '../src/modules/people/roles/role-directory.js';
import { expectQueryCount } from './helpers/query-count.js';
import { assignRole } from './helpers/roles.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-role-permission-matrix tasks 2.1 and 2.3 — access spec "The permission catalogue is read from the
// database…", "The role list shows each role with its codes…" and "One role is read with its permission
// set" (P1.PERM.01 · P1.RL.01 · P1.RL.03 · design D2 / D7 · RM3). Monday 05/Oct/2026, 9:30 AM MMT.
// Departure: the seeded test database holds the whole catalogue of `permissions.json`, not the 21 codes of the
// Part 1 test catalogue (design D11 says so itself for the e2e), so totals are read from the database or from
// the file and the scenarios name only the codes they need.
const E = FIXTURE_IDS.employees;
const { B3 } = FIXTURE_IDS.branches;
const UNKNOWN = '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e70';
type Caller = { readonly cookie: string };
let t: SeededApp;
let kyawZin: Caller;
let hnin: Caller;
let aung: Caller;
let min: Caller;
let roleIds: Record<string, string>;

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T09:30:00+06:30') });
  [kyawZin, hnin, aung, min] = await Promise.all([
    t.signIn('E001'),
    t.signIn('E002'),
    t.signIn('E004'),
    t.signIn('E005'),
  ]);
  // Ko Min holds only the test role "Team viewer": employee.view and branch.view at B3.
  await assignRole(t.prisma, {
    name: 'Team viewer',
    employeeId: E.E005,
    codes: ['employee.view', 'branch.view'],
    scope: ScopeType.BRANCHES,
    branchIds: [B3],
  });
  const seeded = await t.prisma.roles.findMany({
    where: { name_en: { in: ['Admin', 'Manager', 'Barber'] } },
    select: { id: true, name_en: true },
  });
  roleIds = Object.fromEntries(seeded.map((role) => [role.name_en ?? '', role.id]));
});
afterAll(async () => {
  await t.close();
});

const get = (path: string, caller?: Caller) => {
  const request = t.http.get(`/api/v1${path}`);
  return caller === undefined ? request : request.set('Cookie', caller.cookie);
};

describe('add-role-permission-matrix · access · Who may read the catalogue and the roles', () => {
  it.each(['/permissions', '/roles'])(
    'Scenario: %s — the admin and a branch manager (role.assign) read it; Ko Min through employee.view',
    async (path) => {
      expect((await get(path, kyawZin)).status).toBe(200);
      expect((await get(path, hnin)).status).toBe(200);
      expect((await get(path, min)).status).toBe(200);
    },
  );

  it.each(['/permissions', '/roles'])(
    'Scenario: %s — a barber has no code: 403 forbidden naming role.view; signed out is 401',
    async (path) => {
      const res = await get(path, aung);
      expect([res.status, res.body.code]).toStrictEqual([403, 'forbidden']);
      expect(res.body.context).toMatchObject({ required: 'role.view' });
      expect((await get(path)).status).toBe(401);
    },
  );

  it('Scenario: One role — role.view⁺ reads it, employee.view alone is 403, unknown id 404, signed out 401', async () => {
    const barber = `/roles/${roleIds.Barber}`;
    expect((await get(barber, kyawZin)).status).toBe(200);
    expect((await get(barber, hnin)).status).toBe(200); // role.assign is a code of module `role`
    const viewer = await get(barber, min);
    expect([viewer.status, viewer.body.code]).toStrictEqual([403, 'forbidden']);
    expect(viewer.body.context).toMatchObject({ required: 'role.view' });
    const unknown = await get(`/roles/${UNKNOWN}`, kyawZin);
    expect([unknown.status, unknown.body.code]).toStrictEqual([404, 'not_found']);
    expect((await get('/roles/not-a-uuid', kyawZin)).status).toBe(404);
    expect((await get(barber)).status).toBe(401);
  });
});

describe('add-role-permission-matrix · access · The permission catalogue', () => {
  it('Scenario: The admin reads every non-archived code with its kind and level, ordered by module and code', async () => {
    const res = await get('/permissions', kyawZin);
    expect(res.status).toBe(200);
    const items = res.body.items as { code: string; module: string; kind: string; level: string }[];
    // A row of the table with no entry in `permissions.json` (the fixture codes of other tests) is not listed.
    const known = new Set<string>(PERMISSIONS.map((entry) => entry.code));
    const stored = (
      await t.prisma.permissions.findMany({ where: { archived_at: null }, select: { code: true } })
    ).filter((row) => known.has(row.code));
    expect(items).toHaveLength(stored.length);
    const keys = items.map((item) => `${item.module}\u0000${item.code}`);
    expect(keys).toStrictEqual([...keys].sort());
    const byCode = new Map(items.map((item) => [item.code, item]));
    expect(byCode.get('role.assign')).toMatchObject({
      module: 'role',
      action: 'assign',
      kind: 'special',
      level: 'branch',
    });
    expect(byCode.get('settings.view')).toMatchObject({ kind: 'crud', level: 'mixed' });
    expect(byCode.get('branch.create')).toMatchObject({ kind: 'crud', level: 'company' });
    // kind and level are the file's, for every code of it.
    for (const entry of PERMISSIONS) {
      expect(byCode.get(entry.code), entry.code).toMatchObject({
        kind: entry.kind,
        level: entry.level,
      });
    }
  });

  it('Scenario: An archived code is not listed', async () => {
    await t.prisma.permissions.update({
      where: { code: 'stock.view' },
      data: { archived_at: new Date('2026-10-05T09:00:00+06:30') },
    });
    const res = await get('/permissions', kyawZin);
    const codes = (res.body.items as { code: string }[]).map((item) => item.code);
    expect(codes).not.toContain('stock.view');
    expect(codes).toContain('stock.update');
    await t.prisma.permissions.update({
      where: { code: 'stock.view' },
      data: { archived_at: null },
    });
  });
});

describe('add-role-permission-matrix · access · The role list and the role detail', () => {
  it('Scenario: The admin lists the seed roles in created_at order with their codes and active assignments', async () => {
    const res = await get('/roles', kyawZin);
    expect(res.status).toBe(200);
    const items = res.body.items as {
      id: string;
      name_en: string;
      status: number;
      permission_codes: string[];
      active_assignments: number;
      archived_at: string | null;
      updated_at: string;
    }[];
    // The order is `created_at`, then `id` (RM3): the same as the table's.
    const order = await t.prisma.roles.findMany({
      where: { archived_at: null },
      orderBy: [{ created_at: 'asc' }, { id: 'asc' }],
      select: { id: true },
    });
    expect(items.map((role) => role.id)).toStrictEqual(order.map((role) => role.id));
    const named = (name: string) => items.find((role) => role.name_en === name);
    const [admin, manager, barber] = [named('Admin'), named('Manager'), named('Barber')];
    const stored = await t.prisma.permissions.count({ where: { archived_at: null } });
    expect(admin?.permission_codes).toHaveLength(stored);
    expect(admin?.active_assignments).toBe(1);
    expect(manager?.active_assignments).toBe(2);
    expect(manager?.permission_codes).toStrictEqual(
      expect.arrayContaining([
        'branch.view',
        'employee.rating_update',
        'employee.view',
        'role.assign',
        'settings.update',
        'settings.view',
      ]),
    );
    expect(barber?.status).toBe(1);
    expect(barber?.archived_at).toBeNull();
    expect(barber?.updated_at).toMatch(/\+06:30$/);
    for (const role of items) {
      expect(role.permission_codes).toStrictEqual([...role.permission_codes].sort());
      const open = await t.prisma.employee_roles.count({
        where: { role_id: role.id, revoked_at: null },
      });
      expect(role.active_assignments, role.name_en).toBe(open);
    }
  });

  it("Scenario: A leaver's open assignment is counted, and not after it is revoked", async () => {
    // Ko Naing (INACTIVE) still holds his Barber assignment, unrevoked (as P1.EMP.05 leaves it).
    const naing = await t.prisma.employee_roles.findFirstOrThrow({
      where: { employee_id: E.E009, role_id: roleIds.Barber, revoked_at: null },
    });
    const before = (await get(`/roles/${roleIds.Barber}`, kyawZin)).body
      .active_assignments as number;
    await t.prisma.employee_roles.update({
      where: { id: naing.id },
      data: { revoked_at: new Date('2026-10-05T09:31:00+06:30') },
    });
    const after = (await get(`/roles/${roleIds.Barber}`, kyawZin)).body
      .active_assignments as number;
    expect([before - after]).toStrictEqual([1]);
    await t.prisma.employee_roles.update({ where: { id: naing.id }, data: { revoked_at: null } });
  });

  it('Scenario: Archived roles are hidden unless asked for — for a holder of employee.view too', async () => {
    const { roleId } = await assignRole(t.prisma, {
      name: 'Cashier',
      employeeId: E.E006,
      codes: ['employee.view', 'branch.view'],
      scope: ScopeType.BRANCHES,
      branchIds: [FIXTURE_IDS.branches.B1],
    });
    await t.prisma.roles.update({
      where: { id: roleId },
      data: { status: 0, archived_at: new Date('2026-10-05T09:30:00+06:30') },
    });
    const hidden = (await get('/roles', kyawZin)).body.items as { id: string }[];
    const shown = (await get('/roles?include_archived=true', kyawZin)).body.items as {
      id: string;
      status: number;
      archived_at: string | null;
    }[];
    expect(hidden.map((role) => role.id)).not.toContain(roleId);
    expect(shown.length).toBe(hidden.length + 1);
    expect(shown.at(-1)).toMatchObject({
      id: roleId,
      status: 0,
      archived_at: '2026-10-05T09:30:00+06:30',
    });
    // Ko Min holds only employee.view: the Roles tab needs the names of archived roles (reading 8).
    const viewer = await get('/roles?include_archived=true', min);
    expect(viewer.status).toBe(200);
    expect((viewer.body.items as { id: string }[]).map((role) => role.id)).toContain(roleId);
    // An archived role is readable by id, with archived_at set.
    const detail = await get(`/roles/${roleId}`, kyawZin);
    expect([detail.status, detail.body.archived_at]).toStrictEqual([
      200,
      '2026-10-05T09:30:00+06:30',
    ]);
    expect((await get('/roles?include_archived=maybe', kyawZin)).status).toBe(400);
  });

  it('Scenario: The admin reads Manager — its codes and its two holders', async () => {
    const res = await get(`/roles/${roleIds.Manager}`, kyawZin);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ name_en: 'Manager', active_assignments: 2 });
    expect(res.body.permission_codes).toStrictEqual(
      [...(res.body.permission_codes as string[])].sort(),
    );
  });

  it('Scenario: The list is three queries however many roles there are (D7)', async () => {
    const directory = t.app.get(RoleDirectory);
    const { count } = await expectQueryCount(() => directory.list(true), 3);
    expect(count).toBe(3);
  });
});
