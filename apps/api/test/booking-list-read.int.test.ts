import { type BookingListPage, UiLanguage, bookingListPageSchema } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { BookingList } from '../src/modules/booking/bookings/booking-list.js';
import { type CalendarRows, calendarRows } from './builders/booking-list.js';
import { type FixturePerson, type SeededApp, seededApp } from './helpers/seeded.js';
import { statementsOf } from './helpers/statements.js';

// add-booking-list tasks 2.3, 2.5, 3.1 – 3.3 — the scope, the filters, the search, the order, the cursor and the
// item of P3.BKG.01 on the calendar rows of spec-fixtures §10.6 (Monday 05/Oct/2026 11:05 AM MMT · CG-TEST-03 ·
// CG-TEST-05). The rows are read only here; the dates, the access matrix and the long list have files of their own.
const { branches, users, customers } = FIXTURE_IDS;
const NOW = new Date('2026-10-05T11:05:00+06:30');
const UNKNOWN = '0199b2a4-6c00-7000-8000-0000000000aa';

let s: SeededApp;
let rows: CalendarRows;
const cookies = new Map<FixturePerson, string>();
const who = { kyawZin: 'E001', hnin: 'E002', zaw: 'E003', aung: 'E004' } as const;

beforeAll(async () => {
  s = await seededApp(NOW);
  rows = await calendarRows(s.prisma);
  for (const person of ['E001', 'E002', 'E003', 'E004'] as const) {
    cookies.set(person, (await s.signIn(person)).cookie);
  }
  // Ma Hnin reads in English, Ko Aung in Myanmar (spec "Ma Su's 10:00 AM booking" · "The names in Myanmar").
  await s.prisma.users.update({ where: { id: users.E002 }, data: { ui_language: UiLanguage.EN } });
  await s.prisma.users.update({ where: { id: users.E004 }, data: { ui_language: UiLanguage.MY } });
}, 60_000);
afterAll(() => s.close());

const get = (person: FixturePerson, query = '') =>
  s.http.get(`/api/v1/bookings${query}`).set('Cookie', cookies.get(person) ?? '');

async function list(person: FixturePerson, query = ''): Promise<BookingListPage> {
  const res = await get(person, query);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return bookingListPageSchema.parse(res.body);
}
const ids = (page: BookingListPage): string[] => page.items.map((item) => item.id);
const rowIds = (...numbers: (1 | 2 | 3 | 4 | 5 | 6 | 7)[]): string[] =>
  numbers.map((n) => rows.row[n]);

const field = z.array(z.object({ field: z.string(), code: z.string() }).loose());
async function refusal(query: string) {
  const res = await get(who.hnin, query);
  expect([res.status, res.body.code], JSON.stringify(res.body)).toStrictEqual([400, 'validation']);
  return field.parse(res.body.errors)[0];
}

describe('add-booking-list · booking · The bookings list holds only the bookings of branches the caller’s booking codes cover', () => {
  it('Scenario: One branch for a branch manager — the five B3 rows, earliest first', async () => {
    const page = await list(who.hnin);
    expect(ids(page)).toStrictEqual(rowIds(1, 4, 2, 5, 6));
    expect(page.total).toBe(5);
  });

  it('Scenario: Another branch’s manager — the two B1 rows', async () => {
    const page = await list(who.zaw);
    expect(ids(page)).toStrictEqual(rowIds(3, 7));
    expect(page.total).toBe(2);
  });

  it('Scenario: The company admin sees every branch — 7 rows', async () => {
    expect((await list(who.kyawZin)).total).toBe(7);
  });

  it('Scenario: A barber with the seed code sees the branch, not only his own bookings', async () => {
    expect(ids(await list(who.aung))).toStrictEqual(rowIds(1, 4, 2, 5, 6));
  });

  it('Scenario: A branch outside the scope — 200 with no rows and total 0', async () => {
    const page = await list(who.hnin, `?branch_id=${branches.B1}`);
    expect([page.items, page.total, page.next_cursor]).toStrictEqual([[], 0, null]);
  });

  it('Scenario: A barber at two branches, listed by a manager of one', async () => {
    const hnin = await list(who.hnin, `?employee_id=${FIXTURE_IDS.employees.E001}`);
    expect([ids(hnin), hnin.total]).toStrictEqual([rowIds(4), 1]);
    const own = await list(who.kyawZin, `?employee_id=${FIXTURE_IDS.employees.E001}`);
    expect([ids(own), own.total]).toStrictEqual([rowIds(3, 4), 2]);
  });

  it('Scenario: A customer filter never widens the reach', async () => {
    // Ko Phyo has (4), (2), (5) at B3 and (7) at B1: Ma Hnin sees the B3 three.
    const page = await list(who.hnin, `?customer_id=${rows.phyo.id}`);
    expect(ids(page)).toStrictEqual(rowIds(4, 2, 5));
    expect(page.total).toBe(3);
  });
});

