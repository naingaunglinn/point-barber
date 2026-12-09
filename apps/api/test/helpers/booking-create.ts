import { FIXTURE_IDS } from '@point/shared/testing';

import type { PrismaService } from '../../src/common/database/prisma.service.js';
import { Changes } from '../builders/availability-changes.js';
import { B1, NOW, datesOf, shiftRow } from '../builders/availability.js';
import { type FixturePerson, type SeededApp, seededApp } from './seeded.js';

// add-staff-booking parts A3 / A4 — the world of the create scenarios (design D3 · spec-fixtures §10): the clock
// Monday 05/Oct/2026 10:00 AM MMT, the base shifts of the availability builders (Ko Aung and Ko Min at B3) plus
// Ko Htet at B1, all 9:00 AM – 9:00 PM on 05 – 20/Oct, the tokens T1 – T4 and the signed-in people by the name
// the spec gives them. `reset` puts the world back after a scenario (bookings, customers it made, Ma Su, shifts).
const { branches, employees, services, customers, hairColour } = FIXTURE_IDS;

export { NOW };
export const B3 = branches.B3;
export { B1 };
export const E = employees;
export const S = services;
export const BLACK_SHORT = hairColour.variants.BLACK_SHORT;

/** T1 – T4: 43 × `A`, `B`, `C`, `D` (design D3). */
export const T1 = 'A'.repeat(43);
export const T2 = 'B'.repeat(43);
export const T3 = 'C'.repeat(43);
export const T4 = 'D'.repeat(43);

let counter = 0;
/** A token no earlier scenario used: 43 characters of base64url. */
export function freshToken(): string {
  counter += 1;
  return `t${String(counter).padStart(42, '0')}`;
}

export const who = {
  kyawZin: 'E001',
  hnin: 'E002',
  zaw: 'E003',
  aung: 'E004',
  min: 'E005',
  htet: 'E006',
} as const satisfies Record<string, FixturePerson>;

export const MA_SU_PHONE = '09 7712 3456';
export const KO_PHYO_PHONE = '09 4500 1122';

/** The `POST /v1/bookings` body of BK-SU's family: Ko Aung, Haircut, B3, Ma Su; each member can be changed. */
export function bookingBody(change: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    manage_token: freshToken(),
    branch_id: B3,
    location_type: 1,
    booked_employee_id: employees.E004,
    starts_at: '2026-10-06T15:00:00+06:30',
    items: [{ service_id: services.HAIRCUT }],
    phone: MA_SU_PHONE,
    customer_name: 'Ma Su',
    ...change,
  };
}

async function htetShifts(prisma: PrismaService): Promise<void> {
  await prisma.schedule_shifts.updateMany({
    where: { employee_id: employees.E006, archived_at: null },
    data: { archived_at: NOW },
  });
  for (const date of datesOf('2026-10-05', '2026-10-20')) {
    await shiftRow(prisma, {
      employee: employees.E006,
      branch: B1,
      date,
      start: '09:00',
      end: '21:00',
    });
  }
}

export interface BookingWorld {
  readonly s: SeededApp;
  readonly prisma: PrismaService;
  readonly changes: Changes;
  /** POST /v1/bookings as the person. */
  book(person: FixturePerson, payload: object): ReturnType<SeededApp['http']['post']>;
  /** GET `/api/v1<path>` as the person (`null` = without a session). */
  get(person: FixturePerson | null, path: string): ReturnType<SeededApp['http']['get']>;
  /** PATCH `/api/v1<path>` as the person. */
  patch(
    person: FixturePerson,
    path: string,
    payload: object,
  ): ReturnType<SeededApp['http']['patch']>;
  /** Revokes every role of the employee (a person who "has lost" a code); `reset` gives them back. */
  revokeRoles(employeeId: string): Promise<void>;
  /** What a refusal must leave untouched: bookings, items, customers and audit rows. */
  written(): Promise<{ bookings: number; items: number; customers: number; audit: number }>;
  reset(): Promise<void>;
  close(): Promise<void>;
}

export async function bookingWorld(
  now: Date = NOW,
  options: Parameters<typeof seededApp>[1] = {},
): Promise<BookingWorld> {
  const s = await seededApp(now, options);
  const prisma = s.prisma;
  const changes = new Changes(s, prisma);
  const cookies = new Map<FixturePerson, string>();
  for (const person of Object.values(who)) cookies.set(person, (await s.signIn(person)).cookie);
  await changes.revert();
  await htetShifts(prisma);
  return {
    s,
    prisma,
    changes,
    book: (person, payload) =>
      s.http
        .post('/api/v1/bookings')
        .set('Cookie', cookies.get(person) ?? '')
        .send(payload),
    get: (person, path) => {
      const request = s.http.get(`/api/v1${path}`);
      return person === null ? request : request.set('Cookie', cookies.get(person) ?? '');
    },
    patch: (person, path, payload) =>
      s.http
        .patch(`/api/v1${path}`)
        .set('Cookie', cookies.get(person) ?? '')
        .send(payload),
    async revokeRoles(employeeId) {
      await prisma.employee_roles.updateMany({
        where: { employee_id: employeeId, revoked_at: null },
        data: { revoked_at: new Date('2026-10-01T00:00:00+06:30') },
      });
    },
    async written() {
      return {
        bookings: await prisma.bookings.count(),
        items: await prisma.booking_items.count(),
        customers: await prisma.customers.count(),
        audit: await prisma.audit_events.count(),
      };
    },
    async reset() {
      s.clock?.set(now);
      await prisma.employee_roles.updateMany({
        where: { revoked_at: new Date('2026-10-01T00:00:00+06:30') },
        data: { revoked_at: null },
      });
      await changes.revert();
      // hard-delete: CG-TEST-09 — remove the customers a scenario created (Ko Phyo, …); Ma Su is a fixture row
      await prisma.customers.deleteMany({ where: { id: { not: customers.MA_SU } } });
      await prisma.customers.update({
        where: { id: customers.MA_SU },
        data: { status: 1, archived_at: null },
      });
      await htetShifts(prisma);
    },
    close: () => s.close(),
  };
}
