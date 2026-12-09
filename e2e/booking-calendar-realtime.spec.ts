import { randomBytes } from 'node:crypto';

import type { APIRequestContext } from '@playwright/test';
import { z } from 'zod';

import { expect, test } from './fixtures.js';
import { meClock, readJson } from './helpers/json.js';
import { APP_HEADERS } from './helpers/sign-in.js';
import { socketOpened } from './helpers/socket.js';
import { restartApi, sql } from './helpers/stack.js';
import { utcDateOf } from './helpers/utc-date.js';
import {
  DESKTOP,
  PEOPLE,
  type Session,
  apiAs,
  pageAs,
  sessionOf,
  setLanguage,
  walkinViolations,
} from './helpers/walkin.js';

// add-booking-calendar-views group 4 (part B4) — the calendar's realtime behaviour on the stack (AD-CAL-08 · AD-RT-01 ·
// AD-RT-02 · ADR-008 · API-RT-03 · CG-TEST-06): Ko Min books and Ma Hnin's open calendar shows the block within a
// second with the highlight while Ko Min's own does not; Ma Hnin approves Ko Min's leave and Ko Aung's open day loses
// the Pending flag; the socket drops and the block of a booking made meanwhile shows after the reconnect; Ma Hnin edits
// a name while U Kyaw Zin saves another — the banner shows and her input stays. The halves that need
// `booking.cancelled` (a cancellation leaves Ko Aung's screen) wait for #425. The real clock runs: TOMORROW carries
// the shifts and bookings, written for the run and taken out again. Code requests in this file: 4 (Ma Hnin, Ko Aung,
// Ko Min, U Kyaw Zin once each — ≤ 8 each).

test.describe.configure({ mode: 'serial' });

const EMAIL = { zin: 'kyawzin@point.test' } as const;
const B3 = '0199a3f2-0000-7000-8001-0000000000b3';
const KO_MIN = '0199a3f2-0000-7000-8003-00000000e005';
const DAY_MS = 24 * 60 * 60 * 1000;
const RUN = 'e2e-booking-calendar-realtime';
const MMT = '+06:30';
const SHOWN_WITHIN_MS = 1_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MA_SU = '+95977123456';

let hnin: Session;
let aung: Session;
let min: Session;
let zin: Session;
let hninApi: APIRequestContext;
let minApi: APIRequestContext;
let zinApi: APIRequestContext;
let tomorrow: string;
let archived: string[] = [];
const bookingIds: string[] = [];

const plusDays = (iso: string, days: number): string =>
  utcDateOf(new Date(new Date(`${iso}T00:00:00Z`).getTime() + days * DAY_MS));
const at = (day: string, time: string): string => `${day}T${time}:00${MMT}`;

const created = z.object({ id: z.string() });
const booking = z.object({ id: z.string(), updated_at: z.string() });
const leaveTypes = z.object({
  items: z.array(z.object({ id: z.string(), name_en: z.string().nullable() })),
});

const shift = (code: string, from: string, to: string): string =>
  `INSERT INTO schedule_shifts (id, employee_id, branch_id, shift_date, starts_at, ends_at, source)
   SELECT gen_random_uuid(), e.id, b.id, '${tomorrow}', '${at(tomorrow, from)}', '${at(tomorrow, to)}', 2
   FROM employees e, branches b WHERE e.employee_code = '${code}' AND b.code = 'B3';`;

/** A booking written straight into the table — no event, as a booking made while a page is offline. */
function insertBooking(n: number, barber: string, from: string, to: string, online: boolean): string {
  const id = sql(
    `INSERT INTO bookings (id, branch_id, customer_id, customer_name, booked_employee_id, channel,
                           created_by_user_id, starts_at, ends_at, block_starts_at, block_ends_at,
                           business_date, status, manage_token_hash)
     SELECT gen_random_uuid(), b.id, c.id, c.name, e.id, ${online ? 1 : 2}, ${online ? 'NULL' : 'u.id'},
            '${at(tomorrow, from)}', '${at(tomorrow, to)}', '${at(tomorrow, from)}', '${at(tomorrow, to)}',
            '${tomorrow}', 1, '${RUN}-${n}'
     FROM branches b, customers c, employees e, users u
     WHERE b.code = 'B3' AND c.phone_normalized = '${MA_SU}' AND e.employee_code = '${barber}'
       AND u.email = '${PEOPLE.hnin}'
     RETURNING id;`,
  )
    .split('\n')
    .find((line) => UUID.test(line));
  if (id === undefined) throw new Error('the booking was not written');
  return id;
}

