import { ScopeType, employeeSchema } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { revalidateJobs } from './helpers/branches.js';
import { assignRole } from './helpers/roles.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-employee-management tasks 4.1 / 4.2 — organization spec "An update changes only the members it
// sends and refuses a stale edit" and "A profile update needs the code of each field group it touches"
// (P1.EMP.04 · API-SHAPE-04 · API-IDEM-04 · API-AUD-01 · design D2 / D3 / D4). Monday 05/Oct/2026 from
// 9:30 AM MMT. The guard's own decisions are in employees-update-access.int.test.ts.
const B = FIXTURE_IDS.branches;
const E = FIXTURE_IDS.employees;
const ZAWGYI_NOTE = 'အမွတ္ ၃၊ စမ္းသပ္လမ္း';
type Caller = { readonly cookie: string };
let t: SeededApp;
let kyawZin: Caller;
let hnin: Caller;
let min: Caller;
let aung: Caller;

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T09:30:00+06:30') });
  // "Staff editor": employee.update for B3 only, given to Ma Hnin (also the seed Manager) and Ko Min.
  for (const employeeId of [E.E002, E.E005]) {
    await assignRole(t.prisma, {
      name: 'Staff editor',
      employeeId,
      codes: ['employee.update'],
      scope: ScopeType.BRANCHES,
      branchIds: [B.B3],
    });
  }
  [kyawZin, hnin, min, aung] = await Promise.all([
    t.signIn('E001'),
    t.signIn('E002'),
    t.signIn('E005'),
    t.signIn('E004'),
  ]);
});
afterAll(async () => {
  await t.close();
});

const patch = (id: string, body: object, caller: Caller = kyawZin) =>
  t.http.patch(`/api/v1/employees/${id}`).set('Cookie', caller.cookie).send(body);
const read = async (id: string) =>
  employeeSchema.parse(
    (await t.http.get(`/api/v1/employees/${id}`).set('Cookie', kyawZin.cookie)).body,
  );
const at = (instant: string) => t.clock?.set(new Date(instant));
const errorsOf = (res: { body: unknown }) => (res.body as { errors: unknown[] }).errors;
const rowsOf = (res: { headers: Record<string, unknown> }) =>
  t.prisma.audit_events.findMany({ where: { request_id: res.headers['x-request-id'] as string } });
const PHONE = '09 7800 0004';

describe('add-employee-management · organization · An update changes only the members it sends', () => {
  it('Scenario: One member', async () => {
    const before = await read(E.E004);
    at('2026-10-05T09:31:00+06:30');
    const res = await patch(E.E004, { internal_notes: 'Prefers early shifts' });
    expect(res.status).toBe(200);
    expect(employeeSchema.parse(res.body)).toStrictEqual({
      ...before,
      internal_notes: 'Prefers early shifts',
      updated_at: '2026-10-05T09:31:00.000+06:30',
    });
  });

  it('Scenario: The change leaves one audit row with the members that changed and the employee branch', async () => {
    at('2026-10-05T09:32:00+06:30');
    const res = await patch(E.E004, { name_en: 'Ko Aung', phone: PHONE });
    expect(res.status).toBe(200);
    const rows = await rowsOf(res);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      source: 1,
      action: 'employee.update',
      entity_type: 'employees',
      entity_id: E.E004,
      branch_id: B.B3,
      actor_user_id: FIXTURE_IDS.users.E001,
      before_data: { phone: null },
      after_data: { phone: PHONE },
    });
  });

  it('Scenario: Clearing and the members that cannot be cleared', async () => {
    at('2026-10-05T09:33:00+06:30');
    const cleared = await patch(E.E004, { phone: null });
    expect(cleared.status).toBe(200);
    expect(cleared.body).toMatchObject({ phone: null });
    for (const member of ['name_mm', 'employee_code', 'public_profile']) {
      const res = await patch(E.E004, { [member]: null });
      expect(res.status).toBe(400);
      expect(errorsOf(res)[0]).toMatchObject({ field: member, code: 'invalid_type' });
    }
    expect((await read(E.E004)).name_mm).toBe('ကိုအောင်');
    // a blank optional text is NULL
    at('2026-10-05T09:34:00+06:30');
    expect((await patch(E.E004, { phone: PHONE })).status).toBe(200);
    expect((await patch(E.E004, { name_en: '   ' })).body).toMatchObject({ name_en: null });
    expect((await patch(E.E004, { name_en: 'Ko Aung' })).status).toBe(200);
  });

  it('Scenario: A sent email, status and user_id are ignored', async () => {
    const before = await read(E.E004);
    at('2026-10-05T09:35:00+06:30');
    const res = await patch(E.E004, {
      email: 'other@point.test',
      status: 2,
      user_id: FIXTURE_IDS.users.E001,
      phone: PHONE,
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 1, user: { email: before.user.email } });
    expect(res.body).toHaveProperty('updated_at', before.updated_at);
  });

  it('Scenario: Nothing changed', async () => {
    const before = await read(E.E004);
    const queued = (await revalidateJobs(t.prisma)).length;
    at('2026-10-05T09:40:00+06:30');
    const res = await patch(E.E004, { phone: PHONE, name_en: 'Ko Aung' });
    expect(res.status).toBe(200);
    expect(employeeSchema.parse(res.body)).toStrictEqual(before);
    expect(await rowsOf(res)).toHaveLength(0);
    const empty = await patch(E.E004, {});
    expect(empty.status).toBe(200);
    expect(await rowsOf(empty)).toHaveLength(0);
    expect(await revalidateJobs(t.prisma)).toHaveLength(queued);
  });

  it('Scenario: A taken code', async () => {
    const before = await read(E.E004);
    const res = await patch(E.E004, { employee_code: 'E005' });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: 'already_exists', context: { field: 'employee_code' } });
    expect((await read(E.E004)).employee_code).toBe(before.employee_code);
    at('2026-10-05T09:41:00+06:30');
    expect((await patch(E.E004, { employee_code: 'E040' })).body).toMatchObject({
      employee_code: 'E040',
    });
    expect((await patch(E.E004, { employee_code: 'E004' })).status).toBe(200);
  });

  it('Scenario: Specialty at the edge', async () => {
    at('2026-10-05T09:42:00+06:30');
    expect((await patch(E.E004, { public_specialty_en: 'x'.repeat(200) })).status).toBe(200);
    const res = await patch(E.E004, { public_specialty_en: 'x'.repeat(201) });
    expect(res.status).toBe(400);
    expect(errorsOf(res)[0]).toMatchObject({ field: 'public_specialty_en', code: 'too_big' });
  });

  it('Scenario: Zawgyi text is refused and nothing changes', async () => {
    const before = await read(E.E004);
    const res = await patch(E.E004, { internal_notes: ZAWGYI_NOTE, phone: '09 1' });
    expect(res.status).toBe(400);
    expect(errorsOf(res)[0]).toMatchObject({ field: 'internal_notes', code: 'zawgyi_text' });
    expect(await read(E.E004)).toStrictEqual(before);
  });
});

