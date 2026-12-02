import { FIXTURE_IDS } from '@point/shared/testing';
import { ScopeType } from '@point/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { assignRole } from './helpers/roles.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-jobs-panel task 2.1 — "The jobs status is read by company-scope holders of a settings code only"
// (P1.SYS.05 · API-PERM-02 · ADR-012): U Kyaw Zin (E001, Admin, company scope), Ma Hnin (E002, Manager at B3),
// Ko Aung (E004, Barber), a manager role with settings.view at company scope, a role with settings.update alone.
const PATH = '/api/v1/system/jobs';
const E = FIXTURE_IDS.employees;

let s: SeededApp;
beforeAll(async () => {
  s = await seededApp(new Date('2026-10-05T11:00:00+06:30'));
});
afterAll(() => s.close());

const get = async (person: 'E001' | 'E002' | 'E003' | 'E004' | 'E005') => {
  const { cookie } = await s.signIn(person);
  return s.http.get(PATH).set('Cookie', cookie);
};

describe('add-jobs-panel · system · access to GET /v1/system/jobs', () => {
  it('Scenario: The admin reads it', async () => {
    const res = await get('E001');
    expect(res.status).toBe(200);
    expect(Object.keys(res.body as object).sort()).toStrictEqual(['backups', 'items']);
  });

  it('Scenario: A branch manager is refused, with no items', async () => {
    const res = await get('E002');
    expect([res.status, res.body.code]).toStrictEqual([403, 'company_scope_required']);
    expect(res.body).not.toHaveProperty('items');
  });

  it('Scenario: A barber is refused naming settings.view', async () => {
    const res = await get('E004');
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ code: 'forbidden', context: { required: 'settings.view' } });
  });

  it('Scenario: No session', async () => {
    const res = await s.http.get(PATH);
    expect([res.status, res.body.code]).toStrictEqual([401, 'unauthenticated']);
  });

  it('Scenario: a Manager role with settings.view ticked at company scope', async () => {
    await assignRole(s.prisma, {
      name: 'Company manager',
      employeeId: E.E003,
      codes: ['settings.view'],
      scope: ScopeType.COMPANY,
    });
    expect((await get('E003')).status).toBe(200);
  });

  it('Scenario: A company-scope holder of settings.update alone', async () => {
    await assignRole(s.prisma, {
      name: 'Settings editor',
      employeeId: E.E005,
      codes: ['settings.update'],
      scope: ScopeType.COMPANY,
    });
    const res = await get('E005');
    expect(res.status).toBe(200);
    expect(Object.keys(res.body as object).sort()).toStrictEqual(['backups', 'items']);
  });
});
