import { BookingStatus, type Mmk, bookingListPageSchema } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { at } from './builders/booking-list.js';
import { bookingAt } from './builders/bookings.js';
import { addCustomer } from './builders/customers.js';
import { type FixturePerson, type SeededApp, seededApp } from './helpers/seeded.js';

// add-booking-list tasks 2.5 and 3.2 — Dev 2's call of owner EM8 = D (Ko Aung's upcoming BOOKED bookings of
// spec-fixtures §10.3 for the status dialog of add-employee-management) and a B3 list of 30 bookings read in pages
// of 25 + 5 (spec-fixtures §10.7). Monday 05/Oct/2026 11:05 AM MMT.
const { branches, customers, services, employees } = FIXTURE_IDS;
const NOW = new Date('2026-10-05T11:05:00+06:30');
const haircut = [{ service: services.HAIRCUT, price: 8_000n as Mmk, minutes: 30 }];
const shave = [
  { service: services.HAIRCUT, price: 8_000n as Mmk, minutes: 30 },
  { service: services.SHAVE, price: 3_000n as Mmk, minutes: 15 },
];

let s: SeededApp;
const cookies = new Map<FixturePerson, string>();
const dialog: string[] = [];

beforeAll(async () => {
  s = await seededApp(NOW);
  for (const person of ['E001', 'E002'] as const) {
    cookies.set(person, (await s.signIn(person)).cookie);
  }
  const phyo = { id: await addCustomer(s.prisma, 'KO_PHYO'), name: 'Ko Phyo' };
  const su = { id: customers.MA_SU, name: 'Ma Su' };
  const aung = (
    day: string,
    time: string,
    status: BookingStatus,
    customer: typeof su,
    items = haircut,
  ) =>
    bookingAt(s.prisma, {
      branch: branches.B3,
      status,
      startsAt: at(day, time),
      employee: 'E004',
      customer,
      items,
    });
  // Ko Aung's §10.3 bookings: four BOOKED, one CANCELLED at 08/Oct 11:00 AM.
  dialog.push(await aung('08', '10:00', BookingStatus.BOOKED, su));
  dialog.push(await aung('08', '14:00', BookingStatus.BOOKED, phyo, shave));
  await aung('08', '11:00', BookingStatus.CANCELLED, su);
  dialog.push(await aung('09', '12:30', BookingStatus.BOOKED, su));
  dialog.push(await aung('09', '13:00', BookingStatus.BOOKED, phyo));
  // 30 more B3 bookings, Ko Min, half an hour apart from 07/Oct 09:00.
  const first = at('07', '09:00').getTime();
  for (let n = 0; n < 30; n += 1) {
    await bookingAt(s.prisma, {
      branch: branches.B3,
      status: BookingStatus.BOOKED,
      startsAt: new Date(first + n * 30 * 60_000),
      employee: 'E005',
      customer: su,
      items: haircut,
    });
  }
}, 120_000);
afterAll(() => s.close());

const get = (person: FixturePerson, query: string) =>
  s.http.get(`/api/v1/bookings${query}`).set('Cookie', cookies.get(person) ?? '');

describe('add-booking-list · booking · Ko Aung’s upcoming bookings for the status dialog (owner EM8 = D)', () => {
  it('Scenario: employee_id, status=1 and from today — the 4 BOOKED bookings in order, total 4', async () => {
    const res = await get('E001', `?employee_id=${employees.E004}&status=1&from=2026-10-05`);
    expect(res.status).toBe(200);
    const page = bookingListPageSchema.parse(res.body);
    expect(page.items.map((item) => item.id)).toStrictEqual(dialog);
    expect(page.items.map((item) => item.customer_name)).toStrictEqual([
      'Ma Su',
      'Ko Phyo',
      'Ma Su',
      'Ko Phyo',
    ]);
    expect(page.total).toBe(4);
  });

  it('Scenario: the same call in pages of 2 — 2 + 2 with a cursor between and total 4 each time', async () => {
    const base = `?employee_id=${employees.E004}&status=1&from=2026-10-05&limit=2`;
    const first = bookingListPageSchema.parse((await get('E001', base)).body);
    expect([first.items.map((item) => item.id), first.total]).toStrictEqual([
      dialog.slice(0, 2),
      4,
    ]);
    const second = bookingListPageSchema.parse(
      (await get('E001', `${base}&cursor=${first.next_cursor}`)).body,
    );
    expect([second.items.map((item) => item.id), second.total, second.next_cursor]).toStrictEqual([
      dialog.slice(2),
      4,
      null,
    ]);
  });
});

describe('add-booking-list · booking · The bookings list is ordered by start time and paged with a cursor', () => {
  it('Scenario: 30 bookings in 25 + 5 — total 30 on both pages', async () => {
    const query = `?employee_id=${employees.E005}`;
    const first = bookingListPageSchema.parse((await get('E002', query)).body);
    expect([first.items.length, first.total]).toStrictEqual([25, 30]);
    const second = bookingListPageSchema.parse(
      (await get('E002', `${query}&cursor=${first.next_cursor}`)).body,
    );
    expect([second.items.length, second.total, second.next_cursor]).toStrictEqual([5, 30, null]);
    const all = [...first.items, ...second.items].map((item) => item.starts_at);
    expect(new Set(all).size).toBe(30);
    expect([...all].sort()).toStrictEqual(all);
  });
});
