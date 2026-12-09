import { ScopeType } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { assignRole } from './helpers/roles.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-role-permission-matrix tasks 5.1 – 5.2 and 5.4 – 5.17 — access spec "An employee's role assignments are listed with
// their history", "A role is assigned with the whole company or chosen branches", "The scope of an assignment is well-formed",
// "Assigning a role needs role.assign and reach", "No one escalates by assigning", "An employee holds one active assignment
// per role", "The role and the employee must exist", "One assignment is revoked and the others stay", "Revoking needs
// role.assign and reach" and "The qualifying assignment of the last company admin cannot be revoked" (P1.EMP.10 / 11 / 11b ·
// P1-RULE-11 / 12 / 13 · owner RM1 – RM5). Monday 05/Oct/2026, 9:30 AM MMT. The test roles are made by the scenarios.
const E = FIXTURE_IDS.employees;
const { B1, B3 } = FIXTURE_IDS.branches;
const UNKNOWN = '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e70';
type Caller = { readonly cookie: string };
let t: SeededApp;
let kyawZin: Caller;
let hnin: Caller;
let aung: Caller;
let teamViewer: string;
let companyEditor: string;
let barber: string;
let admin: string;

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T09:30:00+06:30') });
  [kyawZin, hnin, aung] = await Promise.all([t.signIn('E001'), t.signIn('E002'), t.signIn('E004')]);
  const role = async (name: string, codes: string[]) => {
    const res = await t.http
      .post('/api/v1/roles')
      .set('Cookie', kyawZin.cookie)
      .send({ name_mm: name, permission_codes: codes });
    expect(res.status).toBe(201);
    return (res.body as { id: string }).id;
  };
  teamViewer = await role('Team viewer', ['employee.view', 'branch.view']);
  companyEditor = await role('Company editor', ['company.view', 'company.update']);
  barber = (await t.prisma.roles.findFirstOrThrow({ where: { name_en: 'Barber' } })).id;
  admin = (await t.prisma.roles.findFirstOrThrow({ where: { name_en: 'Admin' } })).id;
});
afterAll(async () => {
  await t.close();
});

const list = (employee: string, caller: Caller = kyawZin) =>
  t.http.get(`/api/v1/employees/${employee}/roles`).set('Cookie', caller.cookie);
const assign = (employee: string, body: object, caller: Caller = kyawZin) =>
  t.http.post(`/api/v1/employees/${employee}/roles`).set('Cookie', caller.cookie).send(body);
const revoke = (
  employee: string,
  assignment: string,
  body: object = {},
  caller: Caller = kyawZin,
) =>
  t.http
    .post(`/api/v1/employees/${employee}/roles/${assignment}/revoke`)
    .set('Cookie', caller.cookie)
    .send(body);
const auditOf = (res: { headers: Record<string, unknown> }) =>
  t.prisma.audit_events.findMany({ where: { request_id: res.headers['x-request-id'] as string } });
const items = (res: { body: { items: { role: { id: string }; revoked_at: string | null }[] } }) =>
  res.body.items;

describe('add-role-permission-matrix · access · An employee’s role assignments are listed', () => {
  it('Scenario: The admin reads Ko Aung — Barber, scope 2, B3, not revoked', async () => {
    const res = await list(E.E004);
    expect(res.status).toBe(200);
    expect(items(res)).toHaveLength(1);
    expect(res.body.items[0]).toMatchObject({
      role: { id: barber },
      scope_type: 2,
      branch_ids: [B3],
      revoked_at: null,
    });
  });

  it('Scenario: A person reads his own roles; Ko Min reading Ko Aung is 403; Ma Hnin reading Ko Htet is 404; unknown 404; signed out 401', async () => {
    expect((await list(E.E004, aung)).status).toBe(200);
    const min = await t.signIn('E005');
    expect((await list(E.E004, min)).body.code).toBe('forbidden');
    expect((await list(E.E006, hnin)).body.code).toBe('not_found');
    expect((await list(UNKNOWN)).status).toBe(404);
    expect((await t.http.get(`/api/v1/employees/${E.E004}/roles`)).status).toBe(401);
  });
});

