import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { z } from 'zod';

import { expect, test } from './fixtures.js';
import { meClock, readJson } from './helpers/json.js';
import { APP_HEADERS } from './helpers/sign-in.js';
import { restartApi, sql } from './helpers/stack.js';
import { utcDateOf } from './helpers/utc-date.js';
import {
  DESKTOP,
  MOBILE,
  PEOPLE,
  type Session,
  apiAs,
  pageAs,
  sessionOf,
  setLanguage,
  walkinViolations,
} from './helpers/walkin.js';

// add-booking-calendar-views group 3 (part B3) — the Week, Barber and List views on the stack (AD-CAL-03 · AD-CAL-06 ·
// AD-CAL-07 · AD-LIST-01 · AD-QA-03 · D-BKG-18 · P1-RULE-05 · CG-TEST-06). Elements by test id; the English texts
// checked are the ones the spec names. The real clock runs (the stack has none to freeze): MONDAY is the first Monday
// at least 14 days ahead, so no other spec's data shares it, and the scenario of the spec's Monday 05/Oct/2026 is
// written on it with the same people and times. The shifts, bookings and the leave are written for the run and
// taken out again. Code requests in this file: 4 (Ma Hnin, Ko Aung, U Kyaw Zin, Ko Zaw once each — ≤ 8 each).

test.describe.configure({ mode: 'serial' });

const EMAIL = { zin: 'kyawzin@point.test', zaw: 'zaw@point.test' } as const;
const B3 = '0199a3f2-0000-7000-8001-0000000000b3';
const KO_AUNG = '0199a3f2-0000-7000-8003-00000000e004';
const KO_MIN = '0199a3f2-0000-7000-8003-00000000e005';
const ZIN = '0199a3f2-0000-7000-8003-00000000e001';
const DAY_MS = 24 * 60 * 60 * 1000;
const RUN = 'e2e-booking-calendar-views';
const MMT = '+06:30';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

let hnin: Session;
let aung: Session;
let zin: Session;
let zaw: Session;
let hninApi: APIRequestContext;
let aungApi: APIRequestContext;
let today: string;
let monday: string;
let tuesday: string;
let wednesday: string;
let sunday: string;
let leaveId: string | null = null;
let archived: string[] = [];

const plusDays = (iso: string, days: number): string =>
  utcDateOf(new Date(new Date(`${iso}T00:00:00Z`).getTime() + days * DAY_MS));
