import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { type DomainEvent, DomainEvents } from '../src/common/events/domain-events.js';
import { BackgroundTasks } from '../src/common/http/background-tasks.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-role-permission-matrix tasks 11.1 / 11.2 — access spec "Role changes tell the employee's open sessions with
// session.updated role_changed" (P1.EMP.11 · P1.EMP.11b · P1.RL.05 · API-RT-02 · RM12). Monday 05/Oct/2026, 9:30 AM MMT.
const E = FIXTURE_IDS.employees;
const U = FIXTURE_IDS.users;
const { B3 } = FIXTURE_IDS.branches;
let t: SeededApp;
let kyawZin: { readonly cookie: string };
let hnin: { readonly cookie: string };
let teamViewer: string;
let manager: { id: string; codes: string[] };
const published: DomainEvent[] = [];

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T09:30:00+06:30') });
  [kyawZin, hnin] = await Promise.all([t.signIn('E001'), t.signIn('E002')]);
  t.app.get(DomainEvents).on('session.updated', (event) => {
    published.push(event);
  });
  const created = await t.http
    .post('/api/v1/roles')
    .set('Cookie', kyawZin.cookie)
    .send({ name_mm: 'Team viewer', permission_codes: ['employee.view', 'branch.view'] });
  expect(created.status).toBe(201);
  teamViewer = (created.body as { id: string }).id;
  const row = await t.prisma.roles.findFirstOrThrow({
    where: { name_en: 'Manager', archived_at: null },
    select: { id: true },
  });
  const detail = await t.http.get(`/api/v1/roles/${row.id}`).set('Cookie', kyawZin.cookie);
  manager = { id: row.id, codes: (detail.body as { permission_codes: string[] }).permission_codes };
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  await t.app.get(BackgroundTasks).drain();
  published.length = 0;
});

const roleChanged = (userId: string) => ({
  name: 'session.updated',
  payload: { reason: 'role_changed' },
  rooms: [`user:${userId}`],
});
const events = async () => {
  await t.app.get(BackgroundTasks).drain();
  return published.splice(0);
};
const assign = (body: object, caller = kyawZin) =>
  t.http.post(`/api/v1/employees/${E.E005}/roles`).set('Cookie', caller.cookie).send(body);
const revoke = (assignmentId: string) =>
  t.http
    .post(`/api/v1/employees/${E.E005}/roles/${assignmentId}/revoke`)
    .set('Cookie', kyawZin.cookie)
    .send({});
const setCodes = (codes: readonly string[]) =>
  t.http
    .put(`/api/v1/roles/${manager.id}/permissions`)
    .set('Cookie', kyawZin.cookie)
    .send({ permission_codes: codes });

describe('add-role-permission-matrix · access · Role changes tell the employee’s open sessions', () => {
  it('Scenario: an assignment, a revoke and a repeated revoke — one event each, none for the repeat', async () => {
    const assigned = await assign({ role_id: teamViewer, scope_type: 2, branch_ids: [B3] });
    expect(assigned.status).toBe(201);
    expect(await events()).toStrictEqual([roleChanged(U.E005)]);

    const id = (assigned.body as { id: string }).id;
    expect((await revoke(id)).status).toBe(200);
    expect(await events()).toStrictEqual([roleChanged(U.E005)]);

    expect((await revoke(id)).status).toBe(200);
    expect(await events()).toStrictEqual([]);
  });

  it('Scenario: a refused assignment (409, 403, 404) publishes nothing', async () => {
    const first = await assign({ role_id: teamViewer, scope_type: 2, branch_ids: [B3] });
    expect(first.status).toBe(201);
    await events();
    expect((await assign({ role_id: teamViewer, scope_type: 2, branch_ids: [B3] })).status).toBe(
      409,
    );
    expect((await assign({ role_id: teamViewer, scope_type: 1 }, hnin)).status).toBe(403);
    expect(
      (await assign({ role_id: '0197c0de-0000-7000-8000-000000000000', scope_type: 1 })).status,
    ).toBe(404);
    expect(await events()).toStrictEqual([]);
    expect((await revoke((first.body as { id: string }).id)).status).toBe(200);
  });

  it('Scenario: a set replacement reaches each holder once; the same set and a refusal reach none', async () => {
    const withExtra = [...manager.codes, 'branch.view'].filter(
      (code, index, all) => all.indexOf(code) === index,
    );
    const changed = withExtra.length !== manager.codes.length ? withExtra : manager.codes.slice(1);
    expect((await setCodes(changed)).status).toBe(200);
    const sent = await events();
    expect(sent).toHaveLength(2);
    expect(sent).toStrictEqual(expect.arrayContaining([roleChanged(U.E002), roleChanged(U.E003)]));

    expect((await setCodes([...changed].reverse())).status).toBe(200);
    expect(await events()).toStrictEqual([]);
    expect((await setCodes(['no.such_code'])).status).toBe(400);
    expect(await events()).toStrictEqual([]);
    expect((await setCodes(manager.codes)).status).toBe(200);
    expect(await events()).toHaveLength(2);
  });
});
