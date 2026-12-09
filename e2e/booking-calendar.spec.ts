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

// add-booking-calendar group 7 (part B4) — the Day view of the calendar on the stack (AD-CAL-01 … 04 · AD-CAL-07 ·
// AD-QA-03 · D-BKG-06 · D-BKG-23 · owner CAL-2 · owner CAL-3 · CG-TEST-06). Elements by test id; the English texts
// checked are the ones the spec names: "At Point 1.0", "This time has passed", "On leave" and the window reason.
// The stack has no clock to freeze, so the real clock runs and every date is built from `system.server_time` of /me:
// TOMORROW carries the Monday scenario (the three shifts and the three bookings of design "Scenario rows"), TODAY
// gives Ko Aung one long shift so that its first row is always a time that has passed, and FAR is past the booking
// window (`booking.advance_window_days` = 14). The shifts and bookings are written for the run and taken out again.
// Code requests in this file: 4 (Ma Hnin, Ko Aung, Ko Min, Ma Thida once each — ≤ 8 each — e2e/README.md).

test.describe.configure({ mode: 'serial' });

const EMAIL = { thida: 'thida@point.test' } as const;
const B3 = '0199a3f2-0000-7000-8001-0000000000b3';
const ZIN = '0199a3f2-0000-7000-8003-00000000e001';
const KO_AUNG = '0199a3f2-0000-7000-8003-00000000e004';
const KO_MIN = '0199a3f2-0000-7000-8003-00000000e005';
const DAY_MS = 24 * 60 * 60 * 1000;
const RUN = 'e2e-booking-calendar';
const MMT = '+06:30';

let hnin: Session;
let aung: Session;
let min: Session;
let thida: Session;
let minApi: APIRequestContext;
let today: string;
let tomorrow: string;
let far: string;
/** The shifts of those days at Point 3.0 that the run archived — put back at the end. */
let archived: string[] = [];

const plusDays = (iso: string, days: number): string =>
  utcDateOf(new Date(new Date(`${iso}T00:00:00Z`).getTime() + days * DAY_MS));
const at = (day: string, time: string): string => `${day}T${time}:00${MMT}`;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const leaveTypes = z.object({
  items: z.array(z.object({ id: z.string(), name_en: z.string().nullable() })),
});
const leaveCreated = z.object({ id: z.string(), status: z.number() });

/** A manual shift (source 2) of the employee at Point 3.0. */
const shift = (code: string, day: string, from: string, to: string): string =>
  `INSERT INTO schedule_shifts (id, employee_id, branch_id, shift_date, starts_at, ends_at, source)
   SELECT gen_random_uuid(), e.id, b.id, '${day}', '${at(day, from)}', '${at(day, to)}', 2
   FROM employees e, branches b WHERE e.employee_code = '${code}' AND b.code = 'B3';`;

/** A BOOKED booking written for the run: the customer by phone, the barber by code, at the branch by code. */
const booking = (
  n: number,
  branch: string,
  phone: string,
  barber: string,
  from: string,
  to: string,
): string =>
  `INSERT INTO bookings (id, branch_id, customer_id, customer_name, booked_employee_id, channel,
                         created_by_user_id, starts_at, ends_at, block_starts_at, block_ends_at,
                         business_date, status, manage_token_hash)
   SELECT gen_random_uuid(), b.id, c.id, c.name, e.id, 2, u.id,
          '${at(tomorrow, from)}', '${at(tomorrow, to)}', '${at(tomorrow, from)}', '${at(tomorrow, to)}',
          '${tomorrow}', 1, '${RUN}-${n}'
   FROM branches b, customers c, employees e, users u
   WHERE b.code = '${branch}' AND c.phone_normalized = '${phone}' AND e.employee_code = '${barber}'
     AND u.email = '${PEOPLE.hnin}';`;

