import { type LeavePage, leavePageSchema, LeaveStatus } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { leaveRow } from './builders/leaves.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-leave-requests task 3.8 — leave "Staff see their own leaves under My leave", "Managers list the leaves of the
// employees in their scope" and "A leave carries the names it is shown with" (P2.LV.01 · P2.LV.02 · P2-RULE-11 ·
// API-PERM-03 · API-DATA-08 · LR6). The people of spec-fixtures §2: Ma Hnin (E002) manages B3, Ko Zaw (E003) B1,
// Ko Aung (E004) and Ko Min (E005) are B3 barbers; Monday 05/Oct/2026.
type Caller = { readonly cookie: string };
let t: SeededApp;
let kyawZin: Caller;
let hnin: Caller;
let zaw: Caller;
let aung: Caller;
let min: Caller;
const { B1 } = FIXTURE_IDS.branches;

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T09:30:00+06:30') });
  kyawZin = await t.signIn('E001');
  hnin = await t.signIn('E002');
  zaw = await t.signIn('E003');
  aung = await t.signIn('E004');
  min = await t.signIn('E005');
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  // hard-delete: CG-TEST-09 — every test builds the leaves it reads
  await t.prisma.leaves.deleteMany();
});

const get = async (path: string, caller: Caller) => {
  const res = await t.http.get(`/api/v1${path}`).set('Cookie', caller.cookie);
  return res;
};
const page = async (path: string, caller: Caller): Promise<LeavePage> => {
  const res = await get(path, caller);
  expect(res.status).toBe(200);
  return leavePageSchema.parse(res.body);
};
const starts = (leaves: LeavePage) => leaves.items.map((item) => item.start_date);

describe('add-leave-requests · leave · Staff see their own leaves under My leave', () => {
  it('Scenario: Ko Min’s list includes the leave his manager requested, and nothing of Ko Aung’s', async () => {
    const sick = await leaveRow(t.prisma, {
      employee: 'E005',
      requestedBy: 'E002',
      start: '2026-10-04',
      end: '2026-10-06',
    });
    await leaveRow(t.prisma, { employee: 'E004', start: '2026-10-08' });
    const leaves = await page('/me/leaves', min);
    expect(leaves.items.map((item) => item.id)).toStrictEqual([sick]);
    expect(leaves.items[0]).toMatchObject({
      employee_id: FIXTURE_IDS.employees.E005,
      requested_by_user_id: FIXTURE_IDS.users.E002,
      start_date: '2026-10-04',
      end_date: '2026-10-06',
    });
    expect(leaves.next_cursor).toBeNull();
    expect(leaves.total).toBeNull();
  });

  it('Scenario: Only pending — status is repeatable', async () => {
    await leaveRow(t.prisma, { employee: 'E004', start: '2026-10-08' });
    await leaveRow(t.prisma, {
      employee: 'E004',
      start: '2026-10-12',
      status: LeaveStatus.REJECTED,
    });
    await leaveRow(t.prisma, {
      employee: 'E004',
      start: '2026-10-14',
      status: LeaveStatus.CANCELLED,
    });
    expect(starts(await page('/me/leaves?status=1', aung))).toStrictEqual(['2026-10-08']);
    expect(starts(await page('/me/leaves?status=1&status=3', aung))).toStrictEqual([
      '2026-10-12',
      '2026-10-08',
    ]);
    expect(starts(await page('/me/leaves', aung))).toStrictEqual([
      '2026-10-14',
      '2026-10-12',
      '2026-10-08',
    ]);
  });

  it('orders by start date descending, then created_at descending, then id', async () => {
    // a REJECTED leave frees its date, so the two leaves of 08/Oct do not meet `leaves_no_overlap`
    const early = await leaveRow(t.prisma, {
      employee: 'E004',
      start: '2026-10-08',
      status: LeaveStatus.REJECTED,
      createdAt: new Date('2026-10-05T08:00:00+06:30'),
    });
    const late = await leaveRow(t.prisma, {
      employee: 'E004',
      start: '2026-10-08',
      portion: 2,
      createdAt: new Date('2026-10-05T09:00:00+06:30'),
    });
    const next = await leaveRow(t.prisma, { employee: 'E004', start: '2026-10-20' });
    expect((await page('/me/leaves', aung)).items.map((item) => item.id)).toStrictEqual([
      next,
      late,
      early,
    ]);
  });

  it('limit and next_cursor: 26 rows in two pages of 25 and 1, then a page of 10 and the rest', async () => {
    for (let day = 1; day <= 26; day += 1) {
      await leaveRow(t.prisma, {
        employee: 'E004',
        start: `2026-11-${String(day).padStart(2, '0')}`,
      });
    }
    const first = await page('/me/leaves', aung);
    expect(first.items).toHaveLength(25);
    expect(first.items[0]?.start_date).toBe('2026-11-26');
    expect(first.next_cursor).not.toBeNull();
    const second = await page(`/me/leaves?cursor=${first.next_cursor ?? ''}`, aung);
    expect(second.items.map((item) => item.start_date)).toStrictEqual(['2026-11-01']);
    expect(second.next_cursor).toBeNull();

    const ten = await page('/me/leaves?limit=10', aung);
    expect(ten.items).toHaveLength(10);
    const rest = await page(`/me/leaves?limit=100&cursor=${ten.next_cursor ?? ''}`, aung);
    expect(rest.items).toHaveLength(16);
    expect(new Set([...ten.items, ...rest.items].map((item) => item.id)).size).toBe(26);
  });

  it('a limit of 101 is a 400 and a cursor that is no id is a 400 on cursor', async () => {
    const tooMany = await get('/me/leaves?limit=101', aung);
    expect(tooMany.status).toBe(400);
    expect(tooMany.body).toMatchObject({ code: 'validation', errors: [{ field: 'limit' }] });
    const bad = await get('/me/leaves?cursor=abc', aung);
    expect(bad.status).toBe(400);
    expect(bad.body).toMatchObject({ errors: [{ field: 'cursor' }] });
  });
});

