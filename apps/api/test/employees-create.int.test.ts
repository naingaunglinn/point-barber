import { ScopeType, businessDateOf, employeeSchema } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { assignRole } from './helpers/roles.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-employee-management task 3.1 — create access and the transaction (P1.EMP.02 · P1-RULE-01 / 11 / 13 ·
// API-PERM-02 · design D2 / D3): "An employee is created only by a caller who holds employee.create for the
// initial branches" and "Creating an employee writes the login user, the employee and the assignments in
// one transaction". Monday 05/Oct/2026 at 9:30 AM MMT. Every request names its `employee_code`: the next
// code is task 3.3. The scenarios run in order: Ma Hnin is a seed Manager (no `employee.create`) until the
// "Staff editor" scenarios give her the code at B3.
const E = FIXTURE_IDS.employees;
const { B1, B3 } = FIXTURE_IDS.branches;
type Caller = { readonly cookie: string };
let t: SeededApp;
let kyawZin: Caller;
let hnin: Caller;
let aung: Caller;

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T09:30:00+06:30') });
  [kyawZin, hnin, aung] = await Promise.all([t.signIn('E001'), t.signIn('E002'), t.signIn('E004')]);
});
afterAll(async () => {
  await t.close();
});

const create = (body: object, caller?: Caller) => {
  const request = t.http.post('/api/v1/employees');
  return (caller === undefined ? request : request.set('Cookie', caller.cookie)).send(body);
};
const person = (n: number, extra: object = {}) => ({
  email: `person${String(n)}@point.test`,
  name_mm: `ကိုလင်း ${String(n)}`,
  employee_code: `T${String(n).padStart(3, '0')}`,
  ...extra,
});
const counts = async () => ({
  employees: await t.prisma.employees.count(),
  users: await t.prisma.users.count(),
  assignments: await t.prisma.employee_branches.count(),
});

describe('add-employee-management · organization · An employee is created only by a caller who holds employee.create for the initial branches', () => {
  it('Scenario: The admin adds Ko Lin at B3', async () => {
    const res = await create(
      {
        email: 'lin@point.test',
        name_mm: 'ကိုလင်း',
        name_en: 'Ko Lin',
        employee_code: 'E010',
        branch_ids: [B3],
      },
      kyawZin,
    );
    expect(res.status).toBe(201);
    const employee = employeeSchema.parse(res.body);
    expect(res.headers.location).toBe(`/api/v1/employees/${employee.id}`);
    expect(employee).toMatchObject({
      employee_code: 'E010',
      status: 1,
      created_at: '2026-10-05T09:30:00+06:30',
    });
  });

  it('Scenario: The seed Manager cannot create', async () => {
    const before = await counts();
    const res = await create(person(1, { branch_ids: [B3] }), hnin);
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ code: 'forbidden', context: { required: 'employee.create' } });
    expect(await counts()).toStrictEqual(before);
  });

  it('Scenario: A barber and a signed-out client', async () => {
    const before = await counts();
    const barber = await create(person(2, { branch_ids: [B3] }), aung);
    const signedOut = await create(person(2, { branch_ids: [B3] }));
    expect([barber.status, barber.body.code]).toStrictEqual([403, 'forbidden']);
    expect([signedOut.status, signedOut.body.code]).toStrictEqual([401, 'unauthenticated']);
    expect(await counts()).toStrictEqual(before);
  });

  describe('Staff editor at B3 (a test role with employee.create)', () => {
    beforeAll(async () => {
      await assignRole(t.prisma, {
        name: 'Staff editor',
        employeeId: E.E002,
        codes: ['employee.create'],
        scope: ScopeType.BRANCHES,
        branchIds: [B3],
      });
    });

    it('Scenario: A manager with the code creates inside her branches only', async () => {
      const before = await counts();
      const inside = await create(person(3, { branch_ids: [B3] }), hnin);
      const outside = await create(person(4, { branch_ids: [B1] }), hnin);
      expect(inside.status).toBe(201);
      expect([outside.status, outside.body.code]).toStrictEqual([403, 'forbidden']);
      expect(outside.body).toMatchObject({ context: { required: 'employee.create' } });
      expect(await counts()).toStrictEqual({
        employees: before.employees + 1,
        users: before.users + 1,
        assignments: before.assignments + 1,
      });
    });

    it('Scenario: A branch-scope holder must name a branch', async () => {
      const before = await counts();
      const none = await create(person(5), hnin);
      const empty = await create(person(5, { branch_ids: [] }), hnin);
      expect([none.status, none.body.code]).toStrictEqual([403, 'forbidden']);
      expect([empty.status, empty.body.code]).toStrictEqual([403, 'forbidden']);
      expect(await counts()).toStrictEqual(before);
    });

    it('Scenario: One branch outside the list spoils it', async () => {
      const before = await counts();
      const res = await create(person(6, { branch_ids: [B3, B1] }), hnin);
      expect([res.status, res.body.code]).toStrictEqual([403, 'forbidden']);
      expect(await counts()).toStrictEqual(before);
    });
  });
});

