import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { revalidateJobs } from './helpers/branches.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-employee-management task 4.3 — organization spec "The website rating is 1.0 to 5.0 in half steps
// and has its own endpoint" (P1.EMP.12 · D-UX-05 · OPEN-37 · employees_public_rating_chk · API-PUB-03).
// Monday 05/Oct/2026 from 9:30 AM MMT. No worker runs in test:int: every queued site.revalidate job
// stays in pgboss.job and each test compares the queue before and after its requests.
const E = FIXTURE_IDS.employees;
type Caller = { readonly cookie: string };
let t: SeededApp;
let kyawZin: Caller;
let hnin: Caller;
let zaw: Caller;
let aung: Caller;

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T09:30:00+06:30') });
  [kyawZin, hnin, zaw, aung] = await Promise.all([
    t.signIn('E001'),
    t.signIn('E002'),
    t.signIn('E003'),
    t.signIn('E004'),
  ]);
});
afterAll(async () => {
  await t.close();
});

const put = (id: string, value: unknown, caller: Caller = kyawZin) =>
  t.http
    .put(`/api/v1/employees/${id}/public-rating`)
    .set('Cookie', caller.cookie)
    .send({ public_rating: value });
const patch = (id: string, body: object, caller: Caller = kyawZin) =>
  t.http.patch(`/api/v1/employees/${id}`).set('Cookie', caller.cookie).send(body);
const stored = async (id: string) =>
  (await t.prisma.employees.findUniqueOrThrow({ where: { id } })).public_rating?.toNumber() ?? null;
const rowsOf = (res: { headers: Record<string, unknown> }) =>
  t.prisma.audit_events.findMany({ where: { request_id: res.headers['x-request-id'] as string } });
const jobsDuring = async (work: () => Promise<unknown>) => {
  const before = (await revalidateJobs(t.prisma)).length;
  await work();
  return (await revalidateJobs(t.prisma)).slice(before);
};
const errorsOf = (res: { body: unknown }) => (res.body as { errors: unknown[] }).errors;

describe('add-employee-management · organization · The website rating has its own endpoint', () => {
  it('Scenario: Ma Hnin rates Ko Aung 4.5', async () => {
    const jobs = await jobsDuring(async () => {
      const res = await put(E.E004, 4.5, hnin);
      expect(res.status).toBe(200);
      expect(res.body).toStrictEqual({ public_rating: 4.5 });
      const rows = await rowsOf(res);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        action: 'employee.rating_set',
        entity_type: 'employees',
        entity_id: E.E004,
        actor_user_id: FIXTURE_IDS.users.E002,
        before_data: { public_rating: null },
        after_data: { public_rating: 4.5 },
      });
    });
    expect(jobs).toStrictEqual([{ tags: ['barbers'] }]);
    expect(await stored(E.E004)).toBe(4.5);
  });

  it('Scenario: The same value', async () => {
    const jobs = await jobsDuring(async () => {
      const res = await put(E.E004, 4.5);
      expect(res.status).toBe(200);
      expect(res.body).toStrictEqual({ public_rating: 4.5 });
      expect(await rowsOf(res)).toHaveLength(0);
    });
    expect(jobs).toStrictEqual([]);
  });

  it('Scenario: The boundaries', async () => {
    expect((await put(E.E004, 1.0)).status).toBe(200);
    expect((await put(E.E004, 5.0)).status).toBe(200);
    for (const [value, code] of [
      [0.5, 'too_small'],
      [5.5, 'too_big'],
      [4.7, 'not_multiple_of'],
    ] as const) {
      const res = await put(E.E004, value);
      expect(res.status, String(value)).toBe(400);
      expect(errorsOf(res)[0], String(value)).toMatchObject({ field: 'public_rating', code });
    }
    expect(await stored(E.E004)).toBe(5);
  });

  it('Scenario: Clearing', async () => {
    const res = await put(E.E004, null);
    expect(res.status).toBe(200);
    expect(res.body).toStrictEqual({ public_rating: null });
    expect(await stored(E.E004)).toBeNull();
  });

  it('Scenario: Another branch and no code', async () => {
    await put(E.E004, 3.5);
    // Ko Zaw (Manager, B1) cannot reach Ko Aung (B3); Ko Aung has no rating code.
    for (const caller of [zaw, aung]) {
      const res = await put(E.E004, 1.5, caller);
      expect(res.status).toBe(403);
      expect(res.body).toMatchObject({ code: 'forbidden' });
    }
    expect(await stored(E.E004)).toBe(3.5);
  });

  it('Scenario: An unknown employee is 404', async () => {
    const res = await put('0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e70', 4);
    expect(res.status).toBe(404);
  });

  it('Scenario: The same rules through PATCH', async () => {
    const invalid = await patch(E.E004, { public_rating: 4.7 });
    expect(invalid.status).toBe(400);
    expect(errorsOf(invalid)[0]).toMatchObject({ field: 'public_rating', code: 'not_multiple_of' });
    const jobs = await jobsDuring(async () => {
      const res = await patch(E.E004, { public_rating: 4 }, hnin);
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ public_rating: 4 });
      const rows = await rowsOf(res);
      expect(rows.map((row) => row.action)).toStrictEqual(['employee.rating_set']);
    });
    expect(jobs).toStrictEqual([{ tags: ['barbers'] }]);
    const again = await jobsDuring(async () => {
      const res = await patch(E.E004, { public_rating: 4 }, hnin);
      expect(res.status).toBe(200);
      expect(await rowsOf(res)).toHaveLength(0);
    });
    expect(again).toStrictEqual([]);
  });

  it('Scenario: The rating with a profile member is two audit rows and one job', async () => {
    const jobs = await jobsDuring(async () => {
      const res = await patch(E.E004, { public_rating: 2, phone: '09 7800 0004' });
      expect(res.status).toBe(200);
      const rows = await rowsOf(res);
      expect(rows.map((row) => row.action).sort()).toStrictEqual([
        'employee.rating_set',
        'employee.update',
      ]);
    });
    expect(jobs).toStrictEqual([{ tags: ['barbers'] }]);
  });
});
