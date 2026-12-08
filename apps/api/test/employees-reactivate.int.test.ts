import { EmployeeStatus, UserStatus, businessDateOf } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { codeJobs, latestCode, requestCode, verify } from './helpers/sign-in.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-employee-management task 5.4 — organization spec "Re-activation enables the login again and restores
// nothing else" (P1.EMP.05 · D-EMP-04 · P1-RULE-02). Monday 05/Oct/2026; the clock is moved by each scenario.
// U Kyaw Zin acts; the people he re-activates are Ma Thida (E008) and Ko Naing (E009), never himself.
const E = FIXTURE_IDS.employees;
const U = FIXTURE_IDS.users;
const THIDA = 'thida@point.test';
const NAING = 'naing@point.test';
type Caller = { readonly cookie: string };
let t: SeededApp;
let kyawZin: Caller;

const at = (time: string) => t.clock?.set(new Date(`2026-10-05T${time}+06:30`));
const setStatus = (id: string, body: object) =>
  t.http.post(`/api/v1/employees/${id}/status`).set('Cookie', kyawZin.cookie).send(body);
const day = (value: Date | null) => (value === null ? null : businessDateOf(value));
const userOf = (id: string) => t.prisma.users.findUniqueOrThrow({ where: { id } });

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T09:00:00+06:30') });
  kyawZin = await t.signIn('E001');
});
afterAll(async () => {
  await t.close();
});

describe('add-employee-management · organization · Re-activation enables the login again and restores nothing else', () => {
  it('Scenario: Ma Thida signed in once, left and came back', async () => {
    at('09:01:00');
    await requestCode(t, THIDA);
    const code = await latestCode(t, THIDA);
    expect(code).toBeDefined();
    const signedIn = await verify(t, THIDA, code ?? '');
    expect(signedIn.status).toBe(200);
    expect((await userOf(U.E008)).activated_at).toStrictEqual(
      new Date('2026-10-05T09:01:00+06:30'),
    );

    at('17:00:00');
    const left = await setStatus(E.E008, { status: 0 });
    expect(left.status).toBe(200);
    expect((await userOf(U.E008)).status).toBe(UserStatus.DISABLED);

    at('17:10:00');
    const back = await setStatus(E.E008, { status: 1 });
    expect(back.status).toBe(200);
    expect(back.body).toMatchObject({ status: EmployeeStatus.ACTIVE, warnings: [] });
    expect((await userOf(U.E008)).status).toBe(UserStatus.ACTIVE);
    const assignment = await t.prisma.employee_branches.findFirstOrThrow({
      where: { employee_id: E.E008 },
    });
    expect(day(assignment.effective_to)).toBe('2026-10-05');
    const open = await t.prisma.user_sessions.count({
      where: { user_id: U.E008, revoked_at: null },
    });
    expect(open).toBe(0);
    const rows = await t.prisma.audit_events.findMany({
      where: { request_id: back.headers['x-request-id'] as string },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      action: 'employee.status',
      before_data: { status: EmployeeStatus.INACTIVE },
      after_data: { status: EmployeeStatus.ACTIVE },
    });
  });

  it('Scenario: Ko Naing never signed in — INVITED, his old assignment stays closed, no mail', async () => {
    at('17:20:00');
    const jobsBefore = await codeJobs(t, NAING);
    const res = await setStatus(E.E009, { status: 1 });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: EmployeeStatus.ACTIVE, warnings: [] });
    const user = await userOf(U.E009);
    expect([user.status, user.activated_at]).toStrictEqual([UserStatus.INVITED, null]);
    const assignment = await t.prisma.employee_branches.findFirstOrThrow({
      where: { employee_id: E.E009 },
    });
    expect(day(assignment.effective_to)).toBe('2026-09-30');
    expect(await codeJobs(t, NAING)).toBe(jobsBefore);
  });

  it('Scenario: Sign-in after re-activation — Ko Naing becomes ACTIVE', async () => {
    at('17:30:00');
    await requestCode(t, NAING, '203.0.113.60');
    const code = await latestCode(t, NAING);
    expect(code).toBeDefined();
    const res = await verify(t, NAING, code ?? '', { ip: '203.0.113.60' });
    expect(res.status).toBe(200);
    const user = await userOf(U.E009);
    expect(user.status).toBe(UserStatus.ACTIVE);
    expect(user.activated_at).not.toBeNull();
  });
});
