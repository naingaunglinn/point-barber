import { ScopeType } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { assignRole } from './helpers/roles.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-role-permission-matrix tasks 3.1 – 3.5, 3.7, 3.10, 3.12 and 3.14 — access spec "A role is created…",
// "A role name is unique…", "A permission set holds only existing, active and distinct codes…", "Role
// writes are company master…", "Only a company admin may put into a role a code they do not hold",
// "A role is renamed and described", "The permission set is replaced whole…", "An archived role is
// history" (P1.RL.02 / 04 / 05 · P1-RULE-12 / 13 · design D3 / D5 · RM4 – RM6). Monday 05/Oct/2026,
// 9:30 AM MMT. Departure: the database holds the whole `permissions.json` catalogue, so no total of
// codes is asserted (see roles-read.int.test.ts).
const E = FIXTURE_IDS.employees;
const { B1 } = FIXTURE_IDS.branches;
const UNKNOWN = '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e70';
const ARCHIVED_AT = '2026-10-05T09:30:00+06:30';
type Caller = { readonly cookie: string };
let t: SeededApp;
let kyawZin: Caller;
let hnin: Caller;
let zaw: Caller;
let htet: Caller;

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T09:30:00+06:30') });
  [kyawZin, hnin, zaw, htet] = await Promise.all([
    t.signIn('E001'),
    t.signIn('E002'),
    t.signIn('E003'),
    t.signIn('E006'),
  ]);
  // The test role "Role builder": the four write codes. Ko Zaw (Manager at B1) holds it at company scope,
  // Ko Htet at B1 only.
  const builder = ['role.view', 'role.create', 'role.update', 'role.delete'];
  await assignRole(t.prisma, {
    name: 'Role builder',
    employeeId: E.E003,
    codes: builder,
    scope: ScopeType.COMPANY,
  });
  await assignRole(t.prisma, {
    name: 'Role builder',
    employeeId: E.E006,
    codes: builder,
    scope: ScopeType.BRANCHES,
    branchIds: [B1],
  });
});
afterAll(async () => {
  await t.close();
});

const post = (body: object, caller: Caller = kyawZin) =>
  t.http.post('/api/v1/roles').set('Cookie', caller.cookie).send(body);
const patch = (id: string, body: object, caller: Caller = kyawZin) =>
  t.http.patch(`/api/v1/roles/${id}`).set('Cookie', caller.cookie).send(body);
const put = (id: string, codes: readonly string[], caller: Caller = kyawZin) =>
  t.http
    .put(`/api/v1/roles/${id}/permissions`)
    .set('Cookie', caller.cookie)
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
const rolesNamed = (name: string) => t.prisma.roles.count({ where: { name_mm: name } });
const auditOf = (res: { headers: Record<string, unknown> }) =>
  t.prisma.audit_events.findMany({ where: { request_id: res.headers['x-request-id'] as string } });
let cashierSeq = 0;
const createCashier = async (extra: object = {}) => {
  const res = await post({
    name_mm: `ငွေကိုင် ${(cashierSeq += 1)}`,
    name_en: 'Cashier',
    permission_codes: ['employee.view', 'branch.view'],
    ...extra,
  });
  expect(res.status).toBe(201);
  return res.body as { id: string; name_mm: string };
};

