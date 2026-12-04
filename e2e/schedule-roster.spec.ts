import { randomUUID } from 'node:crypto';

import type { APIRequestContext, Page, Response } from '@playwright/test';
import { z } from 'zod';

import { expect, test } from './fixtures.js';
import { meClock, readJson } from './helpers/json.js';
import { APP_HEADERS } from './helpers/sign-in.js';
import { restartApi, sql } from './helpers/stack.js';
import { utcDateOf } from './helpers/utc-date.js';
import {
  DESKTOP,
  MOBILE,
  type Session,
  apiAs,
  pageAs,
  sessionOf,
  setLanguage,
  walkinViolations,
} from './helpers/walkin.js';

// add-schedule-roster group 6 (part B2) — *Team › Schedule* on the stack (AD-SCH-02 · AD-CAL-03 · AD-LAY-06 ·
// AD-PERM-02 · P2.SHF.03 / 05 / 07 / 08 · D-BKG-19 · owner C11 · CG-TEST-06). Elements by test id; the English
// texts checked are the time of a shift and the reason "No shift". The real clock runs (the stack has none to
// freeze): every date is built from `system.server_time` of /me, and the shifts the tests touch are put back.
// Code requests in this file: 2 (Ma Hnin and Ko Aung once each in beforeAll), verifies: 2 (≤ 8 each — e2e/README.md).

test.describe.configure({ mode: 'serial' });

const EMAIL = { hnin: 'hnin@point.test', aung: 'aung@point.test' } as const;
const B3 = '0199a3f2-0000-7000-8001-0000000000b3';
const KO_AUNG = '0199a3f2-0000-7000-8003-00000000e004';
const DAY_MS = 24 * 60 * 60 * 1000;

/** `GET /schedule/shifts`, as far as the spec reads it: the shifts of the range. */
const shiftList = z.object({ items: z.array(z.object({ id: z.string() })) });

let hnin: Session;
let aung: Session;
let hninApi: APIRequestContext;
/** The Myanmar business date of the server's clock, `YYYY-MM-DD` (D-PLT-15). */
let today: string;

const plusDays = (iso: string, days: number): string =>
  utcDateOf(new Date(new Date(`${iso}T00:00:00Z`).getTime() + days * DAY_MS));