/** ISO weekday: 1 Monday … 7 Sunday. */
const weekdayOf = (iso: string): number => ((new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
const at = (day: string, time: string): string => `${day}T${time}:00${MMT}`;

const leaveTypes = z.object({
  items: z.array(z.object({ id: z.string(), name_en: z.string().nullable() })),
});
const leaveCreated = z.object({ id: z.string() });

const shift = (code: string, branch: string, day: string, from: string, to: string): string =>
  `INSERT INTO schedule_shifts (id, employee_id, branch_id, shift_date, starts_at, ends_at, source)
   SELECT gen_random_uuid(), e.id, b.id, '${day}', '${at(day, from)}', '${at(day, to)}', 2
   FROM employees e, branches b WHERE e.employee_code = '${code}' AND b.code = '${branch}';`;

interface BookingRow {
  readonly n: number;
  readonly branch: 'B1' | 'B3';
  readonly phone: string;
  readonly barber: string;
  readonly day: string;
  readonly from: string;
  readonly to: string;
  /** The block when it is wider than the booking (a home service). */
  readonly block?: readonly [string, string];
  readonly home?: boolean;
  readonly cancelled?: boolean;
}

const MA_SU = '+95977123456';
const KO_PHYO = '+95945001122';

function booking(row: BookingRow): string {
  const [blockFrom, blockTo] = row.block ?? [row.from, row.to];
  const home = row.home === true;
  return `INSERT INTO bookings (id, branch_id, customer_id, customer_name, booked_employee_id, channel,
                         created_by_user_id, location_type, home_address, transport_fee_amount,
                         starts_at, ends_at, block_starts_at, block_ends_at, business_date, status,
                         cancelled_at, cancel_reason_id, cancelled_by_actor, cancelled_by_user_id, manage_token_hash)
   SELECT gen_random_uuid(), b.id, c.id, c.name, e.id, ${home ? 1 : 2}, ${home ? 'NULL' : 'u.id'},
          ${home ? 2 : 1}, ${home ? "'Fixture home address'" : 'NULL'}, ${home ? 1000 : 'NULL'},
          '${at(row.day, row.from)}', '${at(row.day, row.to)}', '${at(row.day, blockFrom)}', '${at(row.day, blockTo)}',
          '${row.day}', ${row.cancelled === true ? 0 : 1},
          ${row.cancelled === true ? 'now(), (SELECT id FROM booking_cancel_reasons ORDER BY id LIMIT 1), 2, u.id' : 'NULL, NULL, NULL, NULL'},
          '${RUN}-${row.n}'
   FROM branches b, customers c, employees e, users u
   WHERE b.code = '${row.branch}' AND c.phone_normalized = '${row.phone}' AND e.employee_code = '${row.barber}'
     AND u.email = '${PEOPLE.hnin}';`;
}

function removeRun(): void {
  // hard-delete: CG-TEST-09 — e2e set-up: the bookings this spec wrote for itself; nothing else points at them
  sql(`DELETE FROM bookings WHERE manage_token_hash LIKE '${RUN}-%';`);
  sql(
    // hard-delete: CG-TEST-09 — e2e set-up: the manual shifts this spec wrote on its three days
    `DELETE FROM schedule_shifts WHERE source = 2 AND shift_date IN ('${monday}', '${tuesday}', '${wednesday}')
       AND employee_id IN (SELECT id FROM employees WHERE employee_code IN ('E001', 'E004', 'E005'));`,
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
  for (const email of [PEOPLE.hnin, PEOPLE.aung, EMAIL.zin, EMAIL.zaw]) setLanguage(email, 'en');
  hnin = await sessionOf(playwright, PEOPLE.hnin);
  aung = await sessionOf(playwright, PEOPLE.aung);
  zin = await sessionOf(playwright, EMAIL.zin);
  zaw = await sessionOf(playwright, EMAIL.zaw);
  hninApi = await apiAs(playwright, hnin);
  aungApi = await apiAs(playwright, aung);
  const me = await readJson(meClock, await hninApi.get('/api/v1/me'));
  // server_time is written in +06:30: its date part is the Myanmar date.
  today = me.system.server_time.slice(0, 10);
  const later = plusDays(today, 14);
  monday = plusDays(later, (8 - weekdayOf(later)) % 7);
  tuesday = plusDays(monday, 1);
  wednesday = plusDays(monday, 2);
  sunday = plusDays(monday, 6);
  // The days start with nobody else's shifts: a pattern job may have written some. Archived (never deleted —
  // D-DAT-05) and put back at the end.
  archived = sql(
    `UPDATE schedule_shifts SET archived_at = now()
       WHERE archived_at IS NULL AND shift_date BETWEEN '${monday}' AND '${sunday}' RETURNING id;`,
  )
    .split('\n')
    .filter((line) => UUID.test(line));
  sql(
    [
      shift('E004', 'B3', monday, '09:00', '18:00'),
      shift('E004', 'B3', tuesday, '09:00', '18:00'),
      shift('E004', 'B3', wednesday, '09:00', '18:00'),
      shift('E005', 'B3', monday, '12:00', '21:00'),
      shift('E001', 'B1', monday, '09:00', '11:00'),
      shift('E001', 'B3', monday, '12:00', '18:00'),
      booking({
        n: 1,
        branch: 'B3',
        phone: MA_SU,
        barber: 'E004',
        day: monday,
        from: '10:00',
        to: '10:45',
      }),
      booking({
        n: 2,
        branch: 'B3',
        phone: KO_PHYO,
        barber: 'E001',
        day: monday,
        from: '13:00',
        to: '13:15',
      }),
      booking({
        n: 3,
        branch: 'B3',
        phone: KO_PHYO,
        barber: 'E004',
        day: monday,
        from: '14:00',
        to: '14:30',
        block: ['13:30', '15:00'],
        home: true,
      }),
      booking({
        n: 4,
        branch: 'B1',
        phone: MA_SU,
        barber: 'E001',
        day: monday,
        from: '10:00',
        to: '10:30',
      }),
      booking({
        n: 5,
        branch: 'B3',
        phone: KO_PHYO,
        barber: 'E005',
        day: monday,
        from: '16:00',
        to: '16:40',
        cancelled: true,
      }),
      booking({
        n: 6,
        branch: 'B3',
        phone: MA_SU,
        barber: 'E004',
        day: tuesday,
        from: '09:00',
        to: '09:30',
      }),
    ].join('\n'),
  );
  // Ko Aung's Wednesday off: Paid leave he asks for and Ma Hnin approves.
  const list = await readJson(leaveTypes, await aungApi.get('/api/v1/leave-types?status=1'));
  const paid = list.items.find((item) => item.name_en === 'Paid leave');
  if (paid === undefined) throw new Error('The fixture leave type Paid leave is missing');
  const asked = await aungApi.post('/api/v1/leaves', {
    headers: APP_HEADERS,
    data: { leave_type_id: paid.id, start_date: wednesday, end_date: wednesday, day_portion: 1 },
  });
  expect(asked.status()).toBe(201);
  leaveId = (await readJson(leaveCreated, asked)).id;
  const approved = await hninApi.post(`/api/v1/leaves/${leaveId}/approve`, {
    headers: APP_HEADERS,
    data: {},
  });
  expect(approved.status()).toBe(200);
});
test.beforeEach(() => {
  walkinViolations.length = 0;
});
test.afterEach(() => {
  expect(walkinViolations, 'securitypolicyviolation events').toStrictEqual([]);
});
test.afterAll(async () => {
  if (leaveId !== null) {
    await hninApi.post(`/api/v1/leaves/${leaveId}/cancel`, { headers: APP_HEADERS, data: {} });
  }
  await hninApi.dispose();
  await aungApi.dispose();
  removeRun();
});

const columns = (page: Page): Locator => page.locator('[data-slot="calendar-column"]');
const address = (query: Record<string, string>): string =>
  `/calendar?${new URLSearchParams(query).toString()}`;

test.describe('add-booking-calendar-views · booking · Week, Barber view, List and filters end to end', () => {
  test('3.1 — Ma Hnin chooses Week and Ko Aung: 7 columns, Monday’s two blocks, Tuesday’s one, Wednesday’s Paid leave; the address opens the same week (1280 × 800, English and Myanmar)', async ({
    browser,
  }) => {
    for (const language of ['en', 'my'] as const) {
      setLanguage(PEOPLE.hnin, language);
      const { context, page } = await pageAs(browser, hnin, DESKTOP);
      await page.goto(address({ branch: B3, date: monday }));
      await expect(page.getByTestId('calendar-grid')).toBeVisible();
      await page.getByTestId('view-week').click();
      await page.getByTestId('calendar-employee').click();
      await page.getByTestId(`employee-${KO_AUNG}`).click();
      await expect(page).toHaveURL(/view=week/);
      expect(new URL(page.url()).searchParams.get('employee')).toBe(KO_AUNG);
      await expect(columns(page)).toHaveCount(7);
      await expect(
        page
          .locator(`[data-slot="calendar-column"][data-date="${monday}"]`)
          .getByTestId('booking-block'),
      ).toHaveCount(2);
      await expect(
        page
          .locator(`[data-slot="calendar-column"][data-date="${tuesday}"]`)
          .getByTestId('booking-block'),
      ).toHaveCount(1);
      await expect(
        page
          .locator(`[data-slot="calendar-column"][data-date="${wednesday}"]`)
          .getByTestId('leave-block'),
      ).toHaveCount(1);
      // The address alone opens the same week in a new tab.
      const again = await context.newPage();
      await again.goto(page.url());
      await expect(columns(again)).toHaveCount(7);
      await expect(again.getByTestId('view-week')).toHaveAttribute('aria-pressed', 'true');
      await context.close();
    }
    setLanguage(PEOPLE.hnin, 'en');
  });

  test('3.1 — U Kyaw Zin’s Barber view of himself labels Point 1.0 and Point 3.0 and opens both blocks; Ko Zaw sees the Point 3.0 block as a hatched "At Point 3.0" that cannot be opened', async ({
    browser,
  }) => {
    const query = address({ branch: B3, date: monday, view: 'day', employee: ZIN, scope: 'all' });
    const own = await pageAs(browser, zin, DESKTOP);
    await own.page.goto(query);
    await expect(own.page.getByTestId('barber-view')).toBeVisible();
    await expect(own.page.getByTestId('block-branch').filter({ hasText: 'Point 1.0' })).toHaveCount(
      1,
    );
    await expect(own.page.getByTestId('block-branch').filter({ hasText: 'Point 3.0' })).toHaveCount(
      1,
    );
    await expect(own.page.getByTestId('booking-block')).toHaveCount(2);
    await own.page.getByTestId('booking-block').first().click();
    expect(new URL(own.page.url()).searchParams.get('drawer')).toMatch(/^booking:/);
    await own.context.close();

    // Ko Zaw manages Point 1.0: his context is that branch, and he holds no booking code at Point 3.0.
    const other = await pageAs(browser, zaw, DESKTOP);
    await other.page.goto(
      address({
        branch: sql(`SELECT id FROM branches WHERE code = 'B1';`).trim(),
        date: monday,
        view: 'day',
        employee: ZIN,
        scope: 'all',
      }),
    );
    await expect(other.page.getByTestId('barber-view')).toBeVisible();
    await expect(other.page.getByTestId('booking-block')).toHaveCount(1);
    const away = other.page.getByTestId('away-block');
    await expect(away).toHaveCount(1);
    await expect(away).toContainText('At Point 3.0');
    await away.click({ force: true });
    expect(new URL(other.page.url()).searchParams.get('drawer')).toBeNull();
    await other.context.close();
  });

  test('3.2 — Ma Hnin’s List of Point 3.0 adds Cancelled and Ko Min only: the 4:00 PM booking is struck through; the same address in a second browser keeps the filters', async ({
    browser,
  }) => {
    const { context, page } = await pageAs(browser, hnin, DESKTOP);
    await page.goto(address({ branch: B3, date: monday }));
    await page.getByTestId('view-list').click();
    // The Monday bookings of Point 3.0: Ma Su, Ko Phyo (U Kyaw Zin) and Ko Phyo (Ko Aung, home) — 3 rows.
    await expect(page.getByTestId('list-time')).toHaveCount(3);
    await page.getByTestId('filter-status').click();
    await page.getByTestId('status-0').click();
    await page.keyboard.press('Escape');
    await page.getByTestId('filter-barbers').click();
    await page.getByTestId(`barber-${KO_MIN}`).click();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('list-time')).toHaveCount(1);
    await expect(page.getByTestId('list-time').first()).toHaveClass(/line-through/);
    const query = new URL(page.url()).searchParams;
    expect(query.get('view')).toBe('list');
    expect(query.get('barbers')).toBe(KO_MIN);
    expect(query.get('status')).toContain('0');

    // The same address, another browser: the filters and the struck-through row come back.
    const second = await pageAs(browser, hnin, DESKTOP);
    await second.page.goto(page.url());
    await expect(second.page.getByTestId('list-time')).toHaveCount(1);
    await expect(second.page.getByTestId('list-time').first()).toHaveClass(/line-through/);
    await expect(second.page.getByTestId('filter-chip').first()).toBeVisible();
    await second.context.close();
    await context.close();
  });

  test('3.2 — Ko Aung’s List at 360 × 800 is cards with no sideways scroll', async ({
    browser,
  }) => {
    const { context, page } = await pageAs(browser, aung, MOBILE);
    await page.goto(address({ branch: B3, date: monday, view: 'list' }));
    await expect(page.getByTestId('calendar-list')).toBeVisible();
    await expect(page.getByTestId('list-card')).toHaveCount(3);
    expect(await page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')).toBe(
      true,
    );
    await context.close();
  });
});
