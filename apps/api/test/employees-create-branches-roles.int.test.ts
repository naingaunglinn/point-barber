import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';

import { ScopeType, businessDateOf, employeeSchema } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { B4, UNKNOWN_ID } from './helpers/branches.js';
import { assignRole } from './helpers/roles.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-employee-management tasks 3.5 and 3.6 — initial branch assignments and roles at creation
// (P1.EMP.02 · P1.EMP.07 · P1.EMP.11 · P1-RULE-12 · D-ROLE-05 · API-PERM-06 · API-PUB-03 · design D1 / D3).
// Monday 05/Oct/2026 at 9:30 AM MMT. Every request names its `employee_code` (the next code is task 3.3).
// No worker runs in test:int: every queued site.revalidate job stays in pgboss.job.
const E = FIXTURE_IDS.employees;
const { B1, B3 } = FIXTURE_IDS.branches;
type Caller = { readonly cookie: string };
let t: SeededApp;
let kyawZin: Caller;
let hnin: Caller;
let aung: Caller;
let b4 = '';
let n = 0;

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T09:30:00+06:30') });
  [kyawZin, hnin, aung] = await Promise.all([t.signIn('E001'), t.signIn('E002'), t.signIn('E004')]);
  // Ma Hnin (seed Manager, holds role.assign) may create at B3; Ko Aung (a barber) may create but not assign roles.
  await assignRole(t.prisma, {
    name: 'Staff editor',
    employeeId: E.E002,
    codes: ['employee.create'],
    scope: ScopeType.BRANCHES,
    branchIds: [B3],
  });
  await assignRole(t.prisma, {
    name: 'Barber creator',
    employeeId: E.E004,
    codes: ['employee.create'],
    scope: ScopeType.BRANCHES,
    branchIds: [B3],
  });
  const created = await t.http.post('/api/v1/branches').set('Cookie', kyawZin.cookie).send(B4);
  expect(created.status).toBe(201);
  b4 = (created.body as { id: string }).id;
});
afterAll(async () => {
  await t.close();
});

const create = (body: object, caller: Caller = kyawZin) =>
  t.http.post('/api/v1/employees').set('Cookie', caller.cookie).send(body);
const person = (extra: object = {}) => {
  n += 1;
  return {
    email: `p38-${String(n)}@point.test`,
    name_mm: `ကိုလင်း ${String(n)}`,
    employee_code: `R${String(n).padStart(3, '0')}`,
    ...extra,
  };
};
const counts = async () => ({
  employees: await t.prisma.employees.count(),
  users: await t.prisma.users.count(),
  assignments: await t.prisma.employee_branches.count(),
  roles: await t.prisma.employee_roles.count(),
});
const jobs = async (): Promise<number> => {
  const [row] = await t.prisma.$queryRaw<{ n: number }[]>`
    SELECT count(*)::int AS n FROM pgboss.job WHERE name = 'site.revalidate'`;
  return row?.n ?? 0;
};
const roleId = async (nameEn: string) =>
  (await t.prisma.roles.findFirstOrThrow({ where: { name_en: nameEn, archived_at: null } })).id;