function removeRun(): void {
  // hard-delete: CG-TEST-09 — e2e set-up: the rows this spec wrote for itself; nothing else points at them
  sql(`DELETE FROM bookings WHERE manage_token_hash LIKE '${RUN}-%';`);
  sql(
    // hard-delete: CG-TEST-09 — e2e set-up: the manual shifts this spec wrote (starts_at on the three run days, source 2)
    `DELETE FROM schedule_shifts WHERE source = 2 AND branch_id = '${B3}' AND shift_date IN ('${today}', '${tomorrow}', '${far}')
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
  setLanguage(PEOPLE.hnin, 'en');
  setLanguage(PEOPLE.aung, 'en');
  setLanguage(PEOPLE.min, 'en');
  hnin = await sessionOf(playwright, PEOPLE.hnin);
  aung = await sessionOf(playwright, PEOPLE.aung);
  min = await sessionOf(playwright, PEOPLE.min);
  thida = await sessionOf(playwright, EMAIL.thida);
  const hninApi = await apiAs(playwright, hnin);
  try {
    const me = await readJson(meClock, await hninApi.get('/api/v1/me'));
    // server_time is written in +06:30: its date part is the Myanmar date.
    today = me.system.server_time.slice(0, 10);
  } finally {
    await hninApi.dispose();
  }
  tomorrow = plusDays(today, 1);
  far = plusDays(today, 25);
  minApi = await apiAs(playwright, min);
  // The days start with nobody else's shifts at Point 3.0: a pattern job may have written some. They are archived
  // (never deleted — D-DAT-05) and put back at the end.
  archived = sql(
    `UPDATE schedule_shifts SET archived_at = now()
       WHERE archived_at IS NULL AND branch_id = '${B3}' AND shift_date IN ('${today}', '${tomorrow}', '${far}')
       RETURNING id;`,
  )
    .split('\n')
    .filter((line) => UUID.test(line));
  sql(
    [
      // TOMORROW — the Monday scenario of the spec: U Kyaw Zin 12:00 PM – 6:00 PM, Ko Aung 9:00 AM – 6:00 PM, Ko Min 12:00 PM – 9:00 PM.
      shift('E001', tomorrow, '12:00', '18:00'),
      shift('E004', tomorrow, '09:00', '18:00'),
      shift('E005', tomorrow, '12:00', '21:00'),
      // TODAY — Ko Aung all day, so the 12:00 AM row is always a time that has passed.
      shift('E004', today, '00:00', '23:45'),
      // FAR — past the 14-day window.
      shift('E004', far, '09:00', '18:00'),
      // Ma Su · Ko Aung 10:00 – 10:45; Ko Phyo · U Kyaw Zin 1:00 – 1:15 PM; Ma Su · U Kyaw Zin at Point 1.0 10:00 – 10:30
      // (redacted for Ma Hnin, who holds no booking code at B1).
      booking(1, 'B3', '+95977123456', 'E004', '10:00', '10:45'),
      booking(2, 'B3', '+95945001122', 'E001', '13:00', '13:15'),
      booking(3, 'B1', '+95977123456', 'E001', '10:00', '10:30'),
    ].join('\n'),
  );
});
test.beforeEach(() => {
  walkinViolations.length = 0;
});
test.afterEach(() => {
  expect(walkinViolations, 'securitypolicyviolation events').toStrictEqual([]);
});
test.afterAll(async () => {
  await minApi.dispose();
  removeRun();
});

const columns = (page: Page): Locator => page.locator('[data-slot="calendar-column"]');
const slotOf = (column: Locator, day: string, time: string): Locator =>
  column.locator(`[data-testid="slot"][data-starts-at="${at(day, time)}"]`);

/** The create drawer's address: `?drawer=booking:new&employee=<id>&starts_at=<iso>`. */
function drawerOf(page: Page): {
  drawer: string | null;
  employee: string | null;
  startsAt: string | null;
} {
  const params = new URL(page.url()).searchParams;
  return {
    drawer: params.get('drawer'),
    employee: params.get('employee'),
    startsAt: params.get('starts_at'),
  };
}

/** A press of more than 500 ms on the slot — the touch way to read why it cannot be booked. */
async function longPress(page: Page, slot: Locator): Promise<void> {
  await slot.scrollIntoViewIfNeeded();
  const box = await slot.boundingBox();
  if (box === null) throw new Error('the slot has no box');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  // The reason shows once the press has lasted 500 ms; the button is let go after that.
  await expect(page.getByTestId('slot-reason')).toBeVisible();
  await page.mouse.up();
}

test.describe('add-booking-calendar · booking · the Day view end to end', () => {
  test('7.1 — Ma Hnin opens Calendar: 3 columns, the "At Point 1.0" block, Ma Su’s and Ko Phyo’s blocks; 11:30 AM on Ko Aung’s column opens the create drawer prefilled (1280 × 800, English and Myanmar)', async ({
    browser,
  }) => {
    for (const language of ['en', 'my'] as const) {
      setLanguage(PEOPLE.hnin, language);
      const { context, page } = await pageAs(browser, hnin, DESKTOP);
      await page.goto(`/calendar?branch=${B3}&date=${tomorrow}`);
      await expect(page.getByTestId('calendar-grid')).toBeVisible();
      // One column per employee with a shift that day, by employee code: U Kyaw Zin, Ko Aung, Ko Min.
      await expect(columns(page)).toHaveCount(3);
      await expect(columns(page).nth(0)).toHaveAttribute('data-employee', ZIN);
      await expect(columns(page).nth(1)).toHaveAttribute('data-employee', KO_AUNG);
      await expect(columns(page).nth(2)).toHaveAttribute('data-employee', KO_MIN);
      // U Kyaw Zin: Ko Phyo's block, and the redacted booking of Point 1.0 as a block that cannot be opened.
      await expect(columns(page).nth(0).getByTestId('booking-block')).toContainText('Ko Phyo');
      await expect(columns(page).nth(0).getByTestId('away-block')).toHaveCount(1);
      // Ko Aung: Ma Su's block.
      await expect(columns(page).nth(1).getByTestId('booking-block')).toContainText('Ma Su');
      if (language === 'en') {
        await expect(columns(page).nth(0).getByTestId('away-block')).toContainText('At Point 1.0');
      }
      // Ko Aung's 11:30 AM is free: it opens the create drawer for him at that time.
      await slotOf(columns(page).nth(1), tomorrow, '11:30').click();
      await expect(page.getByTestId('booking-drawer')).toBeVisible();
      expect(drawerOf(page)).toStrictEqual({
        drawer: 'booking:new',
        employee: KO_AUNG,
        startsAt: at(tomorrow, '11:30'),
      });
      await context.close();
    }
    setLanguage(PEOPLE.hnin, 'en');
  });

  test('7.2 — Ko Aung at 360 × 800 sees his own column, swipes to the next day and returns with Today, has no sideways scroll; Calendar is under More for him and item 2 of Ma Hnin’s bottom navigation', async ({
    browser,
  }) => {
    const own = await pageAs(browser, aung, MOBILE);
    const page = own.page;
    await page.goto('/calendar');
    await expect(page).toHaveURL(new RegExp(`date=${today}`));
    await expect(columns(page)).toHaveCount(1);
    await expect(columns(page).first()).toHaveAttribute('data-employee', KO_AUNG);
    expect(await page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')).toBe(
      true,
    );

    // A swipe to the left shows the next day; Today comes back.
    const swipe = page.getByTestId('calendar-swipe');
    const box = await swipe.boundingBox();
    if (box === null) throw new Error('the swipe area has no box');
    const y = box.y + Math.min(box.height / 2, 200);
    await page.mouse.move(box.x + box.width * 0.8, y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.8 - 160, y, { steps: 6 });
    await page.mouse.up();
    await expect(page).toHaveURL(new RegExp(`date=${tomorrow}`));
    await page.getByTestId('calendar-today').click();
    await expect(page).toHaveURL(new RegExp(`date=${today}`));

    // Ko Aung holds `booking.view` only: no Calendar item in his bottom navigation, the entry is on More.
    await page.goto('/today');
    await expect(page.locator('[data-slot="bottom-nav"]')).toBeVisible();
    await expect(page.getByTestId('nav-calendar')).toHaveCount(0);
    await page.goto('/more');
    await page.getByTestId('more-calendar').click();
    await expect(page).toHaveURL(/\/calendar/);
    await own.context.close();

    // Ma Hnin holds `booking.create`: Calendar is item 2 (Today, Calendar, ＋, …).
    const manager = await pageAs(browser, hnin, MOBILE);
    await manager.page.goto('/today');
    const bar = manager.page.locator('[data-slot="bottom-nav"]');
    await expect(bar.locator('li').nth(1).getByTestId('nav-calendar')).toBeVisible();
    await manager.context.close();
  });

  test('7.3 — slot reasons: a past time and a date outside the window on long-press, a free time opens the drawer; Ma Thida gets the 403 page', async ({
    browser,
  }) => {
    const own = await pageAs(browser, aung, MOBILE);
    const page = own.page;
    // Today's first row is a time that has passed.
    await page.goto(`/calendar?branch=${B3}&date=${today}`);
    await expect(columns(page)).toHaveCount(1);
    const first = slotOf(columns(page).first(), today, '00:00');
    await expect(first).toHaveAttribute('data-state', 'past');
    await longPress(page, first);
    await expect(page.getByTestId('slot-reason')).toHaveText('This time has passed');

    // A free time on his own column opens the create drawer.
    await page.goto(`/calendar?branch=${B3}&date=${tomorrow}`);
    await slotOf(columns(page).first(), tomorrow, '11:15').click();
    await expect(page.getByTestId('booking-drawer')).toBeVisible();
    expect(drawerOf(page)).toStrictEqual({
      drawer: 'booking:new',
      employee: KO_AUNG,
      startsAt: at(tomorrow, '11:15'),
    });

    // 25 days ahead is outside the 14-day window: the reason is the window's.
    await page.goto(`/calendar?branch=${B3}&date=${far}`);
    const outside = slotOf(columns(page).first(), far, '10:00');
    await expect(outside).toHaveAttribute('data-state', 'outsideWindow');
    await longPress(page, outside);
    await expect(page.getByTestId('slot-reason')).toHaveText(
      'This date is outside the allowed dates.',
    );
    await own.context.close();

    // Ma Thida holds no booking code: no entry, and the address answers with the 403 page.
    const nobody = await pageAs(browser, thida, MOBILE);
    await nobody.page.goto('/calendar');
    await expect(nobody.page.getByTestId('refused-page')).toBeVisible();
    await expect(nobody.page.getByTestId('calendar-grid')).toHaveCount(0);
    await nobody.context.close();
  });

  test('7.3 — Ko Min’s pending Paid leave is a block in his column and the reason of its slots is "On leave" (1280 × 800)', async ({
    browser,
  }) => {
    const list = await readJson(leaveTypes, await minApi.get('/api/v1/leave-types?status=1'));
    const paid = list.items.find((item) => item.name_en === 'Paid leave');
    if (paid === undefined) throw new Error('The fixture leave type Paid leave is missing');
    const requested = await minApi.post('/api/v1/leaves', {
      headers: APP_HEADERS,
      data: { leave_type_id: paid.id, start_date: tomorrow, end_date: tomorrow, day_portion: 1 },
    });
    expect(requested.status()).toBe(201);
    const leave = await readJson(leaveCreated, requested);
    try {
      const { context, page } = await pageAs(browser, hnin, DESKTOP);
      await page.goto(`/calendar?branch=${B3}&date=${tomorrow}`);
      const column = page.locator(`[data-slot="calendar-column"][data-employee="${KO_MIN}"]`);
      await expect(column.getByTestId('leave-block')).toContainText('Paid leave');
      const slot = slotOf(column, tomorrow, '12:00');
      await expect(slot).toHaveAttribute('data-state', 'onLeave');
      await slot.hover();
      await expect(slot).toHaveAttribute('title', 'On leave');
      await context.close();
    } finally {
      await minApi.post(`/api/v1/leaves/${leave.id}/cancel`, { headers: APP_HEADERS, data: {} });
    }
  });
});
