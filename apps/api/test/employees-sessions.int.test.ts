import { LoginMethod, RevokeReason, ScopeType } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { BackgroundTasks } from '../src/common/http/background-tasks.js';
import { DomainEvents } from '../src/common/events/domain-events.js';
import { assignRole } from './helpers/roles.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-employee-management tasks 7.3 and 8.2 — the auth spec requirements "An admin reads an employee's
// devices" and "An admin logs an employee out of every device", and the organization requirement
// "Employee changes are announced as in-process events" for P1.EMP.16 (design D10 · D11).
// Monday 05/Oct/2026, 5:00 PM MMT. The resignation events (`employee.deactivated`) wait for the status
// endpoint of PR 11: test pending until it merges.
const E = FIXTURE_IDS.employees;
const U = FIXTURE_IDS.users;
const { B3 } = FIXTURE_IDS.branches;
type Caller = { readonly cookie: string };
let t: SeededApp;
let kyawZin: Caller;
let hnin: Caller;
const raised: { name: string; payload: Record<string, unknown> }[] = [];

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T17:00:00+06:30') });
  [kyawZin, hnin] = await Promise.all([t.signIn('E001'), t.signIn('E002')]);
  const events = t.app.get(DomainEvents);
  for (const name of ['employee.sessions_revoked_by_admin', 'auth.session_revoked']) {
    events.on(name, (event) => {
      raised.push({ name: event.name, payload: { ...event.payload } });
    });
  }
});
afterAll(async () => {
  await t.close();
});

const list = (id: string, caller: Caller = kyawZin) =>
  t.http.get(`/api/v1/employees/${id}/sessions`).set('Cookie', caller.cookie);
const revokeAll = (id: string, body: object = {}, caller: Caller = kyawZin) =>
  t.http
    .post(`/api/v1/employees/${id}/sessions/revoke-all`)
    .set('Cookie', caller.cookie)
    .send(body);
const rowsOf = (res: { headers: Record<string, unknown> }) =>
  t.prisma.audit_events.findMany({ where: { request_id: res.headers['x-request-id'] as string } });
const insertSession = (
  userId: string,
  fields: { id: string; created: string; seen: string; ip: string; label: string; method: number },
) =>
  t.prisma.user_sessions.create({
    data: {
      id: fields.id,
      user_id: userId,
      token_hash: `hash-${fields.id}`,
      login_method: fields.method,
      device_label: fields.label,
      user_agent: 'agent-that-must-not-leak',
      ip_address: fields.ip,
      created_at: new Date(fields.created),
      last_seen_at: new Date(fields.seen),
    },
  });

const ANDROID = '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e71';
const LAPTOP = '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e72';

describe('add-employee-management · auth · An admin reads an employee’s devices', () => {
  beforeAll(async () => {
    await insertSession(U.E004, {
      id: ANDROID,
      created: '2026-10-05T09:01:00+06:30',
      seen: '2026-10-05T09:20:00+06:30',
      ip: '203.0.113.10',
      label: 'Android · Chrome',
      method: LoginMethod.EMAIL_OTP,
    });
    await insertSession(U.E004, {
      id: LAPTOP,
      created: '2026-10-04T17:30:00+06:30',
      seen: '2026-10-04T18:10:00+06:30',
      ip: '198.51.100.7',
      label: 'Windows · Chrome',
      method: LoginMethod.GOOGLE,
    });
  });

  it('Scenario: Ko Aung’s two devices, newest seen first, no secrets', async () => {
    const res = await list(E.E004);
    expect(res.status).toBe(200);
    const body = res.body as { items: Record<string, unknown>[] };
    expect(Object.keys(body)).toStrictEqual(['items']);
    expect(body.items.map((item) => [item.id, item.login_method, item.is_current])).toStrictEqual([
      [ANDROID, 2, false],
      [LAPTOP, 1, false],
    ]);
    expect(body.items[0]).toStrictEqual({
      id: ANDROID,
      device_label: 'Android · Chrome',
      login_method: 2,
      ip_address: '203.0.113.10',
      created_at: '2026-10-05T09:01:00+06:30',
      last_seen_at: '2026-10-05T09:20:00+06:30',
      is_current: false,
    });
    expect(JSON.stringify(res.body)).not.toMatch(/token_hash|user_agent|agent-that-must-not-leak/);
  });

  it('Scenario: A removed device is gone', async () => {
    await t.prisma.user_sessions.update({
      where: { id: LAPTOP },
      data: { revoked_at: new Date(), revoke_reason: RevokeReason.DEVICE_REMOVED },
    });
    const res = await list(E.E004);
    expect((res.body as { items: unknown[] }).items).toHaveLength(1);
    await t.prisma.user_sessions.update({
      where: { id: LAPTOP },
      data: { revoked_at: null, revoke_reason: null },
    });
  });

  it('Scenario: The caller viewing their own record sees is_current', async () => {
    const own = await list(E.E001);
    const items = (own.body as { items: { is_current: boolean }[] }).items;
    expect(items.filter((item) => item.is_current)).toHaveLength(1);
  });

  it('Scenario: No code, and another branch', async () => {
    const without = await list(E.E004, hnin);
    expect([without.status, without.body.code]).toStrictEqual([403, 'forbidden']);
    expect(without.body.context).toMatchObject({ required: 'employee.access_update' });
    await assignRole(t.prisma, {
      name: 'Staff editor',
      employeeId: E.E002,
      codes: ['employee.access_update'],
      scope: ScopeType.BRANCHES,
      branchIds: [B3],
    });
    expect((await list(E.E004, hnin)).status).toBe(200);
    // API-PERM-03: a single-resource GET outside the scope answers 404 (Dev 1's decision on #271, 07/Dec/2026).
    const other = await list(E.E006, hnin); // Ko Htet works at B1
    expect([other.status, other.body.code]).toStrictEqual([404, 'not_found']);
  });
});

