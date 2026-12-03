import type { APIRequestContext, Page } from '@playwright/test';
import { z } from 'zod';

import { expect, test } from './fixtures.js';
import { readJson, meClock } from './helpers/json.js';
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

// add-schedule-patterns group 8 (part B2) — Team › Schedule › Weekly pattern and My schedule end to end on the
// stack (AD-SCH-01 · AD-NAV-02 · AD-PERM-02 · AD-FORM-04 · AD-LAY-06 · D-SCH-02 · P2.PAT.02 · P2.SHF.02 ·
// owner C11 · CG-TEST-06). Elements by test id or role, never by text; the English texts checked are the
// AD-SCH-01 sentence of task 8.1, the gap message of 8.2 and the `self_action` message of 8.3.
// Code requests in this file: 4 (Ma Hnin and U Kyaw Zin once each in beforeAll, Ma Thida, Ko Aung), verifies: 4 (≤ 8 each — e2e/README.md).
// The real clock runs (the stack has no clock to freeze): every date is built from `system.server_time` of /me.

test.describe.configure({ mode: 'serial' });

const EMAIL = {
  kyawZin: 'kyawzin@point.test',
  hnin: 'hnin@point.test',
  aung: 'aung@point.test',
  thida: 'thida@point.test',
} as const;

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const DAY_MS = 24 * 60 * 60 * 1000;

/** `GET …/schedule-pattern`, as far as the spec reads it: the set's start and the weekdays that have segments. */
const patternRead = z.object({
  effective_from: z.string().nullable(),
  days: z.array(z.object({ day_of_week: z.number() })),
});

const SAVED_EN =
  'Shifts for the next 14 days are updated now; you can edit single days in the roster.';

let hnin: Session;
let admin: Session;
let hninApi: APIRequestContext;
/** The Myanmar business date of the server's clock, `YYYY-MM-DD` (D-PLT-15). */
let today: string;

const plusDays = (iso: string, days: number): string =>
  utcDateOf(new Date(new Date(`${iso}T00:00:00Z`).getTime() + days * DAY_MS));
