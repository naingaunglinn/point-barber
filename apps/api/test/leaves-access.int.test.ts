import { type Leave, leaveSchema } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { leaveRow } from './builders/leaves.js';
import { E, body, leavesHttp, type LeavesHttp } from './helpers/leaves-http.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-leave-requests task 2.4 — "A leave is requested by the employee, or on their behalf with leave.create" and
// "Read one leave": the access answers of every route over HTTP (API-PERM-03 · ADR-012 · P1-RULE-11). Monday
// 05/Oct/2026; Ma Hnin (E002) and Ko Zaw (E003) are the Managers of B3 and B1, Ko Aung (E004) and Ko Min (E005) the
// B3 barbers, U Kyaw Zin (E001) the company admin.
const at = (local: string) => new Date(`${local}+06:30`);
let t: SeededApp;
let api: LeavesHttp;

beforeAll(async () => {
  t = await startSeededApp({ now: at('2026-10-05T09:00:00') });
  api = await leavesHttp(t, ['E001', 'E002', 'E003', 'E004', 'E005']);
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  // hard-delete: CG-TEST-09 — every test builds the leaves it reads
  await t.prisma.leaves.deleteMany();
});

const leaveOf = (answer: { body: unknown }): Leave => leaveSchema.parse(answer.body);
const problemOf = (answer: { body: unknown }) => answer.body as Record<string, unknown>;

describe('add-leave-requests · leave · The access answers of every route', () => {
  it('create: Ko Aung for himself 201 · for Ko Min 403 leave.create · Ma Hnin for Ko Min 201 · Ko Zaw for Ko Min 403', async () => {
    expect((await api.create('E004', body('2026-10-08'))).status).toBe(201);
    const barber = await api.create('E004', body('2026-10-08', { employee_id: E.E005 }));
    expect(barber.status).toBe(403);
    expect(problemOf(barber)).toMatchObject({
      code: 'forbidden',
      context: { required: 'leave.create' },
    });
    expect((await api.create('E002', body('2026-10-08', { employee_id: E.E005 }))).status).toBe(
      201,
    );
    const zaw = await api.create('E003', body('2026-10-09', { employee_id: E.E005 }));
    expect(zaw.status).toBe(403);
    expect(problemOf(zaw).code).toBe('forbidden');
  });

  it('read: Ko Min reading Ko Aung’s leave 403 leave.view · Ko Zaw 404 · Ko Min reading his own, requested by Ma Hnin, 200', async () => {
    const aung = await leaveRow(t.prisma, { employee: 'E004', start: '2026-10-08' });
    const colleague = await api.read('E005', aung);
    expect(colleague.status).toBe(403);
    expect(problemOf(colleague)).toMatchObject({
      code: 'forbidden',
      context: { required: 'leave.view' },
    });
    const zaw = await api.read('E003', aung);
    expect(zaw.status).toBe(404);
    const own = await leaveRow(t.prisma, {
      employee: 'E005',
      requestedBy: 'E002',
      start: '2026-10-04',
    });
    const res = await api.read('E005', own);
    expect(res.status).toBe(200);
    expect(leaveOf(res).employee_id).toBe(FIXTURE_IDS.employees.E005);
  });

  it('list: Ko Aung on GET /v1/leaves is 403 leave.view', async () => {
    const res = await api.call('get', 'E004', '/leaves');
    expect(res.status).toBe(403);
    expect(problemOf(res)).toMatchObject({
      code: 'forbidden',
      context: { required: 'leave.view' },
    });
  });

  it('approve: Ma Hnin 200 · Ko Zaw 403 · Ko Aung 403 leave.approve', async () => {
    const id = await leaveRow(t.prisma, { employee: 'E005', start: '2026-10-06' });
    const aung = await api.approve('E004', id);
    expect(aung.status).toBe(403);
    expect(problemOf(aung)).toMatchObject({
      code: 'forbidden',
      context: { required: 'leave.approve' },
    });
    expect((await api.approve('E003', id)).status).toBe(403);
    expect((await api.approve('E002', id)).status).toBe(200);
  });

  it('signed out: every route answers 401', async () => {
    const id = await leaveRow(t.prisma, { employee: 'E004', start: '2026-10-08' });
    const answers = await Promise.all([
      t.http.get('/api/v1/leaves'),
      t.http.get('/api/v1/me/leaves'),
      t.http.post('/api/v1/leaves').send(body('2026-10-09')),
      t.http.get(`/api/v1/leaves/${id}`),
      t.http.patch(`/api/v1/leaves/${id}`).send({ reason: 'x' }),
      t.http.post(`/api/v1/leaves/${id}/cancel`).send({}),
      t.http.post(`/api/v1/leaves/${id}/approve`).send({}),
      t.http.post(`/api/v1/leaves/${id}/reject`).send({ decision_note: 'x' }),
      t.http.get(`/api/v1/leaves/${id}/affected-bookings`),
    ]);
    expect(answers.map((res) => res.status)).toStrictEqual(Array(9).fill(401));
  });
});
