import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-role-permission-matrix task 6.1 (the assignment half) — "Each role write leaves one audit row" (P1-RULE-10 ·
// D-AUD-01): `employee.role_assign` and `employee.role_revoke` carry the employee's primary branch (B3 for Ko Aung), the
// assignment as `entity_id`, the `after_data` shapes and the revoke `reason`; a refusal, an unknown id, an unchanged or
// repeated revoke writes none. Rows are read by `request_id`, never deleted. Monday 05/Oct/2026, 9:30 AM MMT.
const E = FIXTURE_IDS.employees;
const { B1, B3 } = FIXTURE_IDS.branches;
type Caller = { readonly cookie: string };
let t: SeededApp;
let kyawZin: Caller;
let hnin: Caller;
let teamViewer: string;
let admin: string;

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T09:30:00+06:30') });
  [kyawZin, hnin] = await Promise.all([t.signIn('E001'), t.signIn('E002')]);
  const created = await t.http
    .post('/api/v1/roles')
    .set('Cookie', kyawZin.cookie)
    .send({ name_mm: 'Team viewer', permission_codes: ['employee.view', 'branch.view'] });
  expect(created.status).toBe(201);
  teamViewer = (created.body as { id: string }).id;
  admin = (await t.prisma.roles.findFirstOrThrow({ where: { name_en: 'Admin' } })).id;
});
afterAll(async () => {
  await t.close();
});

const assign = (employee: string, body: object, caller: Caller = kyawZin) =>
  t.http.post(`/api/v1/employees/${employee}/roles`).set('Cookie', caller.cookie).send(body);
const revoke = (employee: string, assignment: string, body: object, caller: Caller = kyawZin) =>
  t.http
    .post(`/api/v1/employees/${employee}/roles/${assignment}/revoke`)
    .set('Cookie', caller.cookie)
    .send(body);
const auditOf = (res: { headers: Record<string, unknown> }) =>
  t.prisma.audit_events.findMany({ where: { request_id: res.headers['x-request-id'] as string } });
const idOf = (res: { body: unknown }) => (res.body as { id: string }).id;

describe('add-role-permission-matrix · audit · Each role write leaves one audit row', () => {
  it('Scenario: An assignment writes employee.role_assign on the primary branch; a revoke writes employee.role_revoke with the reason; a repeat writes none', async () => {
    const assigned = await assign(E.E004, { role_id: teamViewer, scope_type: 2, branch_ids: [B1] });
    expect(assigned.status).toBe(201);
    const [assignRow, ...otherAssign] = await auditOf(assigned);
    expect(otherAssign).toHaveLength(0);
    expect(assignRow).toMatchObject({
      action: 'employee.role_assign',
      entity_type: 'employee_roles',
      entity_id: idOf(assigned),
      branch_id: B3,
      before_data: null,
      after_data: {
        employee_id: E.E004,
        role_id: teamViewer,
        scope_type: 2,
        branch_ids: [B1],
      },
    });

    const revoked = await revoke(E.E004, idOf(assigned), { reason: 'Moved to the front desk' });
    expect(revoked.status).toBe(200);
    const [revokeRow, ...otherRevoke] = await auditOf(revoked);
    expect(otherRevoke).toHaveLength(0);
    expect(revokeRow).toMatchObject({
      action: 'employee.role_revoke',
      entity_type: 'employee_roles',
      entity_id: idOf(assigned),
      branch_id: B3,
      before_data: { revoked_at: null },
      after_data: {
        employee_id: E.E004,
        role_id: teamViewer,
        scope_type: 2,
        branch_ids: [B1],
        revoked_at: '2026-10-05T09:30:00+06:30',
        reason: 'Moved to the front desk',
      },
    });

    const again = await revoke(E.E004, idOf(assigned), { reason: 'Again' });
    expect([again.status, again.body.revoked_at]).toStrictEqual([200, '2026-10-05T09:30:00+06:30']);
    expect(await auditOf(again)).toHaveLength(0);
  });

  it('Scenario: A revoke without a reason has no reason member; an assignment of the whole company has no branches', async () => {
    const second = await assign(E.E008, { role_id: teamViewer, scope_type: 1 });
    expect(second.status).toBe(201);
    const [row] = await auditOf(second);
    expect(row?.after_data).toMatchObject({ scope_type: 1, branch_ids: [] });
    const revoked = await revoke(E.E008, idOf(second), {});
    const [revokeRow] = await auditOf(revoked);
    expect(revokeRow?.after_data).not.toHaveProperty('reason');
  });

  it('Scenario: A 400, a 403, a 404 and a 409 leave no audit row', async () => {
    const own = await t.prisma.employee_roles.findFirstOrThrow({
      where: { employee_id: E.E001, revoked_at: null },
    });
    const refusals = [
      await assign(E.E005, { role_id: teamViewer, scope_type: 2 }),
      await assign(E.E005, { role_id: admin, scope_type: 1 }, hnin),
      await assign(E.E005, { role_id: '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e70', scope_type: 1 }),
      await revoke(E.E001, own.id, {}),
    ];
    expect(refusals.map((res) => res.status)).toStrictEqual([400, 403, 404, 409]);
    for (const res of refusals) expect(await auditOf(res)).toHaveLength(0);
  });
});