describe('add-booking-list · booking · The bookings list keeps the bookings of the chosen barber, customer, status, channel and location', () => {
  it('Scenario: Every status without a status filter — the cancelled row (5) is in', async () => {
    const page = await list(who.hnin);
    expect(page.items.find((item) => item.id === rows.row[5])?.status).toBe(0);
  });

  it('Scenario: Status filters', async () => {
    expect(ids(await list(who.hnin, '?status=0'))).toStrictEqual(rowIds(5));
    expect(ids(await list(who.hnin, '?status=1'))).toStrictEqual(rowIds(1, 4, 2, 6));
    expect(ids(await list(who.hnin, '?status=0&status=1'))).toStrictEqual(rowIds(1, 4, 2, 5, 6));
  });

  it('Scenario: Channel and location', async () => {
    expect(ids(await list(who.hnin, '?channel=1'))).toStrictEqual(rowIds(2, 5));
    expect(ids(await list(who.hnin, '?location_type=2'))).toStrictEqual(rowIds(2));
    expect(ids(await list(who.hnin, '?channel=1&location_type=2'))).toStrictEqual(rowIds(2));
  });

  it('Scenario: One customer’s bookings', async () => {
    expect(ids(await list(who.hnin, `?customer_id=${rows.phyo.id}`))).toStrictEqual(
      rowIds(4, 2, 5),
    );
  });

  it('Scenario: A booked barber filter keeps that barber’s rows', async () => {
    const page = await list(who.hnin, `?employee_id=${FIXTURE_IDS.employees.E004}`);
    expect(ids(page)).toStrictEqual(rowIds(1, 2, 6));
  });
});

describe('add-booking-list · booking · A bad bookings list parameter is refused with its name', () => {
  it('Scenario: Values outside the lists name the parameter', async () => {
    expect((await refusal('?status=4')).field).toBe('status');
    expect((await refusal('?channel=3')).field).toBe('channel');
    expect((await refusal('?location_type=0')).field).toBe('location_type');
    expect((await refusal('?status=')).field).toBe('status');
  });

  it('Scenario: A malformed id is 400, an unknown one an empty page', async () => {
    expect((await refusal('?employee_id=abc')).field).toBe('employee_id');
    expect((await refusal('?branch_id=abc')).field).toBe('branch_id');
    expect((await refusal('?customer_id=abc')).field).toBe('customer_id');
    const page = await list(who.hnin, `?employee_id=${UNKNOWN}`);
    expect([page.items, page.total]).toStrictEqual([[], 0]);
    expect((await list(who.hnin, `?customer_id=${UNKNOWN}`)).total).toBe(0);
  });

  it('Scenario: A q of 255 characters is 200, of 256 is 400 on q', async () => {
    expect((await get(who.hnin, `?q=${'a'.repeat(255)}`)).status).toBe(200);
    expect((await refusal(`?q=${'a'.repeat(256)}`)).field).toBe('q');
  });

  it('Scenario: A bad date names from or to', async () => {
    expect((await refusal('?from=2026-02-30')).field).toBe('from');
    expect((await refusal('?to=tomorrow')).field).toBe('to');
  });
});