describe('add-employee-management · organization · Initial branch assignments start today and lock the branch', () => {
  it('Scenario: Two branches', async () => {
    const res = await create(person({ branch_ids: [B1, B3] }));
    expect(res.status).toBe(201);
    const { id } = employeeSchema.parse(res.body);
    const rows = await t.prisma.employee_branches.findMany({ where: { employee_id: id } });
    expect(rows.map((row) => row.branch_id).sort()).toStrictEqual([B1, B3].sort());
    for (const row of rows) {
      expect(businessDateOf(row.effective_from)).toBe('2026-10-05');
      expect(row.effective_to).toBeNull();
    }
  });

  it('Scenario: No branch yet', async () => {
    const res = await create(person());
    expect(res.status).toBe(201);
    expect(employeeSchema.parse(res.body).branches).toStrictEqual([]);
  });

  it('Scenario: Duplicate and unknown ids', async () => {
    const dup = await create(person({ branch_ids: [B3, B3] }));
    expect(dup.status).toBe(201);
    const { id } = employeeSchema.parse(dup.body);
    expect(await t.prisma.employee_branches.count({ where: { employee_id: id } })).toBe(1);

    const before = await counts();
    const unknown = await create(person({ branch_ids: [UNKNOWN_ID] }));
    expect([unknown.status, unknown.body.code]).toStrictEqual([404, 'not_found']);
    expect(await counts()).toStrictEqual(before);
  });

  it('Scenario: A known branch with an unknown one beside it writes nothing', async () => {
    const before = await counts();
    const res = await create(person({ branch_ids: [B3, UNKNOWN_ID] }));
    expect([res.status, res.body.code]).toStrictEqual([404, 'not_found']);
    expect(await counts()).toStrictEqual(before);
  });

  it('Scenario: A deactivation waits for the new row', async () => {
    const lin = await create(person());
    const linId = employeeSchema.parse(lin.body).id;
    let locked!: () => void;
    let release!: () => void;
    const lockedPromise = new Promise<void>((resolve) => (locked = resolve));
    const held = new Promise<void>((resolve) => (release = resolve));
    const holder = t.prisma.$transaction(
      async (db) => {
        await db.$queryRaw`SELECT id FROM branches WHERE id = ${b4}::uuid FOR SHARE`;
        await db.employee_branches.create({
          data: {
            id: randomUUID(),
            employee_id: linId,
            branch_id: b4,
            effective_from: new Date('2026-10-05T00:00:00Z'),
          },
        });
        locked();
        await held;
      },
      { timeout: 30_000 },
    );
    await lockedPromise;
    let settled = false;
    const deactivation = Promise.resolve(
      t.http
        .post(`/api/v1/branches/${b4}/status`)
        .set('Cookie', kyawZin.cookie)
        .send({ status: 0 }),
    ).then((res) => {
      settled = true;
      return res;
    });
    await sleep(500);
    expect(settled).toBe(false);
    release();
    await holder;
    const res = await deactivation;
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      code: 'branch_in_use',
      context: { active_assignments: 1 },
    });
  });

  it('Scenario: The create with branch_ids queues one barbers refresh, one without queues none', async () => {
    const before = await jobs();
    const without = await create(person());
    expect(without.status).toBe(201);
    expect(await jobs()).toBe(before);
    const withBranches = await create(person({ branch_ids: [B1, B3] }));
    expect(withBranches.status).toBe(201);
    expect(await jobs()).toBe(before + 1);
    const [job] = await t.prisma.$queryRaw<{ data: { tags: string[] } }[]>`
      SELECT data FROM pgboss.job WHERE name = 'site.revalidate' ORDER BY created_on DESC LIMIT 1`;
    expect(job?.data.tags).toStrictEqual(['barbers']);
  });

  it('Scenario: A refused create queues no refresh', async () => {
    const before = await jobs();
    const res = await create(person({ branch_ids: [B3, UNKNOWN_ID] }));
    expect(res.status).toBe(404);
    expect(await jobs()).toBe(before);
  });
});