describe('add-role-permission-matrix · access · A role is created', () => {
  it('Scenario: The admin creates Cashier — 201, Location, rows, audit row without a branch', async () => {
    const res = await post({
      name_mm: 'ငွေကိုင်',
      name_en: 'Cashier',
      permission_codes: ['employee.view', 'branch.view'],
    });
    expect(res.status).toBe(201);
    expect(res.headers.location).toBe(`/api/v1/roles/${res.body.id}`);
    expect(res.body).toMatchObject({
      name_mm: 'ငွေကိုင်',
      status: 1,
      permission_codes: ['branch.view', 'employee.view'],
      active_assignments: 0,
      archived_at: null,
    });
    expect(await codesOf(res.body.id)).toStrictEqual(['branch.view', 'employee.view']);
    const rows = await auditOf(res);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      action: 'role.create',
      entity_type: 'roles',
      entity_id: res.body.id,
      branch_id: null,
    });
  });

  it('Scenario: An empty set is valid; a blank optional text is stored as NULL', async () => {
    const res = await post({ name_mm: 'ဧည့်ကြိုသူ', name_en: '  ', permission_codes: [] });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ permission_codes: [], name_en: null });
  });

  it('Scenario: Name length at the limit and one past it; a blank name', async () => {
    const ok = await post({ name_mm: 'က'.repeat(100), permission_codes: [] });
    expect(ok.status).toBe(201);
    const before = await t.prisma.roles.count();
    const long = await post({ name_mm: 'ခ'.repeat(101), permission_codes: [] });
    expect(long.status).toBe(400);
    expect(long.body.errors[0]).toStrictEqual({
      field: 'name_mm',
      code: 'too_big',
      params: { maximum: 100 },
    });
    const blank = await post({ name_mm: '   ', permission_codes: [] });
    expect(blank.body.errors[0]).toStrictEqual({
      field: 'name_mm',
      code: 'too_small',
      params: { minimum: 1 },
    });
    expect(await t.prisma.roles.count()).toBe(before);
  });

  it('Scenario: Description length 1,000 / 1,001', async () => {
    const ok = await post({
      name_mm: 'ဖော်ပြချက် ၁',
      description_en: 'a'.repeat(1000),
      permission_codes: [],
    });
    expect(ok.status).toBe(201);
    const long = await post({
      name_mm: 'ဖော်ပြချက် ၂',
      description_en: 'a'.repeat(1001),
      permission_codes: [],
    });
    expect(long.status).toBe(400);
    expect(long.body.errors[0]).toMatchObject({ code: 'too_big', params: { maximum: 1000 } });
  });

  it('Scenario: A Zawgyi name is refused as zawgyi_text and nothing is written', async () => {
    const zawgyi = 'အမွတ္ ၃၊ စမ္းသပ္လမ္း';
    const res = await post({ name_mm: zawgyi, permission_codes: [] });
    expect(res.status).toBe(400);
    expect(res.body.errors[0]).toStrictEqual({ field: 'name_mm', code: 'zawgyi_text' });
    expect(await rolesNamed(zawgyi)).toBe(0);
  });
});

describe('add-role-permission-matrix · access · A permission set holds only existing codes', () => {
  it('Scenario: An unknown code names itself in params.codes and no role exists', async () => {
    const res = await post({
      name_mm: 'မရှိတဲ့ code',
      permission_codes: ['employee.view', 'payroll.fly', 'payroll.glide'],
    });
    expect(res.status).toBe(400);
    expect(res.body.errors[0]).toStrictEqual({
      field: 'permission_codes',
      code: 'permission_unknown',
      params: { codes: ['payroll.fly', 'payroll.glide'] },
    });
    expect(await rolesNamed('မရှိတဲ့ code')).toBe(0);
  });

  it('Scenario: An archived code is unknown, in a set replacement too', async () => {
    const cashier = await createCashier();
    await t.prisma.permissions.update({
      where: { code: 'fixture.view' },
      data: { archived_at: new Date('2026-10-05T09:00:00+06:30') },
    });
    const res = await put(cashier.id, ['employee.view', 'fixture.view']);
    expect(res.status).toBe(400);
    expect(res.body.errors[0]).toMatchObject({
      code: 'permission_unknown',
      params: { codes: ['fixture.view'] },
    });
    expect(await codesOf(cashier.id)).toStrictEqual(['branch.view', 'employee.view']);
    await t.prisma.permissions.update({
      where: { code: 'fixture.view' },
      data: { archived_at: null },
    });
  });

  it('Scenario: A repeated code is invalid_value; 501 codes are too_big', async () => {
    const dup = await post({
      name_mm: 'ထပ်နေတဲ့ code',
      permission_codes: ['employee.view', 'employee.view'],
    });
    expect(dup.status).toBe(400);
    expect(dup.body.errors[0]).toMatchObject({ field: 'permission_codes', code: 'invalid_value' });
    const many = await post({
      name_mm: 'များလွန်း',
      permission_codes: Array.from(
        { length: 501 },
        (_, i) =>
          `module_${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))}.view`,
      ),
    });
    expect(many.body.errors[0]).toStrictEqual({
      field: 'permission_codes',
      code: 'too_big',
      params: { maximum: 500 },
    });
  });
});

