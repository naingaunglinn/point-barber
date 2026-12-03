import { ScopeType } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { assignRole } from './helpers/roles.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-employee-management task 2.3 — the access rules of `GET /v1/employees` and `GET /v1/employees/{id}`
// through the guard (P1.EMP.01 · P1.EMP.03 · API-PERM-02 / 03 / 04 · P1-RULE-11 · design D2 / D6): organization
// spec "The employee list is a management read…" and "The employee detail is read with the code in
// scope, or by the employee". Monday 05/Oct/2026 from 9:30 AM MMT.
const E = FIXTURE_IDS.employees;
const B = FIXTURE_IDS.branches;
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

const get = (path: string, caller?: Caller) => {
  const request = t.http.get(`/api/v1/employees${path}`);
  return caller === undefined ? request : request.set('Cookie', caller.cookie);
};
const UNKNOWN = '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e70';
const forbidden = { code: 'forbidden', context: { required: 'employee.view' } };

describe('add-employee-management · organization · The employee list is a management read', () => {
  it('Scenario: U Kyaw Zin, Ma Hnin and Ko Aung', async () => {
    const admin = await get('?limit=100', kyawZin);
    expect(admin.status).toBe(200);
    expect(admin.body).toMatchObject({ total: 9 });
    const manager = await get('?limit=100', hnin);
    expect(manager.status).toBe(200);
    expect(manager.body).toMatchObject({ total: 5 });
    const barber = await get('?limit=100', aung);
    expect(barber.status).toBe(403);
    expect(barber.body).toMatchObject(forbidden);
  });

  it('Scenario: A signed-out client', async () => {
    const res = await get('?limit=100');
    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ code: 'unauthenticated' });
  });
});

describe('add-employee-management · organization · The employee detail is read with the code in scope, or by the employee', () => {
  it('Scenario: The admin reads anyone, the manager reads her branch only', async () => {
    expect((await get(`/${E.E004}`, kyawZin)).status).toBe(200);
    expect((await get(`/${E.E006}`, kyawZin)).status).toBe(200);
    // Ma Hnin reads Ko Aung (B3), then Ko Htet (B1): a read outside the scope is 404, not 403.
    expect((await get(`/${E.E004}`, hnin)).status).toBe(200);
    const outside = await get(`/${E.E006}`, hnin);
    expect(outside.status).toBe(404);
    expect(outside.body).toMatchObject({ code: 'not_found' });
  });

  it('Scenario: An id that is no employee', async () => {
    for (const id of [UNKNOWN, 'not-a-uuid']) {
      const holder = await get(`/${id}`, kyawZin);
      expect(holder.status).toBe(404);
      expect(holder.body).toMatchObject({ code: 'not_found' });
      // Not holding the code is answered the same whether or not the employee exists.
      const barber = await get(`/${id}`, aung);
      expect(barber.status).toBe(403);
      expect(barber.body).toMatchObject(forbidden);
    }
  });

  it('Scenario: A barber reads another barber', async () => {
    const res = await get(`/${E.E005}`, aung);
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject(forbidden);
  });

  it('Scenario: A signed-out client', async () => {
    const res = await get(`/${E.E004}`);
    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ code: 'unauthenticated' });
  });

  it('Scenario: The own view, without the two members', async () => {
    const res = await get(`/${E.E004}`, aung);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ employee_code: 'E004', effective_show_own_earnings: false });
    expect(res.body).not.toHaveProperty('internal_notes');
    expect(res.body).not.toHaveProperty('show_own_earnings');
  });

  it('Scenario: A holder who is also the employee gets the full view', async () => {
    const res = await get(`/${E.E002}`, hnin);
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('internal_notes', null);
    expect(res.body).toHaveProperty('show_own_earnings', null);
  });

  // The own view is chosen when no employee code of the caller reaches the employee (design D6: "the
  // caller has no employee.* code for the employee"). A code held only at B1 does not reach Ko Aung (B3).
  it('Scenario: A code at another branch does not widen the own view', async () => {
    await assignRole(t.prisma, {
      name: 'Viewer of B1',
      employeeId: E.E004,
      codes: ['employee.view'],
      scope: ScopeType.BRANCHES,
      branchIds: [B.B1],
    });
    const own = await get(`/${E.E004}`, await t.signIn('E004'));
    expect(own.status).toBe(200);
    expect(own.body).not.toHaveProperty('internal_notes');
    expect(own.body).not.toHaveProperty('show_own_earnings');
    // The same caller reads a B1 employee with the code, and not a B3 one.
    const reads = await get(`/${E.E006}`, await t.signIn('E004'));
    expect(reads.status).toBe(200);
    expect(reads.body).toHaveProperty('internal_notes', null);
    expect((await get(`/${E.E005}`, await t.signIn('E004'))).status).toBe(404);
  });
});
