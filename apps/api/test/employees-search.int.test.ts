import { randomUUID } from 'node:crypto';

import { EmployeeStatus, UserStatus } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-employee-management task 2.6 — `q`, the filters, the sorts and the cursor of `GET /v1/employees`
// (P1.EMP.01 · API-DATA-06 / 08 · design D8): organization spec "The list searches name, phone and code
// and filters by branch, role and status". Monday 05/Oct/2026 from 9:30 AM MMT. Ko Lin (E010, the one
// created in the last block) joins the company only there, so the earlier counts are the nine of the seed.
const B = FIXTURE_IDS.branches;
const E = FIXTURE_IDS.employees;
let t: SeededApp;
let kyawZin: { cookie: string };
let hnin: { cookie: string };

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T09:30:00+06:30') });
  [kyawZin, hnin] = await Promise.all([t.signIn('E001'), t.signIn('E002')]);
});
afterAll(async () => {
  await t.close();
});

const list = (query: string, caller = kyawZin) =>
  t.http.get(`/api/v1/employees${query}`).set('Cookie', caller.cookie);
type Page = {
  items: { id: string; employee_code: string }[];
  next_cursor: string | null;
  total: number;
};
const page = (res: { body: unknown }) => res.body as Page;
const codes = (res: { body: unknown }) => page(res).items.map((item) => item.employee_code);

describe('add-employee-management · organization · The list filters by branch, role and status', () => {
  it('Scenario: Filters', async () => {
    const byBranch = await list(`?branch_id=${B.B3}`);
    expect(page(byBranch).total).toBe(5);
    expect(codes(byBranch).sort()).toEqual(['E001', 'E002', 'E004', 'E005', 'E008']);
    const byStatus = await list('?status=0&status=2');
    expect(codes(byStatus)).toEqual(['E009']);
    // Repeated, and one value: both forms are read.
    expect(page(await list('?status=0&status=1')).total).toBe(9);
    expect(codes(await list('?status=0'))).toEqual(['E009']);
    expect(codes(await list('?login_status=2'))).toEqual(['E008']);
    expect(codes(await list('?login_status=0'))).toEqual(['E009']);
  });

  it('Scenario: A filter with a value that is no code is refused', async () => {
    for (const query of ['?status=4', '?login_status=3', '?status=x']) {
      const res = await list(query);
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ code: 'validation' });
    }
  });

  it('Scenario: The role filter keeps the unrevoked assignments of the role', async () => {
    const barber = await t.prisma.roles.findFirstOrThrow({
      where: { name_en: 'Barber', archived_at: null },
      select: { id: true },
    });
    const expected = await t.prisma.employee_roles.findMany({
      where: { role_id: barber.id, revoked_at: null },
      select: { employee_id: true },
    });
    expect(expected.length).toBeGreaterThan(0);
    const res = await list(`?role_id=${barber.id}`);
    expect(
      page(res)
        .items.map((item) => item.id)
        .sort(),
    ).toEqual(expected.map((row) => row.employee_id).sort());
    expect(page(res).total).toBe(expected.length);
  });

  it("Scenario: Outside the caller's scope", async () => {
    const outside = await list(`?branch_id=${B.B1}`, hnin);
    expect(outside.status).toBe(200);
    expect(outside.body).toMatchObject({ items: [], next_cursor: null, total: 0 });
    // Inside her scope the filter works, and a company-scope caller may ask for a branch of nobody.
    expect(page(await list(`?branch_id=${B.B3}`, hnin)).total).toBe(5);
    expect(page(await list(`?branch_id=${randomUUID()}`)).total).toBe(0);
  });

  it('Scenario: Filters never widen the scope', async () => {
    // Ma Hnin sees five; U Kyaw Zin (B1, B2, B3) is one of them, Ko Htet (B1 only) is not.
    expect(codes(await list('?status=1', hnin)).sort()).toEqual([
      'E001',
      'E002',
      'E004',
      'E005',
      'E008',
    ]);
  });

  it('Scenario: Sorting and paging', async () => {
    const first = await list('?sort=-employee_code&limit=4');
    expect(codes(first)).toEqual(['E009', 'E008', 'E007', 'E006']);
    const cursor = page(first).next_cursor;
    expect(cursor).not.toBeNull();
    expect(page(first).total).toBe(9);
    const second = await list(`?sort=-employee_code&limit=4&cursor=${cursor}`);
    expect(codes(second)[0]).toBe('E005');
    expect(codes(second)).toEqual(['E005', 'E004', 'E003', 'E002']);
  });

  it('Scenario: The cursor is checked and the filters apply on every page', async () => {
    const bad = await list('?cursor=not-a-cursor');
    expect(bad.status).toBe(400);
    expect(bad.body).toMatchObject({ errors: [{ field: 'cursor' }] });
    const first = await list(`?branch_id=${B.B3}&limit=2`);
    const second = await list(`?branch_id=${B.B3}&limit=2&cursor=${page(first).next_cursor}`);
    const third = await list(`?branch_id=${B.B3}&limit=2&cursor=${page(second).next_cursor}`);
    expect(page(third).next_cursor).toBeNull();
    expect([...codes(first), ...codes(second), ...codes(third)].sort()).toEqual([
      'E001',
      'E002',
      'E004',
      'E005',
      'E008',
    ]);
  });

  it('Scenario: Limit at the edge', async () => {
    expect((await list('?limit=100')).status).toBe(200);
    const over = await list('?limit=101');
    expect(over.status).toBe(400);
    expect(over.body).toMatchObject({
      code: 'validation',
      errors: [{ field: 'limit', code: 'too_big', params: { maximum: 100 } }],
    });
    const zero = await list('?limit=0');
    expect(zero.status).toBe(400);
    expect(zero.body).toMatchObject({
      code: 'validation',
      errors: [{ field: 'limit', code: 'too_small', params: { minimum: 1 } }],
    });
  });
});