describe('add-role-permission-matrix · access · A role name is unique among the non-archived roles', () => {
  it('Scenario: The seed name is taken (with spaces around it); the error names the field', async () => {
    const manager = await t.prisma.roles.findFirstOrThrow({ where: { name_en: 'Manager' } });
    const before = await t.prisma.roles.count();
    const res = await post({ name_mm: ` ${manager.name_mm} `, permission_codes: [] });
    expect([res.status, res.body.code]).toStrictEqual([409, 'already_exists']);
    expect(res.body.context).toMatchObject({ field: 'name_mm' });
    expect(await t.prisma.roles.count()).toBe(before);
  });

  it('Scenario: An archived name is free again', async () => {
    const first = await post({ name_mm: 'နာမည်ပြန်သုံး', permission_codes: [] });
    await t.prisma.roles.update({
      where: { id: first.body.id },
      data: { status: 0, archived_at: new Date('2026-10-05T09:30:00+06:30') },
    });
    const again = await post({ name_mm: 'နာမည်ပြန်သုံး', permission_codes: [] });
    expect(again.status).toBe(201);
    expect(await rolesNamed('နာမည်ပြန်သုံး')).toBe(2);
  });

  it('Scenario: Two creates at once — one 201, one 409', async () => {
    const body = { name_mm: 'ဆိုင်ကြီးကြပ်', permission_codes: [] };
    const [a, b] = await Promise.all([post(body, kyawZin), post(body, zaw)]);
    expect([a.status, b.status].sort()).toStrictEqual([201, 409]);
    expect(await rolesNamed('ဆိုင်ကြီးကြပ်')).toBe(1);
  });

  it('Scenario: A rename to a taken name keeps the old name', async () => {
    const cashier = await createCashier();
    const barber = await t.prisma.roles.findFirstOrThrow({ where: { name_en: 'Barber' } });
    const res = await patch(cashier.id, { name_mm: barber.name_mm });
    expect([res.status, res.body.code]).toStrictEqual([409, 'already_exists']);
    expect(res.body.context).toMatchObject({ field: 'name_mm' });
    expect((await t.prisma.roles.findUniqueOrThrow({ where: { id: cashier.id } })).name_mm).toBe(
      cashier.name_mm,
    );
  });
});

describe('add-role-permission-matrix · access · Role writes are company master', () => {
  it('Scenario: The admin may write — 201, 200, 200', async () => {
    const cashier = await createCashier();
    expect((await patch(cashier.id, { name_en: 'Front desk' })).status).toBe(200);
    expect((await put(cashier.id, ['employee.view'])).status).toBe(200);
  });

  it('Scenario: A role builder at company scope may create', async () => {
    const res = await post({ name_mm: 'ကြီးကြပ်ရေး', permission_codes: ['employee.view'] }, zaw);
    expect(res.status).toBe(201);
  });

  it('Scenario: A role builder at branch scope is refused on every write, and nothing is written', async () => {
    const cashier = await createCashier();
    const before = await t.prisma.roles.count();
    const create = await post({ name_mm: 'ဆိုင်ခွဲကနေ', permission_codes: [] }, htet);
    expect([create.status, create.body.code]).toStrictEqual([403, 'company_scope_required']);
    const rename = await patch(cashier.id, { name_en: 'Nope' }, htet);
    expect([rename.status, rename.body.code]).toStrictEqual([403, 'company_scope_required']);
    const replace = await put(cashier.id, [], htet);
    expect([replace.status, replace.body.code]).toStrictEqual([403, 'company_scope_required']);
    expect(await t.prisma.roles.count()).toBe(before);
    expect(await codesOf(cashier.id)).toStrictEqual(['branch.view', 'employee.view']);
  });

  it('Scenario: A manager has no write code — 403 forbidden naming it', async () => {
    const cashier = await createCashier();
    const create = await post({ name_mm: 'မန်နေဂျာက', permission_codes: [] }, hnin);
    expect([create.status, create.body.code]).toStrictEqual([403, 'forbidden']);
    expect(create.body.context).toMatchObject({ required: 'role.create' });
    const rename = await patch(cashier.id, { name_en: 'Nope' }, hnin);
    expect(rename.body.context).toMatchObject({ required: 'role.update' });
    expect((await put(cashier.id, [], hnin)).body.context).toMatchObject({
      required: 'role.update',
    });
  });
});