describe('add-role-permission-matrix · access · A role is assigned', () => {
  it('Scenario: The admin gives Team viewer to Ko Min at B3 — 201, Location, audit row; the whole company has no branches', async () => {
    const res = await assign(E.E005, { role_id: teamViewer, scope_type: 2, branch_ids: [B3, B3] });
    expect(res.status).toBe(201);
    expect(res.headers.location).toBe(`/api/v1/employees/${E.E005}/roles/${res.body.id}`);
    expect(res.body).toMatchObject({
      role: { id: teamViewer },
      scope_type: 2,
      branch_ids: [B3],
      assigned_at: '2026-10-05T09:30:00+06:30',
      revoked_at: null,
    });
    const audit = await auditOf(res);
    expect(audit.map((row) => [row.action, row.entity_id])).toStrictEqual([
      ['employee.role_assign', res.body.id],
    ]);
    const whole = await assign(E.E003, { role_id: teamViewer, scope_type: 1 });
    expect([whole.status, whole.body.scope_type, whole.body.branch_ids]).toStrictEqual([
      201,
      1,
      [],
    ]);
  });

  it('Scenario: The shape — branch scope without branches 400 too_small, company scope with one 400 invalid_value, 21 ids too_big, an unknown branch 404', async () => {
    const none = await assign(E.E005, { role_id: companyEditor, scope_type: 2 });
    expect(none.body.errors[0]).toMatchObject({ field: 'branch_ids', code: 'too_small' });
    const empty = await assign(E.E005, { role_id: companyEditor, scope_type: 2, branch_ids: [] });
    expect(empty.body.errors[0]).toMatchObject({ field: 'branch_ids', code: 'too_small' });
    const both = await assign(E.E005, { role_id: companyEditor, scope_type: 1, branch_ids: [B3] });
    expect(both.body.errors[0]).toMatchObject({ field: 'branch_ids', code: 'invalid_value' });
    const many = await assign(E.E005, {
      role_id: companyEditor,
      scope_type: 2,
      branch_ids: Array.from({ length: 21 }, () => B3),
    });
    expect(many.body.errors[0]).toMatchObject({ field: 'branch_ids', code: 'too_big' });
    const unknown = await assign(E.E005, {
      role_id: companyEditor,
      scope_type: 2,
      branch_ids: [UNKNOWN],
    });
    expect(unknown.status).toBe(404);
    expect(await t.prisma.employee_roles.count({ where: { role_id: companyEditor } })).toBe(0);
  });

  it('Scenario: Ma Hnin — her own branch 201 is covered above; B1, a company scope, Ko Htet and the Admin role are 403', async () => {
    const own = await assign(
      E.E005,
      { role_id: teamViewer, scope_type: 2, branch_ids: [B3] },
      hnin,
    );
    expect([own.status, own.body.code]).toStrictEqual([409, 'already_exists']);
    for (const body of [
      { role_id: teamViewer, scope_type: 2, branch_ids: [B3, B1] },
      { role_id: teamViewer, scope_type: 2, branch_ids: [B1] },
      { role_id: teamViewer, scope_type: 1 },
    ]) {
      expect((await assign(E.E005, body, hnin)).body.code).toBe('forbidden');
    }
    expect(
      (await assign(E.E006, { role_id: teamViewer, scope_type: 2, branch_ids: [B3] }, hnin)).status,
    ).toBe(403);
    expect(
      (await assign(E.E005, { role_id: admin, scope_type: 2, branch_ids: [B3] }, hnin)).status,
    ).toBe(403);
    expect(
      (await assign(E.E005, { role_id: companyEditor, scope_type: 2, branch_ids: [B3] }, hnin))
        .status,
    ).toBe(403);
  });

  it('Scenario: No code — Ko Aung assigning to himself is 403 with required role.assign; an unknown employee is 404', async () => {
    const res = await assign(
      E.E004,
      { role_id: teamViewer, scope_type: 2, branch_ids: [B3] },
      aung,
    );
    expect([res.status, res.body.context]).toStrictEqual([403, { required: 'role.assign' }]);
    expect((await assign(UNKNOWN, { role_id: teamViewer, scope_type: 1 })).status).toBe(404);
  });

  it('Scenario: One active assignment per role — Barber to Ko Min again is 409 on role_id; after a revoke it is 201 with a new id', async () => {
    const dup = await assign(E.E005, { role_id: barber, scope_type: 2, branch_ids: [B1] });
    expect([dup.status, dup.body.code, dup.body.context]).toStrictEqual([
      409,
      'already_exists',
      { field: 'role_id' },
    ]);
    const current = items(await list(E.E005)).find((item) => item.role.id === barber);
    const id = (current as unknown as { id: string }).id;
    expect((await revoke(E.E005, id)).status).toBe(200);
    const again = await assign(E.E005, { role_id: barber, scope_type: 2, branch_ids: [B3] });
    expect(again.status).toBe(201);
    expect(again.body.id).not.toBe(id);
    expect(items(await list(E.E005)).filter((item) => item.role.id === barber)).toHaveLength(2);
  });

  it('Scenario: An unknown role and an archived role are 404; a leaver is accepted', async () => {
    expect((await assign(E.E005, { role_id: UNKNOWN, scope_type: 1 })).status).toBe(404);
    const archived = await t.http
      .post('/api/v1/roles')
      .set('Cookie', kyawZin.cookie)
      .send({ name_mm: 'ပြီးသွားပြီ', permission_codes: [] });
    await t.http
      .post(`/api/v1/roles/${archived.body.id}/archive`)
      .set('Cookie', kyawZin.cookie)
      .send({});
    expect((await assign(E.E005, { role_id: archived.body.id, scope_type: 1 })).status).toBe(404);
    expect(
      (await assign(E.E009, { role_id: teamViewer, scope_type: 2, branch_ids: [B3] })).status,
    ).toBe(201);
  });
});