describe('add-employee-management · organization · Creating an employee writes the login user, the employee and the assignments in one transaction', () => {
  it("Scenario: Ko Lin's rows", async () => {
    const res = await create(
      {
        email: 'ko.lin@point.test',
        name_mm: 'ကိုလင်း',
        name_en: 'Ko Lin',
        phone: '09 7800 0010',
        join_date: '2026-10-05',
        employee_code: 'E020',
        branch_ids: [B3],
      },
      kyawZin,
    );
    expect(res.status).toBe(201);
    const employee = employeeSchema.parse(res.body);
    expect(employee).toMatchObject({
      status: 1,
      public_profile: false,
      public_rating: null,
      show_own_earnings: null,
      effective_show_own_earnings: false,
      sessions_count: 0,
      user: { email: 'ko.lin@point.test', status: 2, activated_at: null },
    });
    const user = await t.prisma.users.findUniqueOrThrow({ where: { id: employee.user.id } });
    expect(user).toMatchObject({
      status: 2,
      invited_by_user_id: FIXTURE_IDS.users.E001,
      activated_at: null,
    });
    expect(user.invited_at?.toISOString()).toBe('2026-10-05T03:00:00.000Z');
    const row = await t.prisma.employees.findUniqueOrThrow({ where: { id: employee.id } });
    expect(row).toMatchObject({
      user_id: user.id,
      status: 1,
      phone: '09 7800 0010',
      public_profile: false,
      public_rating: null,
      show_own_earnings: null,
    });
    expect(row.join_date === null ? null : businessDateOf(row.join_date)).toBe('2026-10-05');
    const assignments = await t.prisma.employee_branches.findMany({
      where: { employee_id: employee.id },
    });
    expect(assignments).toHaveLength(1);
    expect(assignments[0]).toMatchObject({ branch_id: B3, effective_to: null });
    expect(businessDateOf(assignments[0]?.effective_from ?? new Date(0))).toBe('2026-10-05');
  });

  it('Scenario: A company-scope create may name no branch', async () => {
    const res = await create(person(7), kyawZin);
    expect(res.status).toBe(201);
    const { id } = employeeSchema.parse(res.body);
    expect(await t.prisma.employee_branches.count({ where: { employee_id: id } })).toBe(0);
  });

  it('Scenario: A create leaves one audit row with the first branch', async () => {
    const res = await create(person(8, { branch_ids: [B3] }), kyawZin);
    expect(res.status).toBe(201);
    const rows = await t.prisma.audit_events.findMany({
      where: { request_id: res.headers['x-request-id'] as string },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      action: 'employee.create',
      entity_type: 'employees',
      entity_id: (res.body as { id: string }).id,
      branch_id: B3,
      actor_user_id: FIXTURE_IDS.users.E001,
    });
  });

  it('Scenario: A failure leaves nothing', async () => {
    const before = await counts();
    const res = await create(
      { email: 'lin2@point.test', name_mm: 'ကိုလင်း', employee_code: 'E004', branch_ids: [B3] },
      kyawZin,
    );
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: 'already_exists', context: { field: 'employee_code' } });
    expect(await t.prisma.users.count({ where: { email: 'lin2@point.test' } })).toBe(0);
    expect(await counts()).toStrictEqual(before);
    const audit = await t.prisma.audit_events.count({
      where: { request_id: res.headers['x-request-id'] as string },
    });
    expect(audit).toBe(0);
  });
});