describe('add-leave-requests · leave · Managers list the leaves of the employees in their scope', () => {
  async function pendingOfThree() {
    const hninLeave = await leaveRow(t.prisma, { employee: 'E002', start: '2026-10-12' });
    const aungLeave = await leaveRow(t.prisma, { employee: 'E004', start: '2026-10-08' });
    const minLeave = await leaveRow(t.prisma, {
      employee: 'E005',
      requestedBy: 'E002',
      start: '2026-10-04',
      end: '2026-10-06',
    });
    return { hninLeave, aungLeave, minLeave };
  }

  it('Scenario: Ma Hnin’s approval list is in order 12/Oct, 08/Oct, 04/Oct', async () => {
    const { hninLeave, aungLeave, minLeave } = await pendingOfThree();
    await leaveRow(t.prisma, {
      employee: 'E004',
      start: '2026-10-09',
      status: LeaveStatus.APPROVED,
    });
    const leaves = await page('/leaves?status=1', hnin);
    expect(leaves.items.map((item) => item.id)).toStrictEqual([hninLeave, aungLeave, minLeave]);
  });

  it('Scenario: A date range keeps the leaves that overlap it, both ends inclusive', async () => {
    await pendingOfThree();
    expect(starts(await page('/leaves?from=2026-10-06&to=2026-10-08', hnin))).toStrictEqual([
      '2026-10-08',
      '2026-10-04',
    ]);
    expect(starts(await page('/leaves?from=2026-10-09&to=2026-10-11', hnin))).toStrictEqual([]);
    expect(starts(await page('/leaves?to=2026-10-04', hnin))).toStrictEqual(['2026-10-04']);
  });

  it('Scenario: Another branch’s manager gets an empty page, and so does a branch outside the scope', async () => {
    await pendingOfThree();
    expect((await page('/leaves?status=1', zaw)).items).toStrictEqual([]);
    expect((await page(`/leaves?branch_id=${B1}`, hnin)).items).toStrictEqual([]);
    expect((await page(`/leaves?branch_id=${FIXTURE_IDS.branches.B3}`, hnin)).items).toHaveLength(
      3,
    );
  });

  it('Scenario: A barber without a leave code is refused with leave.view', async () => {
    const res = await get('/leaves', aung);
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ code: 'forbidden', context: { required: 'leave.view' } });
  });

  it('employee_id narrows the set; the company admin sees every branch', async () => {
    const { aungLeave } = await pendingOfThree();
    const zawLeave = await leaveRow(t.prisma, { employee: 'E003', start: '2026-10-15' });
    const byEmployee = await page(`/leaves?employee_id=${FIXTURE_IDS.employees.E004}`, hnin);
    expect(byEmployee.items.map((item) => item.id)).toStrictEqual([aungLeave]);
    expect(
      (await page(`/leaves?employee_id=${FIXTURE_IDS.employees.E003}`, hnin)).items,
    ).toStrictEqual([]);
    expect((await page('/leaves', kyawZin)).items).toHaveLength(4);
    expect(
      (await page(`/leaves?branch_id=${B1}`, kyawZin)).items.map((item) => item.id),
    ).toStrictEqual([zawLeave]);
  });

  it('to before from is a 400 end_before_start on to', async () => {
    const res = await get('/leaves?from=2026-10-08&to=2026-10-06', hnin);
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ errors: [{ field: 'to', code: 'end_before_start' }] });
  });

  it('a leave of an employee whose assignment has ended is not listed to the old branch’s manager', async () => {
    // Ko Naing (E009) left B3 on 30/Sep/2026
    await leaveRow(t.prisma, { employee: 'E009', start: '2026-10-08' });
    expect((await page('/leaves', hnin)).items).toStrictEqual([]);
    expect((await page('/leaves', kyawZin)).items).toHaveLength(1);
  });
});

describe('add-leave-requests · leave · A leave carries the names it is shown with', () => {
  it('Scenario: A past leave of an archived type keeps its names, with the employee’s', async () => {
    const { id: company_id } = await t.prisma.companies.findFirstOrThrow();
    const training = await t.prisma.leave_types.create({
      data: {
        id: '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e90',
        company_id,
        name_mm: 'သင်တန်းခွင့်',
        name_en: 'Training',
        is_paid: true,
        sort_order: 9,
      },
    });
    await leaveRow(t.prisma, {
      employee: 'E004',
      start: '2026-10-01',
      status: LeaveStatus.APPROVED,
      typeId: training.id,
    });
    await t.prisma.leave_types.update({
      where: { id: training.id },
      data: { archived_at: new Date('2026-10-04T09:00:00+06:30') },
    });
    for (const [path, caller] of [
      ['/me/leaves', aung],
      ['/leaves', hnin],
    ] as const) {
      const [item] = (await page(path, caller)).items;
      expect(item?.leave_type).toStrictEqual({
        id: training.id,
        name_mm: 'သင်တန်းခွင့်',
        name_en: 'Training',
        is_paid: true,
      });
      expect(item?.employee).toMatchObject({ id: FIXTURE_IDS.employees.E004, name_en: 'Ko Aung' });
    }
    // hard-delete: CG-TEST-09 — the leave of this test, so its type can go
    await t.prisma.leaves.deleteMany();
    // hard-delete: CG-TEST-09 — a leave type made by this test only
    await t.prisma.leave_types.delete({ where: { id: training.id } });
  });
});
