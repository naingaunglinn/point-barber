import { ScopeType } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import type { Test } from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { codeRow, createBody } from './helpers/discount-codes.js';
import { assignRole } from './helpers/roles.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-discount-codes task 2.1 — discounts spec "Only the Admin writes codes" and "Codes are listed with
// their usage" (P4-RULE-20 · owner B7 a · ADR-012 · API-PERM-07 · CG-TEST-05). Monday 05/Oct/2026.
const B = FIXTURE_IDS.branches;
type Caller = { readonly cookie: string };
let t: SeededApp;
let kyawZin: Caller;
let hnin: Caller;
let zaw: Caller;
let aung: Caller;
let codeId = '';

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T09:30:00+06:30') });
  [kyawZin, hnin, zaw, aung] = await Promise.all([
    t.signIn('E001'),
    t.signIn('E002'),
    t.signIn('E003'),
    t.signIn('E004'),
  ]);
  codeId = await codeRow(t.prisma, { code: 'FB2000', amount: 2000 });
  // Ko Zaw (Manager · B1) also holds `discount.update` at B1 only, through a test role.
  await assignRole(t.prisma, {
    name: 'Discount editor',
    employeeId: FIXTURE_IDS.employees.E003,
    codes: ['discount.update'],
    scope: ScopeType.BRANCHES,
    branchIds: [B.B1],
  });
});
afterAll(async () => {
  await t.close();
});

const stored = () => t.prisma.discount_codes.findUniqueOrThrow({ where: { id: codeId } });
/** The four writes with valid bodies; built one at a time (supertest closes the shared server). */
const writes = async (caller: Caller): Promise<(readonly [string, () => Test])[]> => {
  const { updated_at: at } = await stored();
  const body = { name_en: 'Changed', expected_updated_at: at.toISOString() };
  const requests: [string, () => Test][] = [
    ['create', () => t.http.post('/api/v1/discount-codes').send(createBody())],
    ['update', () => t.http.patch(`/api/v1/discount-codes/${codeId}`).send(body)],
    ['archive', () => t.http.post(`/api/v1/discount-codes/${codeId}/archive`)],
    ['restore', () => t.http.post(`/api/v1/discount-codes/${codeId}/restore`)],
  ];
  return requests.map(([name, request]) => [name, () => request().set('Cookie', caller.cookie)]);
};

describe('add-discount-codes · discounts · Only the Admin writes codes', () => {
  it('Scenario: The Manager cannot write — 403 forbidden, nothing written', async () => {
    const before = await stored();
    for (const [name, request] of await writes(hnin)) {
      const res = await request();
      expect(res.status, name).toBe(403);
      expect(res.body, name).toMatchObject({ code: 'forbidden' });
    }
    expect(await stored()).toStrictEqual(before);
    expect(await t.prisma.discount_codes.count()).toBe(1);
    expect(
      await t.prisma.audit_events.count({ where: { action: { startsWith: 'discount_code.' } } }),
    ).toBe(0);
  });

  it('Scenario: A branch-scope holder of the code — 403 company_scope_required', async () => {
    const res = await t.http
      .patch(`/api/v1/discount-codes/${codeId}`)
      .set('Cookie', zaw.cookie)
      .send({ name_en: 'New', expected_updated_at: (await stored()).updated_at.toISOString() });
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ code: 'company_scope_required' });
  });

  it('Scenario: The Admin may — 201, 200, 200, 200', async () => {
    const statuses: number[] = [];
    let id = '';
    for (const [name, request] of await writes(kyawZin)) {
      const res = await request();
      statuses.push(res.status);
      if (name === 'create') id = (res.body as { id: string }).id;
    }
    expect(statuses).toStrictEqual([201, 200, 200, 200]);
    expect(id).not.toBe('');
  });
});

describe('add-discount-codes · discounts · Codes are listed with their usage', () => {
  it('Scenario: A barber has no code — 403 forbidden naming discount.view; available is open', async () => {
    for (const path of ['', `/${codeId}`]) {
      const res = await t.http.get(`/api/v1/discount-codes${path}`).set('Cookie', aung.cookie);
      expect(res.status, path).toBe(403);
      expect(res.body, path).toMatchObject({
        code: 'forbidden',
        context: { required: 'discount.view' },
      });
    }
    const open = await t.http
      .get(`/api/v1/discount-codes/available?branch_id=${B.B3}`)
      .set('Cookie', aung.cookie);
    expect(open.status).toBe(200);
  });

  it('Scenario: A branch-scope manager reads the whole master', async () => {
    const res = await t.http.get('/api/v1/discount-codes').set('Cookie', hnin.cookie);
    expect(res.status).toBe(200);
    const detail = await t.http.get(`/api/v1/discount-codes/${codeId}`).set('Cookie', hnin.cookie);
    expect(detail.status).toBe(200);
  });

  it('signed out → 401 on the list and on a write', async () => {
    for (const request of [
      () => t.http.get('/api/v1/discount-codes'),
      () => t.http.post('/api/v1/discount-codes').send(createBody()),
    ]) {
      const res = await request();
      expect(res.status).toBe(401);
    }
  });
});
