import { ScopeType } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { assignRole } from './helpers/roles.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';
import { codeJobs, requestCode } from './helpers/sign-in.js';

// add-employee-management tasks 7.1 and 7.2 — the auth spec requirements "The invite is resent only
// while the user is INVITED and at most once every 60 seconds" and "Cancelling an invite disables the
// login and keeps the record" (P1.EMP.13 / 14 · D-AUTH-03 · API-LIM-02 · P1-RULE-02). Monday 05/Oct/2026
// from 9:00 AM MMT; the fake clock is moved by each scenario. The e-mail of the resend (link only, no
// token) and the daily hold are in employees-invite-mail.int.test.ts (tasks 3.7 / 3.8); "the way back"
// (status 0 then 1, task 5.x) is a test pending until PR 11 merges.
const E = FIXTURE_IDS.employees;
const { B3 } = FIXTURE_IDS.branches;
type Caller = { readonly cookie: string };
let t: SeededApp;
let kyawZin: Caller;
let hnin: Caller;

const at = (time: string) => t.clock?.set(new Date(`2026-10-05T${time}+06:30`));

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T09:00:00+06:30') });
  [kyawZin, hnin] = await Promise.all([t.signIn('E001'), t.signIn('E002')]);
});
afterAll(async () => {
  await t.close();
});

const resend = (id: string, caller: Caller = kyawZin) =>
  t.http.post(`/api/v1/employees/${id}/invite/resend`).set('Cookie', caller.cookie).send({});
const cancel = (id: string, caller: Caller = kyawZin) =>
  t.http.post(`/api/v1/employees/${id}/invite/cancel`).set('Cookie', caller.cookie).send({});
const rowsOf = (res: { headers: Record<string, unknown> }) =>
  t.prisma.audit_events.findMany({ where: { request_id: res.headers['x-request-id'] as string } });
const userOf = (userId: string) => t.prisma.users.findUniqueOrThrow({ where: { id: userId } });

describe('add-employee-management · auth · The invite is resent only while INVITED, once a minute', () => {
  it("Scenario: Ma Thida's first resend and the 60-second cooldown", async () => {
    at('09:00:00');
    const first = await resend(E.E008);
    expect(first.status).toBe(202);
    expect(first.body).toStrictEqual({ invite_last_sent_at: '2026-10-05T09:00:00+06:30' });
    const rows = await rowsOf(first);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      action: 'employee.invite_resend',
      actor_user_id: FIXTURE_IDS.users.E001,
    });
    expect(JSON.stringify(rows[0])).not.toMatch(/https?:|token/);
    expect((await userOf(FIXTURE_IDS.users.E008)).invite_last_sent_at).toStrictEqual(
      new Date('2026-10-05T09:00:00+06:30'),
    );

    at('09:00:59');
    const early = await resend(E.E008);
    expect(early.status).toBe(429);
    expect(early.body).toMatchObject({ code: 'rate_limited', retry_after: 1 });
    expect(early.headers['retry-after']).toBe('1');
    expect(await rowsOf(early)).toHaveLength(0);

    at('09:01:00');
    const second = await resend(E.E008);
    expect(second.status).toBe(202);
    expect(second.body).toStrictEqual({ invite_last_sent_at: '2026-10-05T09:01:00+06:30' });
  });

  it('Scenario: Only while invited — ACTIVE and DISABLED users are 409 with context.status', async () => {
    const active = await resend(E.E004);
    expect([active.status, active.body.code, active.body.context]).toStrictEqual([
      409,
      'invalid_transition',
      { status: 1 },
    ]);
    const disabled = await resend(E.E009);
    expect([disabled.status, disabled.body.code, disabled.body.context]).toStrictEqual([
      409,
      'invalid_transition',
      { status: 0 },
    ]);
  });

  it('Scenario: Who may — the seed Manager has no code; "Staff editor" at B3 reaches B3 only', async () => {
    at('09:30:00');
    const without = await resend(E.E008, hnin);
    expect([without.status, without.body.code]).toStrictEqual([403, 'forbidden']);
    expect(without.body.context).toMatchObject({ required: 'employee.access_update' });

    await assignRole(t.prisma, {
      name: 'Staff editor',
      employeeId: E.E002,
      codes: ['employee.access_update'],
      scope: ScopeType.BRANCHES,
      branchIds: [B3],
    });
    expect((await resend(E.E008, hnin)).status).toBe(202);
    const other = await resend(E.E006, hnin); // Ko Htet works at B1
    expect([other.status, other.body.code]).toStrictEqual([403, 'forbidden']);
  });

  it('Scenario: An unknown employee is 404', async () => {
    const res = await resend('0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e70');
    expect(res.status).toBe(404);
  });
});

describe('add-employee-management · auth · Cancelling an invite disables the login and keeps the record', () => {
  it("Scenario: Ma Thida's invite is cancelled, twice is 409, an active user is 409", async () => {
    at('10:00:00');
    const res = await cancel(E.E008);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: E.E008, status: 1, user: { status: 0 } });
    const rows = await rowsOf(res);
    expect(rows.map((row) => row.action)).toStrictEqual(['employee.invite_cancel']);
    const open = await t.prisma.employee_branches.findMany({
      where: { employee_id: E.E008, effective_to: null },
    });
    expect(open.length).toBeGreaterThan(0);

    const twice = await cancel(E.E008);
    expect([twice.status, twice.body.code, twice.body.context]).toStrictEqual([
      409,
      'invalid_transition',
      { status: 0 },
    ]);
    const active = await cancel(E.E004);
    expect([active.status, active.body.context]).toStrictEqual([409, { status: 1 }]);
    expect((await userOf(FIXTURE_IDS.users.E004)).status).toBe(1);
  });

  it('Scenario: She can no longer sign in — a code request answers 202 and sends no mail', async () => {
    // The resends of the first scenario queued invite jobs; a code request adds none.
    const before = await codeJobs(t, 'thida@point.test');
    const res = await requestCode(t, 'thida@point.test');
    expect(res.status).toBe(202);
    expect(await codeJobs(t, 'thida@point.test')).toBe(before);
  });
});