describe('add-booking-list · booking · The bookings list searches the customer’s name or phone', () => {
  it('Scenario: Part of the name — rows (1) and (6), the second through the customer’s own name', async () => {
    expect(ids(await list(who.hnin, '?q=su'))).toStrictEqual(rowIds(1, 6));
  });

  it('Scenario: The last digits of the phone, in any format', async () => {
    expect(ids(await list(who.hnin, `?q=${encodeURIComponent('7712 3456')}`))).toStrictEqual(
      rowIds(1, 6),
    );
    expect(ids(await list(who.hnin, '?q=09-7712-3456'))).toStrictEqual(rowIds(1, 6));
  });

  it('Scenario: An ending of the phone that starts with 0 — Ko Phyo’s rows', async () => {
    expect(ids(await list(who.hnin, '?q=001122'))).toStrictEqual(rowIds(4, 2, 5));
  });

  it('Scenario: Myanmar digits read as 0 – 9', async () => {
    const q = encodeURIComponent('၀၉ ၇၇၁၂');
    expect(ids(await list(who.hnin, `?q=${q}`))).toStrictEqual(rowIds(1, 6));
  });

  it('Scenario: A booking made under another name on the customer’s phone', async () => {
    const byName = await list(who.hnin, `?q=${encodeURIComponent('mg mg')}`);
    expect(ids(byName)).toStrictEqual(rowIds(6));
    expect(byName.items[0]?.customer_name).toBe('Mg Mg');
    expect(ids(await list(who.hnin, '?q=su'))).toContain(rows.row[6]);
  });

  it('Scenario: Five digits are a name search and find nothing', async () => {
    const page = await list(who.hnin, '?q=77123');
    expect([page.items, page.total]).toStrictEqual([[], 0]);
  });

  it('Scenario: Wildcard characters are plain text, not every booking', async () => {
    for (const q of ['%25', '_', '%5C']) {
      const page = await list(who.hnin, `?q=${q}`);
      expect([q, page.items, page.total]).toStrictEqual([q, [], 0]);
    }
  });

  it('Scenario: A blank q is no filter', async () => {
    expect((await list(who.hnin, '?q=%20%20')).total).toBe(5);
  });
});

describe('add-booking-list · booking · The bookings list is ordered by start time and paged with a cursor', () => {
  it('Scenario: Earliest first and latest first', async () => {
    expect(ids(await list(who.hnin))).toStrictEqual(rowIds(1, 4, 2, 5, 6));
    expect(ids(await list(who.hnin, '?sort=-starts_at'))).toStrictEqual(rowIds(6, 5, 2, 4, 1));
  });

  it('Scenario: Pages of two — 2 + 2 + 1 with total 5 on every page', async () => {
    const first = await list(who.hnin, '?limit=2');
    expect(ids(first)).toStrictEqual(rowIds(1, 4));
    expect(first.total).toBe(5);
    expect(first.next_cursor).not.toBeNull();
    const second = await list(who.hnin, `?limit=2&cursor=${first.next_cursor}`);
    expect(ids(second)).toStrictEqual(rowIds(2, 5));
    expect(second.total).toBe(5);
    const third = await list(who.hnin, `?limit=2&cursor=${second.next_cursor}`);
    expect([ids(third), third.total, third.next_cursor]).toStrictEqual([rowIds(6), 5, null]);
  });

  it('Scenario: Pages of two, latest first', async () => {
    const first = await list(who.hnin, '?limit=2&sort=-starts_at');
    expect(ids(first)).toStrictEqual(rowIds(6, 5));
    const second = await list(who.hnin, `?limit=2&sort=-starts_at&cursor=${first.next_cursor}`);
    expect(ids(second)).toStrictEqual(rowIds(2, 4));
  });

  it('Scenario: Two bookings with the same start are ordered by id', async () => {
    // (1) Ko Aung at B3 and (3) U Kyaw Zin at B1 both start at 05/Oct 10:00 AM; the admin sees both.
    const page = await list(who.kyawZin, '?limit=100');
    const tied = page.items.filter((item) => item.starts_at === '2026-10-05T10:00:00+06:30');
    expect(tied.map((item) => item.id)).toStrictEqual([rows.row[1], rows.row[3]].sort());
    const reversed = await list(who.kyawZin, '?limit=100&sort=-starts_at');
    expect(
      reversed.items
        .filter((item) => item.starts_at === '2026-10-05T10:00:00+06:30')
        .map((item) => item.id),
    ).toStrictEqual([rows.row[1], rows.row[3]].sort().reverse());
  });

  it('Scenario: An unknown sort key and a foreign cursor are 400 on their own member', async () => {
    expect((await refusal('?sort=customer_name')).field).toBe('sort');
    const first = await list(who.hnin, '?limit=2');
    expect((await refusal(`?sort=-starts_at&cursor=${first.next_cursor}`)).field).toBe('cursor');
  });

  it('Scenario: A broken cursor and one with values of the wrong kind are 400, never 500', async () => {
    const encode = (value: unknown) =>
      Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
    const bad = [
      'not-a-cursor',
      encode({ s: 'starts_at', t: 'x', i: 'y' }),
      encode({ s: 'starts_at', t: '2026-10-05T10:00:00+06:30' }),
      encode({ s: 'starts_at', t: '2026-10-05T10:00:00+06:30', i: 'y' }),
      encode({ s: 'starts_at', t: '2026-10-05 10:00', i: UNKNOWN }),
      encode({ s: 'starts_at', t: '2026-10-05T10:00:00+06:30', i: UNKNOWN, extra: 1 }),
      encode([1, 2]),
    ];
    for (const cursor of bad) {
      const refused = await refusal(`?cursor=${cursor}`);
      expect([cursor, refused.field]).toStrictEqual([cursor, 'cursor']);
    }
  });

  it('Scenario: The limit bounds', async () => {
    expect((await get(who.hnin, '?limit=100')).status).toBe(200);
    const high = await get(who.hnin, '?limit=101');
    expect(high.status).toBe(400);
    expect(high.body.errors[0]).toMatchObject({
      field: 'limit',
      code: 'too_big',
      params: { maximum: 100 },
    });
    const low = await get(who.hnin, '?limit=0');
    expect(low.status).toBe(400);
    expect(low.body.errors[0]).toMatchObject({
      field: 'limit',
      code: 'too_small',
      params: { minimum: 1 },
    });
  });
});

