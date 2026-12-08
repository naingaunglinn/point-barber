import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { resetCategories } from './builders/payroll-categories.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';
import { FixedClock } from './helpers/test-app.js';

// add-salaries-pay-tab task 4.7 — P5.CAT.04 / 05 (spec "A category is archived and restored, never
// deleted"; D-DAT-05 · SA6) and, in the same file, the audit rows of task 4.8 (spec "Category writes leave
// one audit row each"; P5-RULE-19 · API-AUD-01). Archive at 11:00:00 AM on 05/Oct/2026. Ma Hnin holds no code.
const API = '/api/v1/payroll-categories';
const WROTE = new Date('2026-10-05T10:00:00.123+06:30');
const AT = new Date('2026-10-05T11:00:00+06:30');
const MEAL = 'ထမင်းစရိတ်';

let s: SeededApp;
let clock: FixedClock;
let cookie: string;
let system: Map<number, string>;
let meal: string;

// audit_events is append-only (42501 on delete): a case reads only the rows written since its snapshot.
let known = new Set<string>();
beforeAll(async () => {
  clock = new FixedClock(WROTE);
  s = await startSeededApp({ clock });
  cookie = (await s.signIn('E001')).cookie;
});
afterAll(() => s.close());
beforeEach(async () => {
  clock.set(WROTE);
  system = await resetCategories(s.prisma, WROTE);
  meal = await addCategory(MEAL);
  known = new Set(
    (await s.prisma.audit_events.findMany({ select: { id: true } })).map((r) => r.id),
  );
});

async function addCategory(name: string, extra: Record<string, unknown> = {}): Promise<string> {
  const company = await s.prisma.companies.findFirstOrThrow({ select: { id: true } });
  const id = randomUUID();
  await s.prisma.payroll_line_categories.create({
    data: {
      id,
      company_id: company.id,
      name_mm: name,
      kind: 1,
      sort_order: 9,
      created_at: WROTE,
      updated_at: WROTE,
      ...extra,
    },
  });
  return id;
}
const act = (id: string, verb: 'archive' | 'restore', who = cookie) =>
  s.http.post(`${API}/${id}/${verb}`).set('Cookie', who);
const stored = (id: string) =>
  s.prisma.payroll_line_categories.findUniqueOrThrow({ where: { id } });
const audits = async (action: string, entityId?: string) =>
  (await s.prisma.audit_events.findMany({ where: { action } })).filter(
    (row) => !known.has(row.id) && (entityId === undefined || row.entity_id === entityId),
  );

describe('archive and restore (P5.CAT.04 / 05)', () => {
  it('Scenario: Archive and restore — archived_at 11:00:00, status kept; restore keeps status and sort_order', async () => {
    clock.set(AT);
    const archived = await act(meal, 'archive');
    expect(archived.status).toBe(200);
    expect(archived.body).toMatchObject({ archived_at: '2026-10-05T11:00:00+06:30', status: 1 });
    const restored = await act(meal, 'restore');
    expect(restored.status).toBe(200);
    expect(restored.body).toMatchObject({ archived_at: null, status: 1, sort_order: 9 });
  });

  it('an INACTIVE category keeps status 0 through archive and restore', async () => {
    const off = await addCategory('Paused', { status: 0 });
    await act(off, 'archive');
    await act(off, 'restore');
    expect((await stored(off)).status).toBe(0);
  });

  it('Scenario: A system row cannot be archived — 409 system_row, no audit row', async () => {
    const res = await act(system.get(1) as string, 'archive');
    expect([res.status, res.body.code]).toStrictEqual([409, 'system_row']);
    expect((await stored(system.get(1) as string)).archived_at).toBeNull();
    expect(await audits('payroll_category.archive')).toHaveLength(0);
  });

  it('Scenario: A repeat — the second archive is 200 and writes one audit row only; so does a repeated restore', async () => {
    clock.set(AT);
    await act(meal, 'archive');
    const again = await act(meal, 'archive');
    expect([again.status, again.body.archived_at]).toStrictEqual([
      200,
      '2026-10-05T11:00:00+06:30',
    ]);
    expect(await audits('payroll_category.archive', meal)).toHaveLength(1);
    await act(meal, 'restore');
    expect((await act(meal, 'restore')).status).toBe(200);
    expect(await audits('payroll_category.restore', meal)).toHaveLength(1);
  });

  it('Scenario: A clash on restore — a new category took the name, so the restore is 409 already_exists', async () => {
    await act(meal, 'archive');
    await addCategory(MEAL);
    const res = await act(meal, 'restore');
    expect([res.status, res.body.code]).toStrictEqual([409, 'already_exists']);
    expect((await stored(meal)).archived_at).not.toBeNull();
    expect(await audits('payroll_category.restore')).toHaveLength(0);
  });

  it('an unknown or malformed id is 404; Ma Hnin is 403 forbidden (payroll_category.delete); anonymous 401', async () => {
    for (const id of [randomUUID(), 'not-a-uuid']) {
      expect((await act(id, 'archive')).status).toBe(404);
      expect((await act(id, 'restore')).status).toBe(404);
    }
    const hnin = (await s.signIn('E002')).cookie;
    for (const verb of ['archive', 'restore'] as const) {
      const res = await act(meal, verb, hnin);
      expect([res.status, res.body.code, res.body.context]).toStrictEqual([
        403,
        'forbidden',
        { required: 'payroll_category.delete' },
      ]);
    }
    expect((await s.http.post(`${API}/${meal}/archive`)).status).toBe(401);
    expect((await stored(meal)).archived_at).toBeNull();
  });
});