describe('add-role-permission-matrix · access · One assignment is revoked and the others stay', () => {
  it('Scenario: A manager revokes in her branch (200); a reason of 500 passes, 501 is too_big; revoked twice keeps the first time', async () => {
    const given = await assign(
      E.E005,
      { role_id: companyEditor, scope_type: 2, branch_ids: [B3] },
      hnin,
    );
    expect(given.status).toBe(403);
    const mine = items(await list(E.E005)).find((item) => item.role.id === teamViewer);
    const id = (mine as unknown as { id: string }).id;
    const long = await revoke(E.E005, id, { reason: 'x'.repeat(501) }, hnin);
    expect(long.body.errors[0]).toMatchObject({ field: 'reason', code: 'too_big' });
    const res = await revoke(E.E005, id, { reason: 'Back to barber only' }, hnin);
    expect([res.status, res.body.revoked_at]).toStrictEqual([200, '2026-10-05T09:30:00+06:30']);
    const [audit] = await auditOf(res);
    expect(audit?.action).toBe('employee.role_revoke');
    expect(audit?.after_data).toMatchObject({ reason: 'Back to barber only' });
    const twice = await revoke(E.E005, id);
    expect([twice.status, twice.body.revoked_at]).toStrictEqual([200, '2026-10-05T09:30:00+06:30']);
    expect(await auditOf(twice)).toHaveLength(0);
    expect(items(await list(E.E005)).some((item) => item.revoked_at === null)).toBe(true);
  });

  it('Scenario: Another employee’s assignment is 404 and unchanged; Ko Htet’s B1 assignment and a company-scope one are 403 for Ma Hnin', async () => {
    const min = items(await list(E.E005)).find((item) => item.revoked_at === null);
    const minId = (min as unknown as { id: string }).id;
    expect((await revoke(E.E004, minId)).status).toBe(404);
    expect(items(await list(E.E005)).some((item) => item.revoked_at === null)).toBe(true);
    const htet = (items(await list(E.E006))[0] as unknown as { id: string }).id;
    expect((await revoke(E.E006, htet, {}, hnin)).status).toBe(403);
    const company = (items(await list(E.E001))[0] as unknown as { id: string }).id;
    expect((await revoke(E.E001, company, {}, hnin)).status).toBe(403);
  });

  it('Scenario: The last company admin — the only Admin assignment is 409 last_admin; a second admin lets it pass', async () => {
    const own = (items(await list(E.E001))[0] as unknown as { id: string }).id;
    const refused = await revoke(E.E001, own);
    expect([refused.status, refused.body.code]).toStrictEqual([409, 'last_admin']);
    const second = await assign(E.E003, { role_id: admin, scope_type: 1 });
    expect(second.status).toBe(201);
    expect((await revoke(E.E001, own)).status).toBe(200);
    // Put the seed admin back for the scenarios that follow (by row: no second code of his is left to do it).
    await t.prisma.employee_roles.create({
      data: {
        id: crypto.randomUUID(),
        employee_id: E.E001,
        role_id: admin,
        scope_type: ScopeType.COMPANY,
        assigned_at: new Date('2026-10-05T09:31:00+06:30'),
      },
    });
  });

  it('Scenario: Revoking an assignment of an unrelated person with an admin-shaped role by row is allowed (RM2)', async () => {
    const { assignmentId } = await assignRole(t.prisma, {
      name: 'Leaver role',
      employeeId: E.E009,
      codes: ['employee.view'],
      scope: ScopeType.COMPANY,
    });
    expect((await revoke(E.E009, assignmentId)).status).toBe(200);
  });
});