function removeRun(): void {
  if (bookingIds.length > 0) {
    const list = bookingIds.map((id) => `'${id}'`).join(', ');
    // hard-delete: CG-TEST-09 — e2e set-up: the items of the bookings this spec made for itself
    sql(`DELETE FROM booking_items WHERE booking_id IN (${list});`);
    // hard-delete: CG-TEST-09 — e2e set-up: the bookings this spec made for itself; nothing else points at them
    sql(`DELETE FROM bookings WHERE id IN (${list});`);
  }
  // hard-delete: CG-TEST-09 — e2e set-up: the bookings this spec wrote straight into the table
  sql(`DELETE FROM bookings WHERE manage_token_hash LIKE '${RUN}-%';`);
  // hard-delete: CG-TEST-09 — e2e set-up: the manual shifts this spec wrote for tomorrow
  sql(
    `DELETE FROM schedule_shifts WHERE source = 2 AND shift_date = '${tomorrow}' AND branch_id = '${B3}'
       AND employee_id IN (SELECT id FROM employees WHERE employee_code IN ('E004', 'E005'));`,
  );
  if (archived.length > 0) {
    sql(
      `UPDATE schedule_shifts SET archived_at = NULL WHERE id IN (${archived.map((id) => `'${id}'`).join(', ')});`,
    );
    archived = [];
  }
}

test.beforeAll(async ({ playwright }) => {
  await restartApi(playwright);
  for (const email of [PEOPLE.hnin, PEOPLE.aung, PEOPLE.min, EMAIL.zin]) setLanguage(email, 'en');
  hnin = await sessionOf(playwright, PEOPLE.hnin);
  aung = await sessionOf(playwright, PEOPLE.aung);
  min = await sessionOf(playwright, PEOPLE.min);
  zin = await sessionOf(playwright, EMAIL.zin);
  hninApi = await apiAs(playwright, hnin);
  minApi = await apiAs(playwright, min);
  zinApi = await apiAs(playwright, zin);
  const me = await readJson(meClock, await hninApi.get('/api/v1/me'));
  // server_time is written in +06:30: its date part is the Myanmar date.
  tomorrow = plusDays(me.system.server_time.slice(0, 10), 1);
  archived = sql(
    `UPDATE schedule_shifts SET archived_at = now()
       WHERE archived_at IS NULL AND branch_id = '${B3}' AND shift_date = '${tomorrow}' RETURNING id;`,
  )
    .split('\n')
    .filter((line) => UUID.test(line));
  sql([shift('E004', '09:00', '18:00'), shift('E005', '12:00', '21:00')].join('\n'));
});
test.beforeEach(() => {
  walkinViolations.length = 0;
});
test.afterEach(() => {
  expect(walkinViolations, 'securitypolicyviolation events').toStrictEqual([]);
});
test.afterAll(async () => {
  await hninApi.dispose();
  await minApi.dispose();
  await zinApi.dispose();
  removeRun();
});

const address = `/calendar?branch=${B3}&date=`;