/** ISO weekday: 1 Monday … 7 Sunday. */
const weekdayOf = (iso: string): number => ((new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
/** How the date field takes a date: `07/Dec/2026`. */
function typedDate(iso: string): string {
  const [y, m, d] = iso.split('-');
  const month = MONTHS[Number(m) - 1] ?? '';
  return `${d}/${month.charAt(0)}${month.slice(1).toLowerCase()}/${y}`;
}
/** `HH:mm` as the time list shows it, "3:30 PM" (D-PLT-05). */
function shownTime(time: string): string {
  const [hours = 0, minutes = 0] = time.split(':').map(Number);
  const marker = hours < 12 ? 'AM' : 'PM';
  return `${hours % 12 === 0 ? 12 : hours % 12}:${String(minutes).padStart(2, '0')} ${marker}`;
}

test.beforeAll(async ({ playwright }) => {
  await restartApi(playwright);
  // Ma Thida has no pattern in the fixture; an earlier run left one (and its shifts). Archived, never deleted
  // (D-DAT-05): the rows stay for their history and the run starts from an empty week.
  sql(
    `UPDATE schedule_patterns SET archived_at = now() WHERE archived_at IS NULL AND employee_id IN
       (SELECT e.id FROM employees e JOIN users u ON u.id = e.user_id WHERE u.email = '${EMAIL.thida}');
     UPDATE schedule_shifts SET archived_at = now() WHERE archived_at IS NULL AND employee_id IN
       (SELECT e.id FROM employees e JOIN users u ON u.id = e.user_id WHERE u.email = '${EMAIL.thida}');`,
  );
  setLanguage(EMAIL.hnin, 'en');
  setLanguage(EMAIL.kyawZin, 'en');
  setLanguage(EMAIL.aung, 'my');
  setLanguage(EMAIL.thida, 'my');
  hnin = await sessionOf(playwright, EMAIL.hnin);
  admin = await sessionOf(playwright, EMAIL.kyawZin);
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

/** Opens the editor of one employee: the branch, then the employee, as the header offers them. */
async function openEditor(page: Page, branch: string, employee: string): Promise<void> {
  await page.goto('/team/schedule/pattern');
  await expect(page.getByTestId('pattern-screen')).toBeVisible();
  await page.getByTestId(`pattern-branch-${branch}`).check();
  await page.getByTestId(`pattern-employee-${employee}`).check();
  await expect(page.getByTestId('pattern-editor')).toBeVisible();
}

const patternSave = (page: Page) =>
  page.waitForResponse(
    (res) => res.request().method() === 'PUT' && /\/schedule-pattern$/.test(res.url()),
  );

test.describe('add-schedule-patterns · scheduling · weekly pattern end to end', () => {
  test('8.1 — Ma Hnin sets Ma Thida Monday … Saturday 10:00 AM – 8:00 PM at Point 3.0 from tomorrow; Ma Thida sees her shifts under My schedule (1280 × 800)', async ({
    browser,
    playwright,
  }) => {
    const { context, page } = await pageAs(browser, hnin, DESKTOP);
    await openEditor(page, 'B3', 'E008');
    // A new employee has no pattern (owner PT1): every weekday is a day off, "From" opens on tomorrow (PT3).
    await expect(page.getByTestId('pattern-from').getByRole('textbox')).toHaveValue(
      typedDate(plusDays(today, 1)),
    );
    for (const day of [1, 2, 3, 4, 5, 6]) {
      await page.getByTestId(`pattern-add-${String(day)}`).click();
      const segment = `pattern-segment-${String(day)}-0`;
      await page.getByTestId(segment).getByTestId('pattern-branch-option-B3').check();
      await chooseTime(page, `${segment}-start`, '10:00');
      await chooseTime(page, `${segment}-end`, '20:00');
    }
    await expect(page.getByTestId('pattern-day-7').getByTestId('pattern-add-7')).toBeVisible();

    const saved = patternSave(page);
    await page.getByTestId('pattern-save').click();
    expect((await saved).status()).toBe(200);
    await expect(page.getByText(SAVED_EN)).toBeVisible();
    await expect(page.getByTestId('pattern-alert')).toHaveCount(0);
    await context.close();

    // Ma Thida signs in for the first time: her shifts start tomorrow (the first Monday … Saturday from it).
    const thida = await sessionOf(playwright, EMAIL.thida);
    const own = await pageAs(browser, thida, DESKTOP);
    await own.page.goto('/me/schedule');
    await expect(own.page.getByTestId('my-schedule-list')).toBeVisible();
    let first = plusDays(today, 1);
    if (weekdayOf(first) === 7) first = plusDays(first, 1);
    await expect(own.page.getByTestId(`my-schedule-day-${today}`)).toBeVisible();
    await expect(own.page.getByTestId(`my-day-off-${today}`)).toBeVisible();
    const shifts = own.page
      .getByTestId(`my-schedule-day-${first}`)
      .locator('[data-testid^="my-shift-"]');
    await expect(shifts).toHaveCount(1);
    await expect(shifts).toContainText(shownTime('10:00'));
    await expect(shifts).toContainText(shownTime('20:00'));
    await own.context.close();
  });

  test("8.1 — Ma Thida's week as Ma Hnin reads it again: the set scheduled from tomorrow, the six days kept (1280 × 800)", async ({
    browser,
  }) => {
    const tomorrow = plusDays(today, 1);
    const { context, page } = await pageAs(browser, hnin, DESKTOP);
    await openEditor(page, 'B3', 'E008');
    // The set starts tomorrow, so it is not effective today (P2.PAT.01 · PT1): the editor, which asks for today,
    // opens on an empty week with no alert. The History switch lists the set under its date.
    await expect(page.getByTestId('pattern-alert')).toHaveCount(0);
    await expect(page.getByTestId('pattern-segment-1-0')).toHaveCount(0);
    await page.getByTestId('pattern-history-switch').click();
    const history = page.getByTestId('pattern-history').getByRole('listitem');
    await expect(history).toHaveCount(1);
    await expect(history).toContainText(typedDate(tomorrow));
    await context.close();

    // The week itself, as the same person reads it for the day it starts: Monday … Saturday, no Sunday.
    const employeeId = sql(
      `SELECT e.id FROM employees e JOIN users u ON u.id = e.user_id WHERE u.email = '${EMAIL.thida}';`,
    ).trim();
    const read = await hninApi.get(
      `/api/v1/employees/${employeeId}/schedule-pattern?as_of=${tomorrow}`,
    );
    expect(read.status()).toBe(200);
    const set = await readJson(patternRead, read);
    expect(set.effective_from).toBe(tomorrow);
    expect(set.days.map((day) => day.day_of_week)).toStrictEqual([1, 2, 3, 4, 5, 6]);
  });

  test('8.2 — U Kyaw Zin gets the gap message for Point 1.0 until 1:00 PM and Point 3.0 from 1:30 PM (1280 × 800)', async ({
    browser,
  }) => {
    const { context, page } = await pageAs(browser, admin, DESKTOP);
    await openEditor(page, 'B1', 'E001');
    // The fixture Monday: Point 1.0 9:00 AM – 1:00 PM and Point 3.0 2:00 PM – 6:00 PM (60-minute gap).
    await chooseTime(page, 'pattern-segment-1-1-start', '13:30');
    const refused = patternSave(page);
    await page.getByTestId('pattern-save').click();
    expect((await refused).status()).toBe(422);
    const message = page.getByTestId('pattern-segment-1-1-error');
    await expect(message).toBeVisible();
    await expect(message).toContainText('Point 1.0 ends 1:00 PM, Point 3.0 starts 1:30 PM');
    // The form is kept: the time the person chose is still shown.
    await expect(page.getByTestId('pattern-segment-1-1-start')).toContainText(shownTime('13:30'));
    await context.close();
  });

  test('8.2 — the editor keeps every weekday row usable at 360 × 800, and Ko Aung has no Team entry', async ({
    browser,
    playwright,
  }) => {
    const phone = await pageAs(browser, admin, MOBILE);
    await phone.page.goto('/team/schedule/pattern');
    await expect(phone.page.getByTestId('pattern-screen')).toBeVisible();
    await phone.page.getByTestId('pattern-branch-B1').check();
    await phone.page.getByTestId('pattern-employee-E001').check();
    await expect(phone.page.getByTestId('pattern-editor')).toBeVisible();
    // Seven weekday rows, one under the other; the Monday segment's controls stay inside the screen.
    for (const day of [1, 2, 3, 4, 5, 6, 7]) {
      const row = phone.page.getByTestId(`pattern-day-${String(day)}`);
      await row.scrollIntoViewIfNeeded();
      await expect(row).toBeVisible();
    }
    for (const part of ['branch', 'start', 'end', 'remove']) {
      const control = phone.page.getByTestId(`pattern-segment-1-0-${part}`);
      await control.scrollIntoViewIfNeeded();
      await expect(control).toBeVisible();
      const box = await control.boundingBox();
      expect(box).not.toBeNull();
      expect((box?.x ?? -1) >= 0 && (box?.x ?? 0) + (box?.width ?? 0) <= MOBILE.width).toBe(true);
    }
    const overflow = await phone.page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    await phone.context.close();

    // Ko Aung (Barber): no Team entry in More, a My schedule entry, and the editor's page is refused.
    const aung = await pageAs(browser, await sessionOf(playwright, EMAIL.aung), MOBILE);
    await aung.page.goto('/more');
    await expect(aung.page.getByTestId('more-name')).toBeVisible();
    await expect(aung.page.getByTestId('more-team-nav')).toHaveCount(0);
    await expect(aung.page.getByTestId('more-my-schedule')).toBeVisible();
    await aung.page.goto('/team/schedule/pattern');
    await expect(aung.page.getByTestId('refused-page')).toBeVisible();
    await aung.context.close();
  });

  test('8.3 — Ma Hnin changing her own shift of today is refused with the self_action alert and the form is kept (1280 × 800)', async ({
    browser,
  }) => {
    const { context, page } = await pageAs(browser, hnin, DESKTOP);
    await openEditor(page, 'B3', 'E002');
    // Ma Hnin's fixture week is Monday … Friday 9:00 AM – 6:00 PM: an extra evening segment on today's weekday
    // adds a shift today whatever the day is (a Saturday or Sunday has no segment yet — index 0).
    const day = weekdayOf(today);
    const index = day <= 5 ? 1 : 0;
    const segment = `pattern-segment-${String(day)}-${String(index)}`;
    const from = page.getByTestId('pattern-from').getByRole('textbox');
    await from.fill(typedDate(today));
    await from.blur();
    await page.getByTestId(`pattern-add-${String(day)}`).click();
    await page.getByTestId(segment).getByTestId('pattern-branch-option-B3').check();
    await chooseTime(page, `${segment}-start`, '19:00');
    await chooseTime(page, `${segment}-end`, '20:00');

    const refused = patternSave(page);
    await page.getByTestId('pattern-save').click();
    expect((await refused).status()).toBe(422);
    const alert = page.getByTestId('pattern-alert');
    await expect(alert).toBeVisible();
    // The shared `error.self_action` text, as the owner approved it on 03/Dec/2026 (#229) — it replaced the
    // schedule-patterns design's "own shifts for today" wording for every module that refuses the caller's own record.
    await expect(alert).toContainText("You can't change your own record.");
    // Nothing was saved and the form is kept: the new segment is still there.
    await expect(page.getByTestId(segment)).toBeVisible();
    await expect(page.getByText(SAVED_EN)).toHaveCount(0);
    await context.close();
  });
});
