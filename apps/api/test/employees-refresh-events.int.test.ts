import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { type DomainEvent, DomainEvents } from '../src/common/events/domain-events.js';
import { BackgroundTasks } from '../src/common/http/background-tasks.js';
import { addCodeToRole, revalidateJobs } from './helpers/branches.js';
import { createPerson, testCompany } from './helpers/people.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-employee-management tasks 4.4 / 6.4 — organization spec "Changes to what the website shows queue a
// refresh of the barbers" (API-PUB-03), "Changing the earnings flag tells the employee's session" (P1-RULE-06)
// and "Employee changes are announced as in-process events" (P1.EMP.07 / 08 · owner RT-9); task 13b.1 adds the
// `session.updated` each of those two changes collects for the user's sockets (Part 1 §11 · add-realtime-gateway
// "The `session.updated` event and its one builder"). Monday 05/Oct/2026 at 9:30 AM MMT. The status change and the create are covered with their own groups (5 and 3).
const E = FIXTURE_IDS.employees;
const U = FIXTURE_IDS.users;
const { B1, B3 } = FIXTURE_IDS.branches;
let t: SeededApp;
let kyawZin: { readonly cookie: string };
let aung: { readonly cookie: string };
const seen: DomainEvent[] = [];
const sessionUpdates: DomainEvent[] = [];

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T09:30:00+06:30') });
  await addCodeToRole(t.prisma, 'Manager', 'employee.branch_assign');
  [kyawZin, aung] = await Promise.all([t.signIn('E001'), t.signIn('E004')]);
  const events = t.app.get(DomainEvents);
  for (const name of ['employee.flag_changed', 'employee.scope_changed']) {
    events.on(name, (event) => {
      seen.push(event);
    });
  }
  events.on('session.updated', (event) => {
    sessionUpdates.push(event);
  });
});
afterAll(async () => {
  await t.close();
});
beforeEach(() => {
  seen.length = 0;
  sessionUpdates.length = 0;
});

const patch = (id: string, body: object) =>
  t.http.patch(`/api/v1/employees/${id}`).set('Cookie', kyawZin.cookie).send(body);
const assign = (id: string, body: object) =>
  t.http.post(`/api/v1/employees/${id}/branches`).set('Cookie', kyawZin.cookie).send(body);
const end = (id: string, assignmentId: string, body: object) =>
  t.http
    .post(`/api/v1/employees/${id}/branches/${assignmentId}/end`)
    .set('Cookie', kyawZin.cookie)
    .send(body);
const jobs = async () => (await revalidateJobs(t.prisma)).length;
const raised = async () => {
  await t.app.get(BackgroundTasks).drain();
  return seen.splice(0);
};
const sessionUpdated = (userId: string, reason: string) => ({
  name: 'session.updated',
  payload: { reason },
  rooms: [`user:${userId}`],
});
const updates = async () => {
  await t.app.get(BackgroundTasks).drain();
  return sessionUpdates.splice(0);
};

describe('add-employee-management · organization · Changes to what the website shows queue a refresh', () => {
  it('Scenario: a website field queues one job, even when several are sent', async () => {
    const before = await jobs();
    const res = await patch(E.E004, {
      public_profile: true,
      public_specialty_en: 'Fade and classic cuts',
    });
    expect(res.status).toBe(200);
    expect(await jobs()).toBe(before + 1);
    expect((await revalidateJobs(t.prisma)).at(-1)).toStrictEqual({ tags: ['barbers'] });
  });

  it('Scenario: a field the site does not show, and an unchanged repeat, queue none', async () => {
    const before = await jobs();
    expect((await patch(E.E004, { internal_notes: 'Prefers early shifts' })).status).toBe(200);
    expect((await patch(E.E004, { phone: '09 7800 0004' })).status).toBe(200);
    expect((await patch(E.E004, { public_specialty_en: 'Fade and classic cuts' })).status).toBe(
      200,
    );
    expect(await jobs()).toBe(before);
  });

  it('Scenario: each assignment and each end queues one job, whatever public_profile is', async () => {
    const person = await createPerson(t.prisma, await testCompany(t.prisma));
    const before = await jobs();
    const first = await assign(E.E004, { branch_id: B1 });
    expect(first.status).toBe(201);
    const second = await assign(person.employeeId, { branch_id: B3 });
    expect(second.status).toBe(201);
    expect(await jobs()).toBe(before + 2);
    const ended = await end(person.employeeId, second.body.id, { effective_to: '2026-10-31' });
    expect(ended.status).toBe(200);
    expect(await jobs()).toBe(before + 3);
  });

  it('Scenario: a refused or repeated request queues none', async () => {
    const before = await jobs();
    expect((await assign(E.E004, { branch_id: B3 })).status).toBe(409);
    const row = await t.prisma.employee_branches.findFirstOrThrow({
      where: { employee_id: E.E009, branch_id: B3 },
    });
    expect((await end(E.E009, row.id, { effective_to: '2026-09-30' })).status).toBe(200);
    expect((await end(E.E009, row.id, { effective_to: '2026-10-05' })).status).toBe(409);
    expect(await jobs()).toBe(before);
  });
});