describe('add-employee-management · organization · An update refuses a stale edit', () => {
  it('Scenario: A stale save', async () => {
    const t1 = (await read(E.E005)).updated_at;
    at('2026-10-05T10:00:00+06:30');
    const laptop = await patch(E.E005, { phone: PHONE, expected_updated_at: t1 });
    expect(laptop.status).toBe(200);
    expect((laptop.body as { updated_at: string }).updated_at).toBe(
      '2026-10-05T10:00:00.000+06:30',
    );
    const phone = await patch(E.E005, { name_en: 'Ko Min A.', expected_updated_at: t1 });
    expect(phone.status).toBe(409);
    expect(phone.body).toMatchObject({ code: 'conflict' });
    expect((await read(E.E005)).name_en).toBe('Ko Min');
  });

  it('Scenario: Millisecond comparison', async () => {
    const setStored = () =>
      t.prisma
        .$executeRaw`UPDATE employees SET updated_at = '2026-10-05T09:30:00.123456+06:30'::timestamptz WHERE id = ${E.E005}::uuid`;
    await setStored();
    at('2026-10-05T10:05:00+06:30');
    const first = await patch(E.E005, {
      name_en: 'Ko Min A.',
      expected_updated_at: '2026-10-05T09:30:00.123+06:30',
    });
    expect(first.status).toBe(200);
    await setStored();
    const second = await patch(E.E005, {
      name_en: 'Ko Min',
      expected_updated_at: '2026-10-05T09:30:00.124+06:30',
    });
    expect(second.status).toBe(409);
    expect(second.body).toMatchObject({ code: 'conflict' });
  });

  it('Scenario: Without expected_updated_at the update applies', async () => {
    at('2026-10-05T10:10:00+06:30');
    expect((await patch(E.E005, { name_en: 'Ko Min' })).status).toBe(200);
  });
});

describe('add-employee-management · organization · A profile update needs the code of each field group it touches', () => {
  it('Scenario: The admin changes the phone', async () => {
    at('2026-10-05T10:15:00+06:30');
    const res = await patch(E.E004, { phone: '09 7800 0044' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ phone: '09 7800 0044' });
  });

  it('Scenario: A manager with the profile code but not the earnings code', async () => {
    const before = await read(E.E004);
    const res = await patch(E.E004, { name_en: 'Ko Aung Aung', show_own_earnings: true }, hnin);
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({
      code: 'forbidden',
      errors: [
        {
          field: 'show_own_earnings',
          code: 'forbidden',
          params: { required: 'employee.earnings_update' },
        },
      ],
    });
    expect(await read(E.E004)).toStrictEqual(before);
  });

  it('Scenario: The profile code alone changes the profile', async () => {
    at('2026-10-05T10:16:00+06:30');
    const res = await patch(E.E004, { name_en: 'Ko Aung Aung' }, hnin);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ name_en: 'Ko Aung Aung' });
    expect((await rowsOf(res))[0]).toMatchObject({ actor_user_id: FIXTURE_IDS.users.E002 });
  });

  it('Scenario: Rating through PATCH needs its own code', async () => {
    const before = await read(E.E004);
    const res = await patch(E.E004, { public_rating: 4.5 }, min);
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({
      errors: [
        {
          field: 'public_rating',
          code: 'forbidden',
          params: { required: 'employee.rating_update' },
        },
      ],
    });
    expect(await read(E.E004)).toStrictEqual(before);
  });

  it('Scenario: Another branch', async () => {
    const before = await read(E.E006);
    const res = await patch(E.E006, { name_en: 'Ko Htet H.' }, hnin);
    expect(res.status).toBe(403);
    expect(await read(E.E006)).toStrictEqual(before);
  });

  it('Scenario: The own record gives a read, not a write', async () => {
    const before = await read(E.E004);
    const res = await patch(E.E004, { phone: '09 1' }, aung);
    expect(res.status).toBe(403);
    expect(await read(E.E004)).toStrictEqual(before);
  });
});
