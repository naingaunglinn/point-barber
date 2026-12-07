import type { Page } from '@playwright/test';

import { expect, test } from './fixtures.js';
import { restartApi } from './helpers/stack.js';
import {
  DESKTOP,
  type Session,
  pageAs,
  sessionOf,
  setLanguage,
  walkinViolations,
} from './helpers/walkin.js';

// add-schedule-patterns task 8.4 (part B3) — the Schedule tab of the employee page on the stack (AD-EMP-02 ·
// AD-SCH-01 · AD-PERM-02 · P2.PAT.01 / 02 · CG-TEST-06): Ma Hnin (Manager of B3) opens Ko Aung's employee page,
// the Schedule tab shows his six days, and she saves a change. Elements by test id; the one English text checked
// is the AD-SCH-01 sentence. The fixture Monday of Ko Aung is Point 3.0, 9:00 AM – 9:00 PM: the test moves its
// end to 8:00 PM, saves from tomorrow, then puts 9:00 PM back and saves again, so the week of the later specs
// is as the fixture has it (a save replaces the set it starts in — spec "A save replaces the set it starts in").
// Code requests in this file: 1 (Ma Hnin once, in beforeAll), verifies: 1 (≤ 8 each — e2e/README.md).

const HNIN = 'hnin@point.test';
const KO_AUNG = '0199a3f2-0000-7000-8003-00000000e004';
const SAVED_EN =
  'Shifts for the next 14 days are updated now; you can edit single days in the roster.';

let hnin: Session;

test.beforeAll(async ({ playwright }) => {
  await restartApi(playwright);
  setLanguage(HNIN, 'en');
  hnin = await sessionOf(playwright, HNIN);
});
test.beforeEach(() => {
  walkinViolations.length = 0;
});
test.afterEach(() => {
  expect(walkinViolations, 'securitypolicyviolation events').toStrictEqual([]);
});

/** `HH:mm` as the time list shows it, "3:30 PM" (D-PLT-05). */
function shownTime(time: string): string {
  const [hours = 0, minutes = 0] = time.split(':').map(Number);
  const marker = hours < 12 ? 'AM' : 'PM';
  return `${hours % 12 === 0 ? 12 : hours % 12}:${String(minutes).padStart(2, '0')} ${marker}`;
}

/** The time `HH:mm` of the field `testId`: press its combobox, type the shown time, press the option. */
async function chooseTime(page: Page, testId: string, time: string): Promise<void> {
  const trigger = page.getByTestId(testId);
  await trigger.click();
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  const popup = page.locator(`[id="${await trigger.getAttribute('aria-controls')}"]`);
  await popup.getByRole('combobox').fill(shownTime(time));
  await popup.getByTestId(`${testId}-${time}`).click();
}

const patternSave = (page: Page) =>
  page.waitForResponse(
    (res) => res.request().method() === 'PUT' && /\/schedule-pattern$/.test(res.url()),
  );

test.describe('add-schedule-patterns · scheduling · the Schedule tab of the employee page', () => {
  test('8.4 — Ma Hnin opens Ko Aung’s page, the Schedule tab shows his six days and saves a change (1280 × 800)', async ({
    browser,
  }) => {
    const { context, page } = await pageAs(browser, hnin, DESKTOP);
    await page.goto(`/employees/${KO_AUNG}`);
    await page.getByTestId('employee-tab-schedule').click();
    await expect(page.getByTestId('employee-schedule-tab')).toBeVisible();
    await expect(page.getByTestId('pattern-editor')).toBeVisible();
    // The employee is fixed by the page: no branch or employee choice. Monday … Saturday have a segment, Sunday none.
    await expect(page.getByTestId('pattern-employee')).toHaveCount(0);
    for (const day of [1, 2, 3, 4, 5, 6]) {
      await expect(page.getByTestId(`pattern-segment-${String(day)}-0`)).toBeVisible();
    }
    await expect(page.getByTestId('pattern-segment-7-0')).toHaveCount(0);

    // Monday's end moves from 9:00 PM to 8:00 PM and is saved from tomorrow (the editor's default "From").
    await chooseTime(page, 'pattern-segment-1-0-end', '20:00');
    const first = patternSave(page);
    await page.getByTestId('pattern-save').click();
    expect((await first).status()).toBe(200);
    await expect(page.getByText(SAVED_EN)).toBeVisible();
    await expect(page.getByTestId('pattern-segment-1-0-end')).toContainText(shownTime('20:00'));

    // The fixture week is put back.
    await chooseTime(page, 'pattern-segment-1-0-end', '21:00');
    const second = patternSave(page);
    await page.getByTestId('pattern-save').click();
    expect((await second).status()).toBe(200);
    await expect(page.getByTestId('pattern-segment-1-0-end')).toContainText(shownTime('21:00'));
    await context.close();
  });
});
