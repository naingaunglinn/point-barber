import { randomUUID } from 'node:crypto';

import { rosterSchema } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { generateUnit } from './helpers/schedule-shifts.js';
import { type FixturePerson, type SeededApp, seededApp } from './helpers/seeded.js';

// add-schedule-patterns tasks 5.6 – 5.8 (tests first) — "Reading the roster of a period" (P2.SHF.01 ·
// P2-RULE-11 · API-PERM-03 · AD-CAL-03 · D-WEB-04), "Reading one's own shifts" (P2.SHF.02 · API-PERM-04) and
// the closure read (`BranchClosures.onDates`: one entry per closed date, an archived row gives none), on the
// fixture database (spec-fixtures §10.1), clock 05/Oct/2026 11:00 AM MMT. Fixture 300 seeds no shift, so the
// suite starts with the nightly run of 05/Oct for the four employees whose weeks it counts.
const { B1, B3 } = FIXTURE_IDS.branches;
const E = FIXTURE_IDS.employees;
const mmt = (local: string) => new Date(`${local}+06:30`);

let s: SeededApp;
const cookies = new Map<FixturePerson, string>();

beforeAll(async () => {
  s = await seededApp(mmt('2026-10-05T11:00:00'));
  for (const employee of [E.E001, E.E002, E.E004, E.E005]) await generateUnit(s, employee);
});
afterAll(() => s.close());

const cookieOf = async (who: FixturePerson) => {
  const cookie = cookies.get(who) ?? (await s.signIn(who)).cookie;
  cookies.set(who, cookie);
  return cookie;
};
const roster = async (who: FixturePerson, query: string) =>
  s.http.get(`/api/v1/schedule/shifts?${query}`).set('Cookie', await cookieOf(who));
const mine = async (who: FixturePerson, query: string) =>
  s.http.get(`/api/v1/me/shifts?${query}`).set('Cookie', await cookieOf(who));

/** A closure written directly (the creating user is U Kyaw Zin). */
const closure = (branchId: string, start: string, end: string, archived = false) =>
  s.prisma.branch_closures.create({
    data: {
      id: randomUUID(),
      branch_id: branchId,
      start_date: new Date(`${start}T00:00:00Z`),
      end_date: new Date(`${end}T00:00:00Z`),
      notice_mm: 'ပိတ်ရက်',
      created_by_user_id: FIXTURE_IDS.users.E001,
      archived_at: archived ? new Date('2026-10-01T00:00:00Z') : null,
    },
  });

const WEEK = 'from=2026-10-05&to=2026-10-11';