describe('add-employee-management · organization · Changing the earnings flag tells the employee session', () => {
  const effective = async () =>
    (await t.http.get('/api/v1/me').set('Cookie', aung.cookie)).body.effective.show_own_earnings;

  it('Scenario: showing Ko Aung his earnings raises one event and /me follows', async () => {
    const res = await patch(E.E004, { show_own_earnings: true });
    expect(res.status).toBe(200);
    expect(await raised()).toStrictEqual([
      { name: 'employee.flag_changed', payload: { user_id: U.E004, reason: 'flag_changed' } },
    ]);
    expect(await updates()).toStrictEqual([sessionUpdated(U.E004, 'flag_changed')]);
    expect(await effective()).toBe(true);
  });

  it('Scenario: the same value again raises none', async () => {
    expect((await patch(E.E004, { show_own_earnings: true })).status).toBe(200);
    expect(await raised()).toStrictEqual([]);
    expect(await updates()).toStrictEqual([]);
  });

  it('Scenario: following the company again raises the event and /me shows the company switch', async () => {
    expect((await patch(E.E004, { show_own_earnings: null })).status).toBe(200);
    expect(await raised()).toHaveLength(1);
    expect(await updates()).toStrictEqual([sessionUpdated(U.E004, 'flag_changed')]);
    expect(await effective()).toBe(false);
  });

  it('Scenario: another member raises none, and a refused request raises none', async () => {
    expect((await patch(E.E004, { internal_notes: 'Note' })).status).toBe(200);
    expect((await patch(E.E004, { name_mm: null })).status).toBe(400);
    expect(await raised()).toStrictEqual([]);
    expect(await updates()).toStrictEqual([]);
  });
});

describe('add-employee-management · organization · A branch assignment changes the user scope (RT-9)', () => {
  it('Scenario: an assign and an end each raise employee.scope_changed for the user, a refusal none', async () => {
    const person = await createPerson(t.prisma, await testCompany(t.prisma));
    const res = await assign(person.employeeId, { branch_id: B3 });
    expect(res.status).toBe(201);
    expect(await raised()).toStrictEqual([
      { name: 'employee.scope_changed', payload: { user_id: person.userId } },
    ]);
    expect(await updates()).toStrictEqual([sessionUpdated(person.userId, 'scope_changed')]);
    expect((await assign(person.employeeId, { branch_id: B3 })).status).toBe(409);
    expect(await raised()).toStrictEqual([]);
    expect(await updates()).toStrictEqual([]);
    expect((await end(person.employeeId, res.body.id, { effective_to: '2026-10-31' })).status).toBe(
      200,
    );
    expect(await raised()).toStrictEqual([
      { name: 'employee.scope_changed', payload: { user_id: person.userId } },
    ]);
    expect(await updates()).toStrictEqual([sessionUpdated(person.userId, 'scope_changed')]);
    // Ended again with the same date: nothing changed, nothing raised.
    expect((await end(person.employeeId, res.body.id, { effective_to: '2026-10-31' })).status).toBe(
      200,
    );
    expect(await raised()).toStrictEqual([]);
    expect(await updates()).toStrictEqual([]);
  });

  it('Scenario: a refused assignment (403, 404) raises no session.updated', async () => {
    const person = await createPerson(t.prisma, await testCompany(t.prisma));
    const unknownEmployee = '0199a3f2-0000-7000-8003-00000000ffff';
    expect((await assign(unknownEmployee, { branch_id: B3 })).status).toBe(404);
    const denied = await t.http
      .post(`/api/v1/employees/${person.employeeId}/branches`)
      .set('Cookie', aung.cookie)
      .send({ branch_id: B3 });
    expect(denied.status).toBe(403);
    expect(await updates()).toStrictEqual([]);
    expect(await raised()).toStrictEqual([]);
  });
});