/** ISO weekday: 1 Monday … 7 Sunday. */
const weekdayOf = (iso: string): number => ((new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
/** The first date from `from` on with ISO weekday `weekday`. */
const nextWeekday = (from: string, weekday: number): string =>
  plusDays(from, (weekday - weekdayOf(from) + 7) % 7);
const mondayOf = (iso: string): string => plusDays(iso, 1 - weekdayOf(iso));
/** `HH:mm` as the time list shows it, "3:30 PM" (D-PLT-05). */
function shownTime(time: string): string {
  const [hours = 0, minutes = 0] = time.split(':').map(Number);
  const marker = hours < 12 ? 'AM' : 'PM';
  return `${hours % 12 === 0 ? 12 : hours % 12}:${String(minutes).padStart(2, '0')} ${marker}`;
}
const rosterAddress = (date: string): string =>
  `/team/schedule?branch=${B3}&week=${mondayOf(date)}`;

test.beforeAll(async ({ playwright }) => {
  await restartApi(playwright);
  setLanguage(EMAIL.hnin, 'en');
  setLanguage(EMAIL.aung, 'en');
  hnin = await sessionOf(playwright, EMAIL.hnin);
  aung = await sessionOf(playwright, EMAIL.aung);
  hninApi = await apiAs(playwright, hnin);
  const me = await readJson(meClock, await hninApi.get('/api/v1/me'));
  // server_time is written in +06:30: its date part is the Myanmar date.
  today = me.system.server_time.slice(0, 10);
});
test.beforeEach(() => {
  walkinViolations.length = 0;
});
test.afterEach(() => {
  expect(walkinViolations, 'securitypolicyviolation events').toStrictEqual([]);
});
test.afterAll(async () => {
  await hninApi.dispose();
});

/** The time `HH:mm` of the field `testId`: press its combobox, type the shown time, press the option. */
async function chooseTime(page: Page, testId: string, time: string): Promise<void> {
  const trigger = page.getByTestId(testId);
  await trigger.click();
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  const popup = page.locator(`[id="${await trigger.getAttribute('aria-controls')}"]`);
  await popup.getByRole('combobox').fill(shownTime(time));
  await popup.getByTestId(`${testId}-${time}`).click();
}

/** The answer of the next write of the roster (P2.SHF.03 / 04 / 05 / 08): any method but GET under /schedule/. */
const shiftWrite = (page: Page): Promise<Response> =>
  page.waitForResponse(
    (res) => res.request().method() !== 'GET' && res.url().includes('/api/v1/schedule/'),
  );

/** Ko Aung's cell of `date` on the B3 roster of its week. */
const cellOf = (page: Page, date: string) => page.getByTestId(`roster-cell-E004-${date}`);

async function openRoster(page: Page, date: string): Promise<void> {
  await page.goto(rosterAddress(date));
  await expect(page.getByTestId('roster-grid')).toBeVisible();
}

test.describe('add-schedule-roster · scheduling · the roster end to end', () => {
  test('6.1 — Ma Hnin adds Ko Aung’s Sunday 10:00 AM – 4:00 PM, sees it marked after a reload; Ko Aung’s My schedule shows it; Myanmar and English (1280 × 800)', async ({
    browser,
  }) => {
    const sunday = nextWeekday(plusDays(today, 1), 7);
    const { context, page } = await pageAs(browser, hnin, DESKTOP);
    await openRoster(page, sunday);
    // Ko Aung has no Sunday in the fixture pattern: the cell offers "Add shift".
    await expect(cellOf(page, sunday).locator('[data-testid^="roster-shift-"]')).toHaveCount(0);
    await page.getByTestId(`roster-add-E004-${sunday}`).click();
    await expect(page.getByTestId('shift-dialog')).toBeVisible();
    await chooseTime(page, 'shift-start', '10:00');
    await chooseTime(page, 'shift-end', '16:00');
    const created = shiftWrite(page);
    await page.getByTestId('shift-save').click();
    expect((await created).status()).toBe(201);

    await page.reload();
    await expect(page.getByTestId('roster-grid')).toBeVisible();
    const chip = cellOf(page, sunday).locator('[data-testid^="roster-shift-"]');
    await expect(chip).toContainText(`${shownTime('10:00')} – ${shownTime('16:00')}`);
    await expect(cellOf(page, sunday).locator('[data-testid^="roster-manual-"]')).toBeVisible();

    // Ko Aung's own page lists the shift under the date.
    const own = await pageAs(browser, aung, DESKTOP);
    await own.page.goto('/me/schedule');
    await expect(own.page.getByTestId(`my-schedule-day-${sunday}`)).toContainText(
      `${shownTime('10:00')} – ${shownTime('16:00')}`,
    );
    await own.context.close();

    // The same cell in Myanmar: the marked chip is there (by test id — the texts are the language files').
    setLanguage(EMAIL.hnin, 'my');
    const burmese = await pageAs(browser, hnin, DESKTOP);
    await openRoster(burmese.page, sunday);
    await expect(burmese.page.getByTestId(`roster-cell-E004-${sunday}`)).toBeVisible();
    await expect(
      burmese.page
        .getByTestId(`roster-cell-E004-${sunday}`)
        .locator('[data-testid^="roster-manual-"]'),
    ).toBeVisible();
    await burmese.context.close();
    setLanguage(EMAIL.hnin, 'en');

    // Put the week back: the Sunday shift is removed again.
    await chip.click();
    const removed = shiftWrite(page);
    await page.getByTestId('shift-remove').click();
    expect((await removed).status()).toBe(200);
    await expect(cellOf(page, sunday).locator('[data-testid^="roster-shift-"]')).toHaveCount(0);
    await context.close();
  });

  test('6.2 — Ma Hnin removes Ko Aung’s Friday: the warning and the panel item "No shift"; "Use the pattern" brings the Friday back and the item goes (1280 × 800)', async ({
    browser,
  }) => {
    const friday = nextWeekday(plusDays(today, 2), 5);
    const bookingId = randomUUID();
    const { context, page } = await pageAs(browser, hnin, DESKTOP);
    await openRoster(page, friday);

    // The fixture seeds patterns, not shifts: "Generate" (P2.SHF.06, a queued job) writes Ko Aung's from his
    // Monday … Saturday pattern, and the roster read shows his Friday once the job ran.
    const queued = await hninApi.post('/api/v1/schedule/generate', {
      headers: APP_HEADERS,
      data: { branch_id: B3, employee_id: KO_AUNG },
    });
    expect(queued.status()).toBe(202);
    await expect
      .poll(
        async () => {
          const read = await hninApi.get(
            `/api/v1/schedule/shifts?branch_id=${B3}&employee_id=${KO_AUNG}&from=${friday}&to=${friday}`,
          );
          return (await readJson(shiftList, read)).items.length;
        },
        { timeout: 60_000, intervals: [1000, 2000, 3000] },
      )
      .toBe(1);
    await page.reload();
    await expect(page.getByTestId('roster-grid')).toBeVisible();
    const shiftChip = cellOf(page, friday).locator('[data-testid^="roster-shift-"]');
    await expect(shiftChip).toHaveCount(1);

    // A test-builder booking of Ko Aung at Point 3.0 on that Friday, 4:00 PM – 4:30 PM, inside his shift.
    sql(
      `INSERT INTO bookings (id, branch_id, customer_id, customer_name, booked_employee_id, channel,
         created_by_user_id, starts_at, ends_at, block_starts_at, block_ends_at, business_date, status,
         manage_token_hash)
       VALUES ('${bookingId}', '${B3}', (SELECT id FROM customers ORDER BY id LIMIT 1), 'Roster e2e',
         '${KO_AUNG}', 2, (SELECT id FROM users WHERE email = '${EMAIL.hnin}'),
         '${friday}T16:00:00+06:30', '${friday}T16:30:00+06:30', '${friday}T16:00:00+06:30',
         '${friday}T16:30:00+06:30', '${friday}', 1, 'e2e-roster-${bookingId}');`,
    );
    try {
      await page.reload();
      await expect(page.getByTestId('roster-grid')).toBeVisible();
      await expect(page.getByTestId(`conflict-${bookingId}`)).toHaveCount(0);

      await shiftChip.click();
      const removed = shiftWrite(page);
      await page.getByTestId('shift-remove').click();
      expect((await removed).status()).toBe(200);
      // The answer's warning, then the panel item for the booking the removal left without a shift.
      await expect(page.getByTestId('pattern-warning-bookings')).toBeVisible();
      await expect(page.getByTestId(`conflict-${bookingId}`)).toBeVisible();
      await expect(page.getByTestId(`conflict-reason-${bookingId}-no_shift`)).toContainText(
        'No shift',
      );

      await page.getByTestId(`roster-add-E004-${friday}`).click();
      const restored = shiftWrite(page);
      await page.getByTestId('shift-use-pattern').click();
      expect((await restored).status()).toBe(200);
      await expect(shiftChip).toHaveCount(1);
      await expect(page.getByTestId(`conflict-${bookingId}`)).toHaveCount(0);
    } finally {
      // hard-delete: CG-TEST-09 — the one booking this test inserted above, no other writer in this spec
      sql(`DELETE FROM bookings WHERE id = '${bookingId}';`);
    }
    await context.close();
  });

  test('6.3 — Ma Hnin’s own cell of today has no edit control; at 360 × 800 the grid scrolls inside its card with the names visible', async ({
    browser,
  }) => {
    const desktop = await pageAs(browser, hnin, DESKTOP);
    await desktop.page.goto(rosterAddress(today));
    await expect(desktop.page.getByTestId('roster-grid')).toBeVisible();
    // Nobody changes their own shifts for today or a past day (owner C11): no button in her cell of today.
    const own = desktop.page.getByTestId(`roster-cell-E002-${today}`);
    await expect(own).toBeVisible();
    await expect(own.getByRole('button')).toHaveCount(0);
    await desktop.context.close();

    const phone = await pageAs(browser, hnin, MOBILE);
    await phone.page.goto(rosterAddress(today));
    await expect(phone.page.getByTestId('roster-grid')).toBeVisible();
    const scroll = phone.page.getByTestId('roster-scroll');
    const sizes = await scroll.evaluate((element) => ({
      scrollWidth: element.scrollWidth,
      clientWidth: element.clientWidth,
    }));
    expect(sizes.scrollWidth).toBeGreaterThan(sizes.clientWidth);
    const overflow = await phone.page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    for (const code of ['E002', 'E004', 'E008']) {
      const name = phone.page.getByTestId(`roster-name-${code}`);
      await expect(name).toBeVisible();
      const box = await name.boundingBox();
      expect(box).not.toBeNull();
      expect((box?.x ?? -1) >= 0 && (box?.x ?? 0) + (box?.width ?? 0) <= MOBILE.width).toBe(true);
    }
    await phone.context.close();
  });
});
