import { ScopeType, bookingListPageSchema } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { calendarRows } from './builders/booking-list.js';
import { assignRole } from './helpers/roles.js';
import { type FixturePerson, type SeededApp, seededApp } from './helpers/seeded.js';

// add-booking-list task 2.1 — who may read the list (P3.BKG.01 · P3-RULE-11 · API-PERM-02 / 03 / 06 · owner #9 ·
// CG-TEST-05): the four booking codes, any one code, the Barber seed, a role without a code, signed out, and no
// audit row. Monday 05/Oct/2026 11:05 AM MMT. The scenarios that take codes away run last (they change roles).
const { branches, employees } = FIXTURE_IDS;
const NOW = new Date('2026-10-05T11:05:00+06:30');

let s: SeededApp;
const cookies = new Map<FixturePerson, string>();

beforeAll(async () => {
  s = await seededApp(NOW);
  await calendarRows(s.prisma);
  for (const person of ['E002', 'E003', 'E004'] as const) {
    cookies.set(person, (await s.signIn(person)).cookie);
  }
}, 60_000);
afterAll(() => s.close());

const get = (person: FixturePerson) =>
  s.http.get('/api/v1/bookings').set('Cookie', cookies.get(person) ?? '');

describe('add-booking-list · booking · The bookings list is a management read for any booking code', () => {
  it('Scenario: A manager reads the list — members items, next_cursor, total — and no audit row is written', async () => {
    const before = await s.prisma.audit_events.count();
    const res = await get('E002');
    expect(res.status).toBe(200);
    expect(Object.keys(res.body as object).sort()).toStrictEqual(['items', 'next_cursor', 'total']);
    expect(bookingListPageSchema.parse(res.body).total).toBe(5);
    expect(await s.prisma.audit_events.count()).toBe(before);
  });

  it('Scenario: The Barber seed holds booking.view, so Ko Aung reads the branch', async () => {
    const res = await get('E004');
    expect(res.status).toBe(200);
    expect(bookingListPageSchema.parse(res.body).total).toBe(5);
  });

  it('Scenario: Signed out is 401 unauthenticated', async () => {
    const res = await s.http.get('/api/v1/bookings');
    expect([res.status, res.body.code]).toStrictEqual([401, 'unauthenticated']);
  });

  it('Scenario: Any booking code is enough — a booking.create-only role is Ko Zaw’s only role', async () => {
    // Ko Zaw's Manager assignment ends (revoked), so the test role is his only role.
    await s.prisma.employee_roles.updateMany({
      where: { employee_id: employees.E003, revoked_at: null },
      data: { revoked_at: new Date('2026-10-05T11:00:00+06:30') },
    });
    await assignRole(s.prisma, {
      name: 'Booking creator',
      employeeId: employees.E003,
      codes: ['booking.create'],
      scope: ScopeType.BRANCHES,
      branchIds: [branches.B1],
    });
    const res = await get('E003');
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    // The one code reaches B1 only: rows (3) and (7).
    expect(bookingListPageSchema.parse(res.body).total).toBe(2);
  });

  it('Scenario: A role without a booking code is 403 forbidden naming booking.view', async () => {
    const codes = await s.prisma.permissions.findMany({
      where: { module: 'booking' },
      select: { id: true },
    });
    const barber = await s.prisma.roles.findFirstOrThrow({
      where: { name_en: 'Barber', archived_at: null },
      select: { id: true },
    });
    // hard-delete: CG-TEST-09 — takes the booking codes from the Barber role for this scenario
    await s.prisma.role_permissions.deleteMany({
      where: { role_id: barber.id, permission_id: { in: codes.map((code) => code.id) } },
    });
    const res = await get('E004');
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ code: 'forbidden', context: { required: 'booking.view' } });
  });
});