describe('audit rows (P5-RULE-19 · API-AUD-01)', () => {
  it('Scenario: Create then rename — one create and one update row, branch_id null, the update holds before and after', async () => {
    const created = await s.http
      .post(API)
      .set('Cookie', cookie)
      .send({ name_mm: 'Bonus', kind: 1 });
    expect(created.status).toBe(201);
    clock.set(AT);
    const renamed = await s.http
      .patch(`${API}/${created.body.id}`)
      .set('Cookie', cookie)
      .send({ name_mm: 'Meal allowance', expected_updated_at: created.body.updated_at });
    expect(renamed.status).toBe(200);
    const [create] = await audits('payroll_category.create', created.body.id);
    const [update] = await audits('payroll_category.update', created.body.id);
    expect(await audits('payroll_category.create', created.body.id)).toHaveLength(1);
    expect(await audits('payroll_category.update', created.body.id)).toHaveLength(1);
    expect(create).toMatchObject({
      branch_id: null,
      entity_type: 'payroll_line_categories',
      after_data: { name_mm: 'Bonus', kind: 1, sort_order: 10 },
    });
    expect(update).toMatchObject({
      branch_id: null,
      before_data: { name_mm: 'Bonus' },
      after_data: { name_mm: 'Meal allowance' },
    });
  });

  it('archive and restore each write one row with branch_id null', async () => {
    clock.set(AT);
    await act(meal, 'archive');
    await act(meal, 'restore');
    expect(await audits('payroll_category.archive', meal)).toMatchObject([
      { branch_id: null, after_data: { archived_at: '2026-10-05T11:00:00+06:30' } },
    ]);
    expect(await audits('payroll_category.restore', meal)).toMatchObject([
      { branch_id: null, after_data: { archived_at: null } },
    ]);
  });

  it('a no-op PATCH and a refusal write no row', async () => {
    const noop = await s.http
      .patch(`${API}/${meal}`)
      .set('Cookie', cookie)
      .send({ name_mm: MEAL, expected_updated_at: '2026-10-05T10:00:00.123+06:30' });
    expect(noop.status).toBe(200);
    const stale = await s.http
      .patch(`${API}/${meal}`)
      .set('Cookie', cookie)
      .send({ name_mm: 'X', expected_updated_at: '2026-10-05T09:00:00.000+06:30' });
    expect(stale.status).toBe(409);
    const taken = await s.http.post(API).set('Cookie', cookie).send({ name_mm: MEAL, kind: 1 });
    expect(taken.status).toBe(409);
    for (const action of ['create', 'update', 'archive', 'restore']) {
      expect(await audits(`payroll_category.${action}`)).toHaveLength(0);
    }
  });
});