describe('add-role-permission-matrix · access · A role is renamed and described', () => {
  it('Scenario: Rename and describe, clear a text; updated_at moves; one audit row with the changed members', async () => {
    const cashier = await createCashier();
    const res = await patch(cashier.id, {
      name_en: 'Cashier (front desk)',
      description_en: 'Takes payments at the desk',
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      name_mm: cashier.name_mm,
      name_en: 'Cashier (front desk)',
      description_en: 'Takes payments at the desk',
    });
    expect(res.body.updated_at).toMatch(/\+06:30$/);
    const rows = await auditOf(res);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      action: 'role.update',
      branch_id: null,
      before_data: { name_en: 'Cashier', description_en: null },
      after_data: { name_en: 'Cashier (front desk)', description_en: 'Takes payments at the desk' },
    });
    const cleared = await patch(cashier.id, { description_en: null });
    expect(cleared.body.description_en).toBeNull();
  });

  it('Scenario: name_mm cannot be null; a permission member is ignored', async () => {
    const cashier = await createCashier();
    const bad = await patch(cashier.id, { name_mm: null });
    expect(bad.status).toBe(400);
    expect(bad.body.errors[0]).toMatchObject({ field: 'name_mm', code: 'invalid_type' });
    const ignored = await patch(cashier.id, { name_en: 'Cashier', permission_codes: [] });
    expect(ignored.status).toBe(200);
    expect(await codesOf(cashier.id)).toStrictEqual(['branch.view', 'employee.view']);
  });

  it('Scenario: An unchanged repeat is 200, keeps updated_at and writes no audit row', async () => {
    const cashier = await createCashier();
    const before = await t.prisma.roles.findUniqueOrThrow({ where: { id: cashier.id } });
    const res = await patch(cashier.id, { name_mm: cashier.name_mm, name_en: 'Cashier' });
    expect(res.status).toBe(200);
    expect(await auditOf(res)).toHaveLength(0);
    const after = await t.prisma.roles.findUniqueOrThrow({ where: { id: cashier.id } });
    expect(after.updated_at.getTime()).toBe(before.updated_at.getTime());
  });
});

describe('add-role-permission-matrix · access · Only a company admin may put into a role a code they do not hold', () => {
  it('Scenario: The admin may give any code', async () => {
    const res = await post({
      name_mm: 'အကုန်ပေးနိုင်',
      permission_codes: ['company.update', 'role.assign'],
    });
    expect(res.status).toBe(201);
  });

  it('Scenario: A role builder gives only what he holds — employee.view yes, company.update no', async () => {
    const before = await t.prisma.roles.count();
    const ok = await post({ name_mm: 'ကိုင်ထားတာပဲ', permission_codes: ['employee.view'] }, zaw);
    expect(ok.status).toBe(201);
    const refused = await post(
      { name_mm: 'မကိုင်ထားတာ', permission_codes: ['employee.view', 'company.update'] },
      zaw,
    );
    expect([refused.status, refused.body.code]).toStrictEqual([403, 'forbidden']);
    expect(await t.prisma.roles.count()).toBe(before + 1);
  });

  it('Scenario: Adding a code he does not hold is refused; removing one he does not hold is allowed', async () => {
    const cashier = await createCashier();
    const add = await put(cashier.id, ['employee.view', 'branch.view', 'company.update'], zaw);
    expect([add.status, add.body.code]).toStrictEqual([403, 'forbidden']);
    expect(await codesOf(cashier.id)).toStrictEqual(['branch.view', 'employee.view']);
    // Ko Zaw holds branch.view and employee.view through Manager; "company.view" he does not.
    const other = await createCashier({ permission_codes: ['employee.view', 'company.view'] });
    const remove = await put(other.id, ['employee.view'], zaw);
    expect(remove.status).toBe(200);
    expect(remove.body.permission_codes).toStrictEqual(['employee.view']);
  });
});