describe('add-employee-management · organization · The list searches name, phone and code', () => {
  let linId: string;
  beforeAll(async () => {
    // Ko Lin as the create makes him: an INVITED login, ACTIVE employee, no branch, no join date.
    linId = randomUUID();
    const userId = randomUUID();
    await t.prisma.users.create({
      data: { id: userId, email: 'lin@point.test', status: UserStatus.INVITED },
    });
    const { company_id } = await t.prisma.employees.findUniqueOrThrow({
      where: { id: E.E001 },
      select: { company_id: true },
    });
    await t.prisma.employees.create({
      data: {
        id: linId,
        company_id,
        user_id: userId,
        employee_code: 'E010',
        name_mm: 'ကိုလင်း',
        name_en: 'Ko Lin',
        phone: '09 7800 0010',
        status: EmployeeStatus.ACTIVE,
      },
    });
  });

  it('Scenario: Search by name, code and phone', async () => {
    expect(codes(await list('?q=ko&limit=100')).sort()).toEqual([
      'E003',
      'E004',
      'E005',
      'E006',
      'E007',
      'E009',
      'E010',
    ]);
    expect(codes(await list('?q=e00&limit=100')).sort()).toEqual(Object.keys(E).sort());
    expect(codes(await list('?q=09%207800%200010'))).toEqual(['E010']);
  });

  it('Scenario: A phone written another way', async () => {
    expect(codes(await list(`?q=${encodeURIComponent('+95 9 7800 0010')}`))).toEqual(['E010']);
    expect(codes(await list('?q=978000010'))).toEqual(['E010']);
    expect(codes(await list(`?q=${encodeURIComponent('၀၉ ၇၈၀၀ ၀၀၁၀')}`))).toEqual(['E010']);
  });

  it('Scenario: Less than three digits is no phone search', async () => {
    // `97` is in no name and no code; Ko Lin's phone holds it, but two digits do not start the phone branch.
    expect(page(await list('?q=97')).total).toBe(0);
    expect(page(await list('?q=978')).total).toBe(1);
  });

  it('Scenario: Case and the Myanmar name are matched, and a wildcard is only text', async () => {
    expect(codes(await list('?q=KO%20LIN'))).toEqual(['E010']);
    expect(codes(await list(`?q=${encodeURIComponent('ကိုလင်း')}`))).toEqual(['E010']);
    expect(page(await list('?q=%25')).total).toBe(0);
    expect(page(await list('?q=_')).total).toBe(0);
    // Blank after trimming: no search.
    expect(page(await list('?q=%20%20')).total).toBe(10);
  });

  it('Scenario: The search keeps the scope and the other filters', async () => {
    expect(page(await list('?q=ko', hnin)).total).toBe(2);
    expect(codes(await list(`?q=ko&branch_id=${B.B3}`)).sort()).toEqual(['E004', 'E005']);
    expect(codes(await list('?q=ko&login_status=2'))).toEqual(['E010']);
  });

  // Every sort walked page by page: the pages together are the rows in the order the database gives, the
  // missing join date of Ko Lin last ascending and first descending, ties by id.
  it.each([
    ['name_mm', 'e.name_mm ASC'],
    ['-name_mm', 'e.name_mm DESC'],
    ['employee_code', 'e.employee_code ASC'],
    ['-employee_code', 'e.employee_code DESC'],
    ['join_date', "coalesce(e.join_date, 'infinity'::date) ASC"],
    ['-join_date', "coalesce(e.join_date, 'infinity'::date) DESC"],
    ['created_at', 'e.created_at ASC'],
    ['-created_at', 'e.created_at DESC'],
  ])('Scenario: sort = %s walks every row once', async (sort, order) => {
    const walked: string[] = [];
    let cursor: string | null = null;
    do {
      const res = await list(`?sort=${sort}&limit=3${cursor === null ? '' : `&cursor=${cursor}`}`);
      expect(res.status).toBe(200);
      walked.push(...page(res).items.map((item) => item.id));
      cursor = page(res).next_cursor;
    } while (cursor !== null);
    const ordered = await t.prisma.$queryRawUnsafe<{ id: string }[]>(
      `SELECT e.id FROM employees e ORDER BY ${order}, e.id ASC`,
    );
    expect(walked).toEqual(ordered.map((row) => row.id));
    expect(new Set(walked).size).toBe(10);
  });
});