test.describe('add-booking-calendar-views · booking · the calendar follows the socket', () => {
  test('4.4 — Ko Min books Ko Phyo for 3:00 PM: Ma Hnin’s calendar shows the block within 1 second with the highlight, Ko Min’s own shows it without', async ({
    browser,
  }) => {
    const boss = await pageAs(browser, hnin, DESKTOP);
    const own = await pageAs(browser, min, DESKTOP);
    try {
      const opened = socketOpened(boss.page);
      await boss.page.goto(`${address}${tomorrow}`);
      await expect(boss.page.getByTestId('calendar-grid')).toBeVisible();
      await opened;
      await own.page.goto(`${address}${tomorrow}`);
      await expect(own.page.getByTestId('calendar-grid')).toBeVisible();

      const service = sql(`SELECT id FROM services WHERE name_en = 'Haircut' LIMIT 1;`).trim();
      const made = await minApi.post('/api/v1/bookings', {
        headers: { ...APP_HEADERS, 'Idempotency-Key': randomBytes(16).toString('hex') },
        data: {
          manage_token: randomBytes(32).toString('base64url'),
          branch_id: B3,
          location_type: 1,
          booked_employee_id: KO_MIN,
          starts_at: at(tomorrow, '15:00'),
          items: [{ service_id: service }],
          phone: '09 4500 1122',
          customer_name: 'Ko Phyo',
        },
      });
      expect(made.status()).toBe(201);
      const id = (await readJson(created, made)).id;
      bookingIds.push(id);

      const block = boss.page.locator(`[data-booking="${id}"]`);
      await expect(block).toBeVisible({ timeout: SHOWN_WITHIN_MS });
      await expect(block.locator('.bg-accent')).toHaveCount(1);
      await expect(boss.page.getByTestId('calendar-live')).toContainText('3:00 PM');
      // The highlight ends by itself after 2,000 ms.
      await expect(block.locator('.bg-accent')).toHaveCount(0, { timeout: 4_000 });

      // Ko Min's own screen shows the block too, and never marks his own change.
      await expect(own.page.locator(`[data-booking="${id}"]`)).toBeVisible({ timeout: 10_000 });
      await expect(own.page.locator(`[data-booking="${id}"] .bg-accent`)).toHaveCount(0);
    } finally {
      await boss.context.close();
      await own.context.close();
    }
  });

  test('4.4 — Ma Hnin approves Ko Min’s leave and Ko Aung’s open day loses the Pending flag', async ({
    browser,
  }) => {
    const types = await readJson(leaveTypes, await minApi.get('/api/v1/leave-types?status=1'));
    const paid = types.items.find((item) => item.name_en === 'Paid leave');
    if (paid === undefined) throw new Error('The fixture leave type Paid leave is missing');
    const asked = await minApi.post('/api/v1/leaves', {
      headers: APP_HEADERS,
      data: { leave_type_id: paid.id, start_date: tomorrow, end_date: tomorrow, day_portion: 1 },
    });
    expect(asked.status()).toBe(201);
    const leave = (await readJson(created, asked)).id;
    const barber = await pageAs(browser, aung, DESKTOP);
    try {
      const opened = socketOpened(barber.page);
      await barber.page.goto(`${address}${tomorrow}`);
      await expect(barber.page.getByTestId('leave-block')).toContainText('Pending leave');
      await opened;
      const decided = await hninApi.post(`/api/v1/leaves/${leave}/approve`, {
        headers: APP_HEADERS,
        data: {},
      });
      expect(decided.status()).toBe(200);
      await expect(barber.page.getByTestId('leave-block')).toBeVisible();
      await expect(barber.page.getByTestId('leave-block')).not.toContainText('Pending leave', {
        timeout: 10_000,
      });
    } finally {
      await minApi.post(`/api/v1/leaves/${leave}/cancel`, { headers: APP_HEADERS, data: {} });
      await barber.context.close();
    }
  });

  test('4.5 — the socket drops at 11:06 AM, an online booking is made meanwhile, the network is back: the block shows', async ({
    browser,
  }) => {
    test.setTimeout(150_000);
    const boss = await pageAs(browser, hnin, DESKTOP);
    try {
      const opened = socketOpened(boss.page);
      await boss.page.goto(`${address}${tomorrow}`);
      await expect(boss.page.getByTestId('calendar-grid')).toBeVisible();
      await opened;
      await boss.context.setOffline(true);
      // Ma Hla's online booking, written while the page cannot hear anything.
      const id = insertBooking(1, 'E004', '15:00', '15:30', true);
      await boss.context.setOffline(false);
      // The client connects again by its back-off; the first connect after a drop loads the calendar again.
      await expect(boss.page.locator(`[data-booking="${id}"]`)).toBeVisible({ timeout: 90_000 });
    } finally {
      await boss.context.close();
    }
  });

  test('4.5 — Ma Hnin edits Ma Su’s name while U Kyaw Zin saves another: the banner shows, her input stays, Reload takes his', async ({
    browser,
  }) => {
    const id = insertBooking(2, 'E004', '10:00', '10:45', false);
    const boss = await pageAs(browser, hnin, DESKTOP);
    try {
      const opened = socketOpened(boss.page);
      await boss.page.goto(`${address}${tomorrow}&drawer=booking:${id}`);
      await expect(boss.page.getByTestId('booking-detail')).toBeVisible();
      await opened;
      await boss.page.getByTestId('booking-edit').click();
      const field = boss.page.getByLabel(/^Name for this booking/);
      await field.fill('Ma Su Hnin');

      const read = await readJson(booking, await zinApi.get(`/api/v1/bookings/${id}`));
      const saved = await zinApi.patch(`/api/v1/bookings/${id}`, {
        headers: APP_HEADERS,
        data: { customer_name: 'Ma Su Zin', expected_updated_at: read.updated_at },
      });
      expect(saved.status()).toBe(200);

      await expect(boss.page.getByTestId('booking-updated-elsewhere')).toContainText(
        'Updated just now — Reload',
      );
      await expect(field).toHaveValue('Ma Su Hnin');
      await boss.page.getByTestId('booking-updated-reload').click();
      await expect(field).toHaveValue('Ma Su Zin');
      await expect(boss.page.getByTestId('booking-updated-elsewhere')).toHaveCount(0);
    } finally {
      await boss.context.close();
    }
  });
});