describe('add-employee-management · organization · Roles can be given at creation with the no-escalation rule', () => {
  it('Scenario: The admin gives the Barber role at B3', async () => {
    const barber = await roleId('Barber');
    const res = await create(
      person({
        branch_ids: [B3],
        role_assignments: [{ role_id: barber, scope_type: 2, branch_ids: [B3] }],
      }),
    );
    expect(res.status).toBe(201);
    const { roles } = employeeSchema.parse(res.body);
    expect(roles).toHaveLength(1);
    expect(roles[0]).toMatchObject({
      role: { id: barber },
      scope_type: 2,
      branch_ids: [B3],
      revoked_at: null,
    });
    const audits = await t.prisma.audit_events.findMany({
      where: { request_id: res.headers['x-request-id'] as string },
      orderBy: { id: 'asc' },
    });
    expect(audits.map((row) => row.action).sort()).toStrictEqual([
      'employee.create',
      'employee.role_assign',
    ]);
  });

  it('Scenario: A manager cannot give what she does not hold', async () => {
    const before = await counts();
    const res = await create(
      person({
        branch_ids: [B3],
        role_assignments: [{ role_id: await roleId('Admin'), scope_type: 1 }],
      }),
      hnin,
    );
    expect([res.status, res.body.code]).toStrictEqual([403, 'forbidden']);
    expect(await counts()).toStrictEqual(before);
  });

  it('Scenario: A manager gives a role she may', async () => {
    const barber = await roleId('Barber');
    const res = await create(
      person({
        branch_ids: [B3],
        role_assignments: [{ role_id: barber, scope_type: 2, branch_ids: [B3] }],
      }),
      hnin,
    );
    expect(res.status).toBe(201);
    expect(employeeSchema.parse(res.body).roles).toMatchObject([
      { role: { id: barber }, scope_type: 2, branch_ids: [B3] },
    ]);
  });

  it('Scenario: A caller without role.assign is refused when role_assignments is not empty', async () => {
    const before = await counts();
    const res = await create(
      person({
        branch_ids: [B3],
        role_assignments: [{ role_id: await roleId('Barber'), scope_type: 2, branch_ids: [B3] }],
      }),
      aung,
    );
    expect([res.status, res.body.code]).toStrictEqual([403, 'forbidden']);
    expect(res.body).toMatchObject({ context: { required: 'role.assign' } });
    expect(await counts()).toStrictEqual(before);
    const plain = await create(person({ branch_ids: [B3], role_assignments: [] }), aung);
    expect(plain.status).toBe(201);
  });

  it('Scenario: Branch scope needs a branch, and a role only once', async () => {
    const barber = await roleId('Barber');
    const before = await counts();
    const empty = await create(
      person({ role_assignments: [{ role_id: barber, scope_type: 2, branch_ids: [] }] }),
    );
    expect([empty.status, empty.body.code]).toStrictEqual([400, 'validation']);
    expect(empty.body.errors[0]).toMatchObject({
      field: 'role_assignments[0].branch_ids',
      code: 'too_small',
      params: { minimum: 1 },
    });
    const twice = await create(
      person({
        role_assignments: [
          { role_id: barber, scope_type: 1 },
          { role_id: barber, scope_type: 2, branch_ids: [B3] },
        ],
      }),
    );
    expect([twice.status, twice.body.code]).toStrictEqual([409, 'already_exists']);
    expect(await counts()).toStrictEqual(before);
  });

  it('Scenario: An unknown or archived role is 404 and nothing is written', async () => {
    const company = await t.prisma.employees.findUniqueOrThrow({
      where: { id: E.E001 },
      select: { company_id: true },
    });
    const archived = randomUUID();
    await t.prisma.roles.create({
      data: {
        id: archived,
        company_id: company.company_id,
        name_mm: `Old ${archived}`,
        status: 0,
        archived_at: new Date('2026-09-02T00:00:00Z'),
      },
    });
    const before = await counts();
    for (const id of [UNKNOWN_ID, archived]) {
      const res = await create(person({ role_assignments: [{ role_id: id, scope_type: 1 }] }));
      expect([res.status, res.body.code]).toStrictEqual([404, 'not_found']);
    }
    expect(await counts()).toStrictEqual(before);
  });

  it('Scenario: An unknown branch in a role assignment is 404', async () => {
    const before = await counts();
    const res = await create(
      person({
        role_assignments: [
          { role_id: await roleId('Barber'), scope_type: 2, branch_ids: [UNKNOWN_ID] },
        ],
      }),
    );
    expect([res.status, res.body.code]).toStrictEqual([404, 'not_found']);
    expect(await counts()).toStrictEqual(before);
  });
});
