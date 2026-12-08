import { randomUUID } from 'node:crypto';

import { ScopeType } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { resetCategories } from './builders/payroll-categories.js';
import { assignRole } from './helpers/roles.js';
import { type FixturePerson, type SeededApp, startSeededApp } from './helpers/seeded.js';
import { FixedClock } from './helpers/test-app.js';

// add-salaries-pay-tab tasks 4.3 / 4.4 — P5.CAT.02 (spec "A custom category is created with a bilingual
// name, a kind and a place at the end"; SA4 · SA5 · D-DAT-05): the answer, the name rule, the bounds and
// who may. 05/Oct/2026 10:00 AM; Ko Zaw holds `payroll_category.create` at B1 only.
const { B1 } = FIXTURE_IDS.branches;
const { E003 } = FIXTURE_IDS.employees;
const API = '/api/v1/payroll-categories';
const NOW = new Date('2026-10-05T10:00:00+06:30');
const MEAL = 'ထမင်းစရိတ်';
// Myanmar typed with a Zawgyi keyboard (detector probability ≥ 0.95), as in branches-create.
const ZAWGYI = 'အမွတ္ ၃၊ စမ္းသပ္လမ္း';

let s: SeededApp;
const cookies = new Map<FixturePerson, string>();

beforeAll(async () => {
  s = await startSeededApp({ clock: new FixedClock(NOW) });
  await assignRole(s.prisma, {
    name: 'Category creator at B1',
    employeeId: E003,
    codes: ['payroll_category.create'],
    scope: ScopeType.BRANCHES,
    branchIds: [B1],
  });
});
afterAll(() => s.close());
beforeEach(async () => {
  await resetCategories(s.prisma, NOW);
});

const post = async (who: FixturePerson, body: Record<string, unknown>) => {
  const cookie = cookies.get(who) ?? (await s.signIn(who)).cookie;
  cookies.set(who, cookie);
  return s.http.post(API).set('Cookie', cookie).send(body);
};
const issues = (res: { body: { errors?: { field: string; code: string }[] } }) =>
  (res.body.errors ?? []).map((e) => `${e.field}:${e.code}`);

describe('create (P5.CAT.02)', () => {
  it('Scenario: A meal allowance — 201, custom, ACTIVE, sort_order 9 (the highest, 8, plus 1)', async () => {
    const res = await post('E001', { name_mm: MEAL, kind: 1 });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      name_mm: MEAL,
      name_en: null,
      kind: 1,
      system_code: null,
      status: 1,
      sort_order: 9,
      archived_at: null,
      updated_at: '2026-10-05T10:00:00.000+06:30',
    });
    const row = await s.prisma.payroll_line_categories.findUniqueOrThrow({
      where: { id: res.body.id },
    });
    expect([row.system_code, row.status]).toStrictEqual([null, 1]);
  });

  it('keeps a trimmed name, a given sort_order and the English name; a blank English name is null', async () => {
    const res = await post('E001', {
      name_mm: `  ${MEAL}  `,
      name_en: ' Meal ',
      kind: 2,
      sort_order: 20,
    });
    expect(res.body).toMatchObject({ name_mm: MEAL, name_en: 'Meal', kind: 2, sort_order: 20 });
    const blank = await post('E001', { name_mm: 'Bonus', name_en: '  ', kind: 1 });
    expect(blank.body.name_en).toBeNull();
    expect(blank.body.sort_order).toBe(21);
  });

  it('Scenario: The name is taken — 409 already_exists; an archived name is free', async () => {
    expect((await post('E001', { name_mm: MEAL, kind: 1 })).status).toBe(201);
    const again = await post('E001', { name_mm: MEAL, kind: 2 });
    expect([again.status, again.body.code]).toStrictEqual([409, 'already_exists']);
    const company = await s.prisma.companies.findFirstOrThrow({ select: { id: true } });
    await s.prisma.payroll_line_categories.create({
      data: {
        id: randomUUID(),
        company_id: company.id,
        name_mm: 'Old bonus',
        kind: 1,
        archived_at: NOW,
      },
    });
    expect((await post('E001', { name_mm: 'Old bonus', kind: 1 })).status).toBe(201);
  });

  it('maps the unique index to the same answer when the name appears after the pre-check', async () => {
    // Two creates of one name race: whichever loses is 409 already_exists, never a 500 (SA5).
    const results = await Promise.all([
      post('E001', { name_mm: 'Race', kind: 1 }),
      post('E001', { name_mm: 'Race', kind: 1 }),
    ]);
    expect(results.map((r) => r.status).sort()).toStrictEqual([201, 409]);
    expect(results.find((r) => r.status === 409)?.body.code).toBe('already_exists');
  });

  it('Scenario: The limits — 150 characters and the maximum sort_order pass; the others are 400', async () => {
    const ok = await post('E001', { name_mm: 'a'.repeat(150), kind: 1, sort_order: 2_147_483_647 });
    expect(ok.status).toBe(201);
    const long = await post('E001', { name_mm: 'a'.repeat(151), kind: 1 });
    expect([long.status, long.body.code, issues(long)]).toStrictEqual([
      400,
      'validation',
      ['name_mm:too_big'],
    ]);
    expect(issues(await post('E001', { name_mm: '   ', kind: 1 }))).toStrictEqual([
      'name_mm:too_small',
    ]);
    expect(issues(await post('E001', { name_mm: 'K', kind: 3 }))).toStrictEqual([
      'kind:invalid_value',
    ]);
    expect(
      issues(await post('E001', { name_mm: 'S', kind: 1, sort_order: 2_147_483_648 })),
    ).toStrictEqual(['sort_order:too_big']);
  });

  it('a Zawgyi name is 400 zawgyi_text and nothing is written', async () => {
    const res = await post('E001', { name_mm: ZAWGYI, kind: 1 });
    expect([res.status, res.body.code]).toStrictEqual([400, 'zawgyi_text']);
    expect(await s.prisma.payroll_line_categories.count()).toBe(8);
  });

  it('Scenario: Who may — Ma Hnin is 403 forbidden (payroll_category.create); Ko Zaw company_scope_required', async () => {
    const hnin = await post('E002', { name_mm: MEAL, kind: 1 });
    expect([hnin.status, hnin.body.code, hnin.body.context]).toStrictEqual([
      403,
      'forbidden',
      { required: 'payroll_category.create' },
    ]);
    const zaw = await post('E003', { name_mm: MEAL, kind: 1 });
    expect([zaw.status, zaw.body.code]).toStrictEqual([403, 'company_scope_required']);
    expect((await s.http.post(API).send({ name_mm: MEAL, kind: 1 })).status).toBe(401);
    expect(await s.prisma.payroll_line_categories.count()).toBe(8);
  });
});
