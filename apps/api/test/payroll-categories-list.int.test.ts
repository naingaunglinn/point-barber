import { randomUUID } from 'node:crypto';

import { ScopeType } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { resetCategories } from './builders/payroll-categories.js';
import { assignRole } from './helpers/roles.js';
import { type FixturePerson, type SeededApp, startSeededApp } from './helpers/seeded.js';
import { FixedClock } from './helpers/test-app.js';

// add-salaries-pay-tab task 4.2 — P5.CAT.01 (spec "The eight system payroll categories are seeded and listed
// with the custom ones"; design D2): the list, its filters and who may read it. 05/Oct/2026 10:00 AM;
// U Kyaw Zin is the Admin, Ma Hnin the Manager of B3 (no payroll code), Ko Zaw a test role at B1, Ko Min a
// "Payroll viewer" at company scope. The system rows are test fixtures (the seed's names are a text decision).
const { B1 } = FIXTURE_IDS.branches;
const { E003, E004, E005 } = FIXTURE_IDS.employees;
const API = '/api/v1/payroll-categories';
const NOW = new Date('2026-10-05T10:00:00.123+06:30');

let s: SeededApp;
const cookies = new Map<FixturePerson, string>();

beforeAll(async () => {
  s = await startSeededApp({ clock: new FixedClock(NOW) });
  await assignRole(s.prisma, {
    name: 'Payroll viewer',
    employeeId: E005,
    codes: ['payroll.view'],
    scope: ScopeType.COMPANY,
  });
  await assignRole(s.prisma, {
    name: 'Category viewer at B1',
    employeeId: E003,
    codes: ['payroll_category.view'],
    scope: ScopeType.BRANCHES,
    branchIds: [B1],
  });
  await assignRole(s.prisma, {
    name: 'Payroll viewer at B1',
    employeeId: E004,
    codes: ['payroll.view'],
    scope: ScopeType.BRANCHES,
    branchIds: [B1],
  });
});
afterAll(() => s.close());
beforeEach(async () => {
  await resetCategories(s.prisma, NOW);
});

const get = async (who: FixturePerson, query = '') => {
  const cookie = cookies.get(who) ?? (await s.signIn(who)).cookie;
  cookies.set(who, cookie);
  return s.http.get(`${API}${query}`).set('Cookie', cookie);
};

describe('the list (P5.CAT.01)', () => {
  it('U Kyaw Zin gets the eight system rows in order, EARNING first, ACTIVE and not archived', async () => {
    const res = await get('E001');
    expect(res.status).toBe(200);
    expect(res.body.items.map((i: { system_code: number }) => i.system_code)).toStrictEqual([
      1, 2, 3, 4, 5, 6, 7, 8,
    ]);
    expect(res.body.items.map((i: { kind: number }) => i.kind)).toStrictEqual([
      1, 1, 2, 2, 2, 2, 2, 2,
    ]);
    expect(res.body.items.map((i: { sort_order: number }) => i.sort_order)).toStrictEqual([
      1, 2, 3, 4, 5, 6, 7, 8,
    ]);
    expect(res.body.items.every((i: { status: number }) => i.status === 1)).toBe(true);
    expect(res.body.items[0]).toStrictEqual({
      id: expect.any(String),
      name_mm: expect.any(String),
      name_en: null,
      kind: 1,
      system_code: 1,
      sort_order: 1,
      status: 1,
      archived_at: null,
      updated_at: '2026-10-05T10:00:00.123+06:30',
    });
  });

  it('orders by sort_order, then name_mm, then id; custom rows sit among the system ones', async () => {
    const company = await s.prisma.companies.findFirstOrThrow({ select: { id: true } });
    for (const [name, sort] of [
      ['B custom', 3],
      ['A custom', 3],
    ] as const) {
      await s.prisma.payroll_line_categories.create({
        data: {
          company_id: company.id,
          id: randomUUID(),
          name_mm: name,
          kind: 1,
          sort_order: sort,
        },
      });
    }
    const names = (await get('E001')).body.items.map((i: { name_mm: string }) => i.name_mm);
    expect(names.slice(2, 5)).toStrictEqual(['A custom', 'B custom', 'COMMISSION_REVERSAL']);
  });

  it('kind=1 lists the earnings only', async () => {
    const res = await get('E001', '?kind=1');
    expect(res.body.items.map((i: { system_code: number }) => i.system_code)).toStrictEqual([1, 2]);
  });

  it('status=0 lists the INACTIVE rows only; status=2 is 400 validation', async () => {
    const company = await s.prisma.companies.findFirstOrThrow({ select: { id: true } });
    await s.prisma.payroll_line_categories.create({
      data: { id: randomUUID(), company_id: company.id, name_mm: 'Paused', kind: 2, status: 0 },
    });
    const inactive = await get('E001', '?status=0');
    expect(inactive.body.items.map((i: { name_mm: string }) => i.name_mm)).toStrictEqual([
      'Paused',
    ]);
    const both = await get('E001', '?status=0&status=1');
    expect(both.body.items).toHaveLength(9);
    const bad = await get('E001', '?status=2');
    expect([bad.status, bad.body.code]).toStrictEqual([400, 'validation']);
  });

  it('include_archived adds the archived rows; the default hides them', async () => {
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
    expect((await get('E001')).body.items).toHaveLength(8);
    const all = await get('E001', '?include_archived=true');
    expect(all.body.items).toHaveLength(9);
    expect(
      all.body.items.find((i: { name_mm: string }) => i.name_mm === 'Old bonus'),
    ).toMatchObject({
      archived_at: '2026-10-05T10:00:00+06:30',
    });
  });
});

describe('who may read (spec "A payroll.view holder", API-PERM-02 · P5-RULE-01)', () => {
  it('a payroll.view-only caller at company scope gets 200', async () => {
    expect((await get('E005')).status).toBe(200);
  });

  it('Ma Hnin (no payroll code) is 403 forbidden with context.required payroll_category.view', async () => {
    const res = await get('E002');
    expect([res.status, res.body.code, res.body.context]).toStrictEqual([
      403,
      'forbidden',
      { required: 'payroll_category.view' },
    ]);
  });

  it('a branch-scope holder of either module is 403 company_scope_required', async () => {
    for (const who of ['E003', 'E004'] as const) {
      const res = await get(who);
      expect([res.status, res.body.code]).toStrictEqual([403, 'company_scope_required']);
    }
  });

  it('an anonymous caller is 401', async () => {
    expect((await s.http.get(API)).status).toBe(401);
  });
});
