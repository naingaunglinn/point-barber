import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-role-permission-matrix task 5.18 — "A change of role reaches only that assignment, and the next request sees it"
// (D-ROLE-06 · D-ROLE-04). Ko Min holds Barber at B3; the admin gives and takes back "Team viewer" (employee.view) at B3.
// No session is revoked: both of Ko Min's sessions stay valid and the next request reads the new rows. Monday
// 05/Oct/2026, 9:30 AM MMT.
const E = FIXTURE_IDS.employees;
const { B3 } = FIXTURE_IDS.branches;
type Caller = { readonly cookie: string };
let t: SeededApp;
let kyawZin: Caller;
let min: Caller;
let minSecond: Caller;
let teamViewer: string;

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T09:30:00+06:30') });
  [kyawZin, min, minSecond] = await Promise.all([
    t.signIn('E001'),
    t.signIn('E005'),
    t.signIn('E005'),
  ]);
  const created = await t.http
    .post('/api/v1/roles')
    .set('Cookie', kyawZin.cookie)
    .send({ name_mm: 'Team viewer', permission_codes: ['employee.view', 'branch.view'] });
  expect(created.status).toBe(201);
  teamViewer = (created.body as { id: string }).id;
});
afterAll(async () => {
  await t.close();
});

const me = (caller: Caller) => t.http.get('/api/v1/me').set('Cookie', caller.cookie);
const people = (caller: Caller) => t.http.get('/api/v1/employees').set('Cookie', caller.cookie);
const codesOf = (res: { body: unknown }) =>
  (res.body as { grants: { code: string }[] }).grants.map((grant) => grant.code);

describe('add-role-permission-matrix · access · A change of role reaches the next request', () => {
  it('Scenario: Ko Min gains employee.view and lists 5 people, loses it and is refused, with Barber’s codes and both sessions intact', async () => {
    const before = await me(min);
    expect(before.status).toBe(200);
    const barberCodes = codesOf(before);
    expect(barberCodes).not.toContain('employee.view');
    expect((await people(min)).status).toBe(403);

    const assigned = await t.http
      .post(`/api/v1/employees/${E.E005}/roles`)
      .set('Cookie', kyawZin.cookie)
      .send({ role_id: teamViewer, scope_type: 2, branch_ids: [B3] });
    expect(assigned.status).toBe(201);

    const listed = await people(min);
    expect(listed.status).toBe(200);
    expect((listed.body as { total: number }).total).toBe(5);
    expect(codesOf(await me(min))).toStrictEqual(expect.arrayContaining(['employee.view']));
    expect((await me(minSecond)).status).toBe(200);
    expect((await people(minSecond)).status).toBe(200);

    const revoked = await t.http
      .post(`/api/v1/employees/${E.E005}/roles/${(assigned.body as { id: string }).id}/revoke`)
      .set('Cookie', kyawZin.cookie)
      .send({});
    expect(revoked.status).toBe(200);

    const refused = await people(min);
    expect(refused.status).toBe(403);
    expect(refused.body).toMatchObject({
      code: 'forbidden',
      context: { required: 'employee.view' },
    });
    expect((await people(minSecond)).status).toBe(403);
    const after = await me(min);
    expect(after.status).toBe(200);
    expect(codesOf(after).sort()).toStrictEqual(barberCodes.sort());
    expect((await me(minSecond)).status).toBe(200);
  });
});