describe('add-role-permission-matrix · access · The permission set is replaced whole', () => {
  it('Scenario: Adding and removing — the next request of a holder sees it; one audit row with added and removed', async () => {
    const manager = await t.prisma.roles.findFirstOrThrow({ where: { name_en: 'Manager' } });
    const before = await codesOf(manager.id);
    expect(before).toContain('employee.rating_update');
    // Ko Aung's public rating needs employee.rating_update; Ma Hnin holds it through Manager.
    const next = before.filter((code) => code !== 'employee.rating_update');
    const res = await put(manager.id, next);
    expect(res.status).toBe(200);
    expect(res.body.permission_codes).not.toContain('employee.rating_update');
    const rows = await auditOf(res);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      action: 'role.permissions_set',
      branch_id: null,
      after_data: { added: [], removed: ['employee.rating_update'] },
    });
    const refused = await t.http
      .put(`/api/v1/employees/${E.E004}/public-rating`)
      .set('Cookie', hnin.cookie)
      .send({ public_rating: 4.5 });
    expect([refused.status, refused.body.code]).toStrictEqual([403, 'forbidden']);
    expect(refused.body.context).toMatchObject({ required: 'employee.rating_update' });
    // Her session is still valid: a read answers 200.
    expect((await t.http.get('/api/v1/me').set('Cookie', hnin.cookie)).status).toBe(200);
    expect((await put(manager.id, before)).status).toBe(200);
    const restored = await t.http
      .put(`/api/v1/employees/${E.E004}/public-rating`)
      .set('Cookie', hnin.cookie)
      .send({ public_rating: 4.5 });
    expect(restored.status).toBe(200);
  });

  it('Scenario: The same set in another order writes nothing', async () => {
    const cashier = await createCashier();
    const before = await t.prisma.roles.findUniqueOrThrow({ where: { id: cashier.id } });
    const res = await put(cashier.id, ['employee.view', 'branch.view']);
    expect(res.status).toBe(200);
    expect(await auditOf(res)).toHaveLength(0);
    const after = await t.prisma.roles.findUniqueOrThrow({ where: { id: cashier.id } });
    expect(after.updated_at.getTime()).toBe(before.updated_at.getTime());
  });

  it('Scenario: An unknown role is 404 on the PATCH and on the PUT', async () => {
    expect([(await put(UNKNOWN, [])).status, (await patch(UNKNOWN, {})).status]).toStrictEqual([
      404, 404,
    ]);
  });
});

describe('add-role-permission-matrix · access · An archived role is history', () => {
  it('Scenario: Editing an archived role — invalid_transition with status 0, nothing changes', async () => {
    const cashier = await createCashier();
    await t.prisma.roles.update({
      where: { id: cashier.id },
      data: { status: 0, archived_at: new Date(ARCHIVED_AT) },
    });
    const rename = await patch(cashier.id, { name_en: 'Late' });
    expect([rename.status, rename.body.code]).toStrictEqual([409, 'invalid_transition']);
    expect(rename.body.context).toStrictEqual({ status: 0 });
    const replace = await put(cashier.id, ['employee.view']);
    expect([replace.status, replace.body.code]).toStrictEqual([409, 'invalid_transition']);
    expect(replace.body.context).toStrictEqual({ status: 0 });
    expect(await codesOf(cashier.id)).toStrictEqual(['branch.view', 'employee.view']);
    // Archived roles stay readable.
    const read = await t.http.get(`/api/v1/roles/${cashier.id}`).set('Cookie', kyawZin.cookie);
    expect(read.status).toBe(200);
  });
});