describe('add-employee-management · auth · An admin logs an employee out of every device', () => {
  it('Scenario: Ko Aung is logged out everywhere, with the audit row and the events', async () => {
    const aung = await t.signIn('E004'); // a third session; the two above are revoked with it
    raised.length = 0;
    const res = await revokeAll(E.E004, { reason: 'Lost phone' });
    expect(res.status).toBe(204);
    await t.app.get(BackgroundTasks).drain();

    const sessions = await t.prisma.user_sessions.findMany({ where: { user_id: U.E004 } });
    expect(sessions.length).toBeGreaterThanOrEqual(3);
    for (const session of sessions) {
      expect(session).toMatchObject({
        revoke_reason: RevokeReason.ADMIN_REVOKE_ALL,
        revoked_by_user_id: U.E001,
      });
      expect(session.revoked_at).toStrictEqual(new Date('2026-10-05T17:00:00+06:30'));
    }
    const rows = await rowsOf(res);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      action: 'session.revoked',
      reason: 'Lost phone',
      actor_user_id: U.E001,
      after_data: { count: sessions.length, revoke_reason: 3 },
    });
    expect(raised.filter((e) => e.name === 'auth.session_revoked')).toHaveLength(sessions.length);
    expect(raised.filter((e) => e.name === 'employee.sessions_revoked_by_admin')).toStrictEqual([
      {
        name: 'employee.sessions_revoked_by_admin',
        payload: { user_id: U.E004, count: sessions.length, by_user_id: U.E001 },
      },
    ]);

    const next = await t.http.get('/api/v1/me').set('Cookie', aung.cookie);
    expect(next.status).toBe(401);
    expect(next.body).toMatchObject({ code: 'session_revoked', reason: 3 });
    expect((await t.prisma.users.findUniqueOrThrow({ where: { id: U.E004 } })).status).toBe(1);
  });

  it('Scenario: Nothing to revoke is 204 with no audit row and no event', async () => {
    raised.length = 0;
    const res = await revokeAll(E.E008);
    expect(res.status).toBe(204);
    await t.app.get(BackgroundTasks).drain();
    expect(await rowsOf(res)).toHaveLength(0);
    expect(raised).toStrictEqual([]);
  });

  it('Scenario: The reason length — 500 characters pass, 501 are 400 and change nothing', async () => {
    const ok = await revokeAll(E.E008, { reason: 'x'.repeat(500) });
    expect(ok.status).toBe(204);
    const bad = await revokeAll(E.E008, { reason: 'x'.repeat(501) });
    expect(bad.status).toBe(400);
    expect(bad.body.errors[0]).toStrictEqual({
      field: 'reason',
      code: 'too_big',
      params: { maximum: 500 },
    });
  });

  it('Scenario: Without the code the sessions stay and no event is raised', async () => {
    const aung = await t.signIn('E004');
    raised.length = 0;
    const zaw = await t.signIn('E003'); // the seed Manager of B1: no employee.access_update
    const res = await revokeAll(E.E004, {}, zaw);
    expect(res.status).toBe(403);
    await t.app.get(BackgroundTasks).drain();
    expect(raised).toStrictEqual([]);
    const row = await t.prisma.user_sessions.findUniqueOrThrow({ where: { id: aung.sessionId } });
    expect(row.revoked_at).toBeNull();
  });

  it('Scenario: Himself — the caller’s own next request is 401 with reason 3', async () => {
    const own = await t.signIn('E001');
    const res = await revokeAll(E.E001, {}, own);
    expect(res.status).toBe(204);
    const next = await t.http.get('/api/v1/me').set('Cookie', own.cookie);
    expect(next.status).toBe(401);
    expect(next.body).toMatchObject({ code: 'session_revoked', reason: 3 });
  });
});