describe('add-schedule-patterns · scheduling · Reading the roster of a period', () => {
  it('Scenario: The B3 week — 18 shifts: Ko Aung 6, Ko Min 6, Ma Hnin 5, U Kyaw Zin 1', async () => {
    const res = await roster('E005', `branch_id=${B3}&${WEEK}`);
    expect(res.status).toBe(200);
    const body = rosterSchema.parse(res.body);
    expect(body.items).toHaveLength(18);
    const perEmployee = (id: string) => body.items.filter((item) => item.employee_id === id).length;
    expect([E.E004, E.E005, E.E002, E.E001].map(perEmployee)).toStrictEqual([6, 6, 5, 1]);
    const zin = body.items.find((item) => item.employee_id === E.E001);
    expect([zin?.starts_at, zin?.ends_at]).toStrictEqual([
      '2026-10-05T14:00:00+06:30',
      '2026-10-05T18:00:00+06:30',
    ]);
    // In order: date, start, employee code; an in-scope row carries no `redacted` member at all.
    expect(body.items.map((item) => item.starts_at)).toStrictEqual(
      [...body.items.map((item) => item.starts_at)].sort(),
    );
    expect(body.items.every((item) => !('redacted' in item) && item.branch_id === B3)).toBe(true);
    expect(body.leaves).toStrictEqual([]);
  });

  it('Scenario: The barber view across branches — the B1 shift is redacted for Ma Hnin', async () => {
    const res = await roster('E002', `employee_id=${E.E001}&from=2026-10-05&to=2026-10-05`);
    expect(res.status).toBe(200);
    const [first, second, ...rest] = rosterSchema.parse(res.body).items;
    expect(rest).toStrictEqual([]);
    expect(first).toMatchObject({
      branch_id: B1,
      starts_at: '2026-10-05T09:00:00+06:30',
      ends_at: '2026-10-05T13:00:00+06:30',
      redacted: true,
      schedule_pattern_id: null,
    });
    expect(second).toMatchObject({ branch_id: B3, starts_at: '2026-10-05T14:00:00+06:30' });
    expect(second).not.toHaveProperty('redacted');
    expect(second?.schedule_pattern_id).toEqual(expect.any(String));
  });

  it('Scenario: A branch outside the read scope gives nothing — no shifts and no closures', async () => {
    await closure(B3, '2026-10-10', '2026-10-10');
    const res = await roster('E003', `branch_id=${B3}&${WEEK}`);
    expect([res.status, res.body]).toStrictEqual([200, { items: [], leaves: [], closures: [] }]);
  });

  it('Scenario: The 42-day limit — 42 dates answer 200, a 43rd date 400 validation on to', async () => {
    const ok = await roster('E002', `branch_id=${B3}&from=2026-10-05&to=2026-11-15`);
    expect(ok.status).toBe(200);
    const over = await roster('E002', `branch_id=${B3}&from=2026-10-05&to=2026-11-16`);
    expect([over.status, over.body.code, over.body.errors?.[0]?.field]).toStrictEqual([
      400,
      'validation',
      'to',
    ]);
  });

  it('Scenario: A closure — one entry per closed date, none from another branch, none from an archived row', async () => {
    await s.prisma.branch_closures.updateMany({ data: { archived_at: new Date() } });
    await closure(B3, '2026-10-10', '2026-10-11');
    await closure(B1, '2026-10-05', '2026-10-05');
    await closure(B3, '2026-10-06', '2026-10-07', true);
    const res = await roster('E005', `branch_id=${B3}&${WEEK}`);
    expect(res.status).toBe(200);
    expect(rosterSchema.parse(res.body).closures).toStrictEqual([
      { branch_id: B3, date: '2026-10-10', notice_mm: 'ပိတ်ရက်', notice_en: null },
      { branch_id: B3, date: '2026-10-11', notice_mm: 'ပိတ်ရက်', notice_en: null },
    ]);
    // The barber view lists the closures of the branches of the shifts: U Kyaw Zin works at B1 on Monday.
    const view = await roster('E002', `employee_id=${E.E001}&from=2026-10-05&to=2026-10-05`);
    expect(rosterSchema.parse(view.body).closures.map((c) => [c.branch_id, c.date])).toStrictEqual([
      [B1, '2026-10-05'],
    ]);
  });
});

describe('add-schedule-patterns · scheduling · Reading one’s own shifts', () => {
  it('Scenario: Ko Aung’s week — 6 shifts, 05 … 10 Oct, each 9:00 AM – 9:00 PM at B3, no code needed', async () => {
    const res = await mine('E004', WEEK);
    expect(res.status).toBe(200);
    const body = rosterSchema.parse(res.body);
    expect(body.items.map((item) => item.shift_date)).toStrictEqual([
      '2026-10-05',
      '2026-10-06',
      '2026-10-07',
      '2026-10-08',
      '2026-10-09',
      '2026-10-10',
    ]);
    expect(
      body.items.every(
        (item) =>
          item.branch_id === B3 &&
          item.employee_id === E.E004 &&
          item.starts_at.slice(11) === '09:00:00+06:30' &&
          item.ends_at.slice(11) === '21:00:00+06:30',
      ),
    ).toBe(true);
    // Only his own, whatever filters are sent.
    const other = await mine('E004', `employee_id=${E.E005}&branch_id=${B1}&${WEEK}`);
    expect(rosterSchema.parse(other.body).items).toHaveLength(6);
  });

  it('Scenario: A multi-branch week — U Kyaw Zin’s day holds B1 and B3, neither redacted', async () => {
    const res = await mine('E001', 'from=2026-10-05&to=2026-10-05');
    const items = rosterSchema.parse(res.body).items;
    expect(items.map((item) => [item.branch_id, item.starts_at.slice(11, 16)])).toStrictEqual([
      [B1, '09:00'],
      [B3, '14:00'],
    ]);
    expect(items.some((item) => 'redacted' in item)).toBe(false);
    expect(items.every((item) => item.schedule_pattern_id !== null)).toBe(true);
  });

  it('Scenario: The 42-date limit applies to the own read too', async () => {
    const res = await mine('E004', 'from=2026-10-05&to=2026-11-16');
    expect([res.status, res.body.code]).toStrictEqual([400, 'validation']);
  });
});
