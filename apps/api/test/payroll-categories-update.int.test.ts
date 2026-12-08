import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { resetCategories } from './builders/payroll-categories.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';
import { FixedClock } from './helpers/test-app.js';

// add-salaries-pay-tab tasks 4.5 / 4.6 — P5.CAT.03 (spec "A category is edited with a stale check; system
// rows change name and order only"; API-IDEM-04 · SA6): the stale check to the millisecond, the system-row
// rule, the strip policy, the name rule and the no-op. A category written at 10:00:00.123 on 05/Oct/2026
// and patched at 10:05:00.456 AM MMT. Ma Hnin (Manager) holds no payroll_category code.
const API = '/api/v1/payroll-categories';
const WROTE = new Date('2026-10-05T10:00:00.123+06:30');
const PATCHED = new Date('2026-10-05T10:05:00.456+06:30');
const WROTE_WIRE = '2026-10-05T10:00:00.123+06:30';
const MEAL = 'ထမင်းစရိတ်';

let s: SeededApp;
let clock: FixedClock;
let cookie: string;
let system: Map<number, string>;
let meal: string;

beforeAll(async () => {
  clock = new FixedClock(WROTE);
  s = await startSeededApp({ clock });
  cookie = (await s.signIn('E001')).cookie;
});
afterAll(() => s.close());
beforeEach(async () => {
  clock.set(WROTE);
  system = await resetCategories(s.prisma, WROTE);
  meal = randomUUID();
  const company = await s.prisma.companies.findFirstOrThrow({ select: { id: true } });
  await s.prisma.payroll_line_categories.create({
    data: {
      id: meal,
      company_id: company.id,
      name_mm: MEAL,
      kind: 1,
      sort_order: 9,
      created_at: WROTE,
      updated_at: WROTE,
    },
  });
});

const patch = (id: string, body: Record<string, unknown>, who = cookie) =>
  s.http.patch(`${API}/${id}`).set('Cookie', who).send(body);
const stored = (id: string) =>
  s.prisma.payroll_line_categories.findUniqueOrThrow({ where: { id } });

describe('update (P5.CAT.03)', () => {
  it('Scenario: Rename the meal allowance — 200, the new name and a new updated_at', async () => {
    clock.set(PATCHED);
    const res = await patch(meal, { name_mm: 'Meal allowance', expected_updated_at: WROTE_WIRE });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      name_mm: 'Meal allowance',
      kind: 1,
      updated_at: '2026-10-05T10:05:00.456+06:30',
    });
  });

  it('Scenario: A stale tab — 409 conflict; a token one millisecond off is stale too', async () => {
    clock.set(PATCHED);
    expect((await patch(meal, { name_mm: 'First', expected_updated_at: WROTE_WIRE })).status).toBe(
      200,
    );
    const stale = await patch(meal, { name_mm: 'Second', expected_updated_at: WROTE_WIRE });
    expect([stale.status, stale.body.code]).toStrictEqual([409, 'conflict']);
    const off = await patch(meal, {
      name_mm: 'Third',
      expected_updated_at: '2026-10-05T10:05:00.455+06:30',
    });
    expect([off.status, off.body.code]).toStrictEqual([409, 'conflict']);
    expect((await stored(meal)).name_mm).toBe('First');
  });

  it('a missing expected_updated_at is 400 validation', async () => {
    const res = await patch(meal, { name_mm: 'No token' });
    expect([res.status, res.body.code]).toStrictEqual([400, 'validation']);
  });

  it('Scenario: A system row — renamed and moved (200), but status 0 is 409 system_row', async () => {
    const late = system.get(4) as string;
    clock.set(PATCHED);
    const moved = await patch(late, {
      name_mm: 'Late (renamed)',
      sort_order: 10,
      expected_updated_at: WROTE_WIRE,
    });
    expect([moved.status, moved.body.sort_order, moved.body.system_code]).toStrictEqual([
      200, 10, 4,
    ]);
    const off = await patch(late, { status: 0, expected_updated_at: moved.body.updated_at });
    expect([off.status, off.body.code]).toStrictEqual([409, 'system_row']);
    expect((await stored(late)).status).toBe(1);
  });

  it('a custom row may be set INACTIVE', async () => {
    const res = await patch(meal, { status: 0, expected_updated_at: WROTE_WIRE });
    expect([res.status, res.body.status]).toStrictEqual([200, 0]);
  });

  it('Scenario: Kind is not editable — kind and system_code are ignored, name_en is set', async () => {
    clock.set(PATCHED);
    const res = await patch(meal, {
      kind: 2,
      system_code: 3,
      name_en: 'Meal',
      expected_updated_at: WROTE_WIRE,
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ kind: 1, system_code: null, name_en: 'Meal' });
    expect((await stored(meal)).kind).toBe(1);
  });

  it('a name held by another non-archived category is 409 already_exists; an archived holder does not count', async () => {
    const taken = await patch(meal, { name_mm: 'BASIC', expected_updated_at: WROTE_WIRE });
    expect([taken.status, taken.body.code]).toStrictEqual([409, 'already_exists']);
    await s.prisma.payroll_line_categories.update({
      where: { id: system.get(1) as string },
      data: { name_mm: 'Basic pay' },
    });
    const company = await s.prisma.companies.findFirstOrThrow({ select: { id: true } });
    await s.prisma.payroll_line_categories.create({
      data: {
        id: randomUUID(),
        company_id: company.id,
        name_mm: 'Old',
        kind: 1,
        archived_at: WROTE,
      },
    });
    const free = await patch(meal, { name_mm: 'Old', expected_updated_at: WROTE_WIRE });
    expect(free.status).toBe(200);
  });

  it('Scenario: A no-op — 200, the row and updated_at unchanged (also when the name is sent as it is)', async () => {
    clock.set(PATCHED);
    const res = await patch(meal, {
      name_mm: MEAL,
      sort_order: 9,
      expected_updated_at: WROTE_WIRE,
    });
    expect([res.status, res.body.updated_at]).toStrictEqual([200, WROTE_WIRE]);
    expect((await stored(meal)).updated_at).toStrictEqual(WROTE);
  });

  it('an archived row is 404 not_found, an unknown or malformed id too', async () => {
    await s.prisma.payroll_line_categories.update({
      where: { id: meal },
      data: { archived_at: WROTE },
    });
    for (const id of [meal, randomUUID(), 'not-a-uuid']) {
      const res = await patch(id, { name_mm: 'X', expected_updated_at: WROTE_WIRE });
      expect([res.status, res.body.code]).toStrictEqual([404, 'not_found']);
    }
  });

  it('a Zawgyi name is 400 zawgyi_text; Ma Hnin is 403 forbidden (payroll_category.update)', async () => {
    const zawgyi = await patch(meal, {
      name_mm: 'အမွတ္ ၃၊ စမ္းသပ္လမ္း',
      expected_updated_at: WROTE_WIRE,
    });
    expect([zawgyi.status, zawgyi.body.code]).toStrictEqual([400, 'zawgyi_text']);
    const hnin = await patch(
      meal,
      { name_mm: 'X', expected_updated_at: WROTE_WIRE },
      (await s.signIn('E002')).cookie,
    );
    expect([hnin.status, hnin.body.code, hnin.body.context]).toStrictEqual([
      403,
      'forbidden',
      { required: 'payroll_category.update' },
    ]);
    expect((await s.http.patch(`${API}/${meal}`).send({})).status).toBe(401);
  });
});