describe('add-booking-list · booking · Each bookings list item carries the times, the customer, the services, the barber and the total', () => {
  it('Scenario: Ma Su’s 10:00 AM booking, read in English', async () => {
    const page = await list(who.hnin);
    expect(page.items[0]).toStrictEqual({
      id: rows.row[1],
      branch_id: branches.B3,
      business_date: '2026-10-05',
      starts_at: '2026-10-05T10:00:00+06:30',
      ends_at: '2026-10-05T10:45:00+06:30',
      customer_id: customers.MA_SU,
      customer_name: 'Ma Su',
      services_label_mm: 'ဆံပင်ညှပ်, မုတ်ဆိတ်ရိတ်',
      services_label_en: 'Haircut, Shave',
      booked_employee: { id: FIXTURE_IDS.employees.E004, display_name: 'Ko Aung' },
      channel: 2,
      location_type: 1,
      status: 1,
      total_amount: 13_000,
    });
  });

  it('Scenario: A home booking’s total holds the transport fee and the body holds no phone or address', async () => {
    const res = await get(who.hnin);
    const home = bookingListPageSchema
      .parse(res.body)
      .items.find((item) => item.id === rows.row[2]);
    expect(home).toMatchObject({ location_type: 2, channel: 1, total_amount: 14_000 });
    const text = JSON.stringify(res.body);
    expect(text).not.toContain('No. 7, Test Lane, Yangon');
    expect(text).not.toContain('+95945001122');
    expect(text).not.toContain('+95977123456');
    expect(text).not.toContain('phone');
  });

  it('Scenario: The names in Myanmar', async () => {
    const page = await list(who.aung);
    expect(page.items[0]?.booked_employee.display_name).toBe('ကိုအောင်');
    expect(page.items[0]?.services_label_en).toBe('Haircut, Shave');
    expect(page.items[0]?.services_label_mm).toBe('ဆံပင်ညှပ်, မုတ်ဆိတ်ရိတ်');
  });

  it('Scenario: The B3 page total is 50,000', async () => {
    const page = await list(who.hnin);
    expect(page.items.reduce((sum, item) => sum + item.total_amount, 0)).toBe(50_000);
  });

  it('Scenario: The page reads its services and names in the same number of statements however many rows it holds', async () => {
    const service = s.app.get(BookingList);
    const query = (limit: number) => ({ limit, sort: 'starts_at' as const });
    const one = await statementsOf(() => service.page(s.prisma, 'all', query(1)));
    const five = await statementsOf(() => service.page(s.prisma, 'all', query(5)));
    expect(five.length, five.join('\n')).toBe(one.length);
  });
});
