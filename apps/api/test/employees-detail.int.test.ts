import { ScopeType, employeeSchema, employeeSelfViewSchema } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { assignRole } from './helpers/roles.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-employee-management task 2.7 — `GET /v1/employees/{id}` (P1.EMP.03 · API-PERM-04 · design D6):
// organization spec "The employee detail is read with the code in scope, or by the employee". Monday
// 05/Oct/2026 from 9:30 AM MMT. The access rules themselves are in employees-access.int.test.ts.
const B = FIXTURE_IDS.branches;
const E = FIXTURE_IDS.employees;
let t: SeededApp;
let kyawZin: { cookie: string };
let aung: { cookie: string };

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T09:30:00+06:30') });
  [kyawZin, aung] = await Promise.all([t.signIn('E001'), t.signIn('E004')]);
});
afterAll(async () => {
  await t.close();
});

const read = (id: string, caller = kyawZin) =>
  t.http.get(`/api/v1/employees/${id}`).set('Cookie', caller.cookie);

describe('add-employee-management · organization · The employee detail is the Employee of design D6', () => {
  it("Scenario: The admin reads Ma Thida's invitation", async () => {
    const res = await read(E.E008);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      employee_code: 'E008',
      name_en: 'Ma Thida',
      status: 1,
      join_date: '2026-09-01',
      roles: [],
      sessions_count: 0,
      user: {
        email: 'thida@point.test',
        status: 2,
        invited_at: '2026-09-01T09:00:00+06:30',
        activated_at: null,
        last_login_at: null,
        invite_last_sent_at: null,
        login_locked_until: null,
      },
      branches: [{ effective_from: '2026-09-01', effective_to: null, branch: { code: 'B3' } }],
    });
    expect(res.body).toHaveProperty('internal_notes', null);
    expect(res.body).toHaveProperty('show_own_earnings', null);
    expect(res.body).toMatchObject({ public_profile: false, public_rating: null });
  });

  it('Scenario: The answer is exactly the Employee schema', async () => {
    expect(employeeSchema.safeParse((await read(E.E004)).body).success).toBe(true);
    expect(employeeSelfViewSchema.safeParse((await read(E.E004, aung)).body).success).toBe(true);
    // The instants keep their offset; `updated_at` its milliseconds (the echo of an edit, API-IDEM-04).
    const body = (await read(E.E004)).body as { created_at: string; updated_at: string };
    expect(body.created_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+06:30$/);
    expect(body.updated_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}\+06:30$/);
  });

  it("Scenario: Ko Aung's own view", async () => {
    const res = await read(E.E004, aung);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      employee_code: 'E004',
      effective_show_own_earnings: false,
      user: { email: 'aung@point.test', status: 1 },
    });
    expect(res.body).not.toHaveProperty('internal_notes');
    expect(res.body).not.toHaveProperty('show_own_earnings');
  });

  it("Scenario: History is shown — Ko Naing's ended assignment", async () => {
    const res = await read(E.E009);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      status: 0,
      user: { status: 0 },
      branches: [
        { branch: { code: 'B3' }, effective_from: '2026-09-01', effective_to: '2026-09-30' },
      ],
    });
  });

  it('Scenario: A branch summary carries the members of BranchSummary', async () => {
    const body = (await read(E.E001)).body as {
      branches: { branch: Record<string, unknown> }[];
    };
    expect(body.branches.map((a) => a.branch.code)).toEqual(['B1', 'B2', 'B3']);
    expect(Object.keys(body.branches[0]?.branch ?? {}).sort()).toEqual(
      ['code', 'id', 'is_public', 'name_en', 'name_mm', 'phone', 'status'].sort(),
    );
  });

  it('Scenario: The roles are active and revoked, with the branches of a branch scope', async () => {
    const { roleId, assignmentId } = await assignRole(t.prisma, {
      name: 'Former reader',
      employeeId: E.E004,
      codes: ['employee.view'],
      scope: ScopeType.BRANCHES,
      branchIds: [B.B3, B.B1],
    });
    const revokedAt = new Date('2026-10-05T09:00:00+06:30');
    await t.prisma.employee_roles.update({
      where: { id: assignmentId },
      data: { revoked_at: revokedAt },
    });
    const body = (await read(E.E004)).body as {
      roles: {
        id: string;
        role: { id: string };
        scope_type: number;
        branch_ids: string[];
        revoked_at: string | null;
      }[];
    };
    const active = body.roles.filter((r) => r.revoked_at === null);
    expect(active.map((r) => [r.scope_type, r.branch_ids])).toEqual([[ScopeType.BRANCHES, [B.B3]]]);
    const revoked = body.roles.find((r) => r.id === assignmentId);
    expect(revoked).toMatchObject({
      role: { id: roleId },
      scope_type: ScopeType.BRANCHES,
      branch_ids: [B.B1, B.B3],
      revoked_at: '2026-10-05T09:00:00+06:30',
    });
  });

  it('Scenario: sessions_count is the unrevoked sessions of the user', async () => {
    await t.signIn('E005');
    await t.signIn('E005');
    const unrevoked = () =>
      t.prisma.user_sessions.count({
        where: { user_id: FIXTURE_IDS.users.E005, revoked_at: null },
      });
    const before = await unrevoked();
    expect(before).toBeGreaterThanOrEqual(2);
    expect(await read(E.E005).then((res) => res.body)).toMatchObject({ sessions_count: before });
    await t.prisma.user_sessions.updateMany({
      where: { user_id: FIXTURE_IDS.users.E005 },
      data: { revoked_at: new Date('2026-10-05T09:30:00+06:30'), revoke_reason: 3 },
    });
    expect(await read(E.E005).then((res) => res.body)).toMatchObject({ sessions_count: 0 });
  });

  it('Scenario: The earnings flag and what it resolves to', async () => {
    await t.prisma.employees.update({ where: { id: E.E006 }, data: { show_own_earnings: true } });
    const flagged = await read(E.E006);
    expect(flagged.body).toMatchObject({
      show_own_earnings: true,
      effective_show_own_earnings: true,
    });
    // A null flag follows the company setting `dashboard.show_own_earnings_all` (false by default).
    expect((await read(E.E007)).body).toMatchObject({
      show_own_earnings: null,
      effective_show_own_earnings: false,
    });
    await t.prisma.employees.update({ where: { id: E.E006 }, data: { show_own_earnings: false } });
    expect((await read(E.E006)).body).toMatchObject({
      show_own_earnings: false,
      effective_show_own_earnings: false,
    });
  });

  it('Scenario: The rating and the website members are read as stored', async () => {
    await t.prisma.employees.update({
      where: { id: E.E007 },
      data: {
        public_profile: true,
        public_rating: 4.5,
        public_specialty_mm: 'ဆံပင်ညှပ်',
        public_specialty_en: 'Haircuts',
      },
    });
    expect((await read(E.E007)).body).toMatchObject({
      public_profile: true,
      public_rating: 4.5,
      public_specialty_mm: 'ဆံပင်ညှပ်',
      public_specialty_en: 'Haircuts',
    });
  });
});
