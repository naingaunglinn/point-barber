import { AxeBuilder } from '@axe-core/playwright';
import type { Page } from '@playwright/test';

import { expect, test } from './fixtures.js';
import { restartApi, sql } from './helpers/stack.js';
import {
  DESKTOP,
  MOBILE,
  type Session,
  pageAs,
  sessionOf,
  setLanguage,
  walkinViolations,
} from './helpers/walkin.js';

// add-employee-management task 14.4 — Team › Employees end to end on the stack (AD-NAV-02 · AD-EMP-01 · AD-EMP-02 ·
// AD-PERM-02 · AD-STATE-04 · P1.EMP.01 · P1.EMP.03 · P1.EMP.04 · CG-TEST-06): Ma Hnin (seed Manager) opens Ko Aung
// from the list — two tabs, the name as text, the rating saved as 4.5 — a Barber opening `/employees` sees the 403
// page, and axe finds nothing on the list, the Profile form and the new-employee form at 360 px. Elements by test id or role, never
// by text. Code requests in this file: 3 (U Kyaw Zin, Ma Hnin, Ko Aung), verifies: 3 (≤ 8 each — e2e/README.md).

test.describe.configure({ mode: 'serial' });

const EMAIL = {
  kyawZin: 'kyawzin@point.test',
  hnin: 'hnin@point.test',
  aung: 'aung@point.test',
} as const;
const WCAG_21_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

let admin: Session;
let hnin: Session;
let aung: Session;

test.beforeAll(async ({ playwright }) => {
  await restartApi(playwright);
  setLanguage(EMAIL.kyawZin, 'en');
  setLanguage(EMAIL.hnin, 'en');
  setLanguage(EMAIL.aung, 'en');
  // Ko Aung starts with no website rating, whatever an earlier run saved.
  sql(`UPDATE employees SET public_rating = NULL WHERE employee_code = 'E004';`);
  admin = await sessionOf(playwright, EMAIL.kyawZin);
  hnin = await sessionOf(playwright, EMAIL.hnin);
  aung = await sessionOf(playwright, EMAIL.aung);
});
test.beforeEach(() => {
  walkinViolations.length = 0;
});
test.afterEach(() => {
  expect(walkinViolations, 'securitypolicyviolation events').toStrictEqual([]);
});

async function axeViolations(page: Page): Promise<string[]> {
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG_21_AA).analyze();
  return violations.map(
    ({ id, nodes }) => `${id}: ${nodes.map(({ target }) => target.join(' ')).join(' | ')}`,
  );
}

test.describe('add-employee-management · organization · Team › Employees end to end', () => {
  test('14.4 — Ma Hnin opens Ko Aung: four tabs, the name as text, the rating saved as 4.5 (1280 × 800)', async ({
    browser,
  }) => {
    const { context, page } = await pageAs(browser, hnin, DESKTOP);
    await page.goto('/employees');
    await expect(page.getByTestId('employee-list')).toBeVisible();
    await expect(page.getByTestId('employee-new')).toHaveCount(0);
    await page.getByTestId('employee-row-E004').click();
    await expect(page).toHaveURL(/\/employees\/[0-9a-f-]{36}$/);
    await expect(page.getByTestId('employee-header')).toContainText('E004');
    // Profile, Branches and — she holds `eligibility.*` and `schedule.*` for B3, Ko Aung's branch — the Services tab
    // of add-service-eligibility and the Schedule tab of add-schedule-patterns.
    await expect(page.getByRole('tab')).toHaveCount(4);
    await expect(page.getByTestId('employee-tab-profile')).toBeVisible();
    await expect(page.getByTestId('employee-tab-branches')).toBeVisible();
    await expect(page.getByTestId('employee-tab-services')).toBeVisible();
    await expect(page.getByTestId('employee-tab-schedule')).toBeVisible();
    await expect(page.getByTestId('employee-tab-access')).toHaveCount(0);

    // The name is text, not an input; the rating is the one control she may change.
    await expect(page.getByTestId('employee-profile-text')).toContainText('Ko Aung');
    await expect(page.getByTestId('employee-field-name')).toHaveCount(0);
    const rating = page.getByRole('combobox', { name: 'Point rating' });
    await expect(rating).toHaveText('Not shown');
    await rating.click();
    await page.getByRole('option', { name: '4.5' }).click();
    const saved = page.waitForResponse(
      (res) => res.request().method() === 'PATCH' && res.url().includes('/api/v1/employees/'),
    );
    await page.getByTestId('employee-save').click();
    expect((await saved).status()).toBe(200);
    await expect(rating).toHaveText('4.5');
    await context.close();
  });

  test('14.4 — a Barber opening /employees sees the 403 page with a link Home (360 × 800)', async ({
    browser,
  }) => {
    const { context, page } = await pageAs(browser, aung, MOBILE);
    await page.goto('/employees');
    await expect(page.getByTestId('refused-page')).toBeVisible();
    await expect(page.getByTestId('refused-page').getByRole('link')).toBeVisible();
    await expect(page.getByTestId('employee-list')).toHaveCount(0);
    await context.close();
  });

  test('14.4 — axe finds nothing on the list and on the Profile form at 360 × 800', async ({
    browser,
  }) => {
    const { context, page } = await pageAs(browser, hnin, MOBILE);
    await page.goto('/employees');
    await expect(page.getByTestId('employee-row-E004')).toBeVisible();
    expect(await axeViolations(page)).toStrictEqual([]);
    await page.getByTestId('employee-row-E004').click();
    await expect(page.getByTestId('employee-profile-form')).toBeVisible();
    expect(await axeViolations(page)).toStrictEqual([]);
    await context.close();
  });

  test('14.4 — axe finds nothing on the new-employee form at 360 × 800, empty and with its required messages', async ({
    browser,
  }) => {
    const { context, page } = await pageAs(browser, admin, MOBILE);
    await page.goto('/employees/new');
    await expect(page.getByTestId('employee-form')).toBeVisible();
    // The branches are loaded: the check boxes are there before the form is judged.
    await expect(page.getByTestId('employee-branch-B3')).toBeVisible();
    expect(await axeViolations(page)).toStrictEqual([]);
    // An empty Save shows the messages under the fields; they are part of the form's accessibility too.
    await page.getByTestId('employee-save').click();
    await expect(page.getByTestId('employee-field-email').getByRole('textbox')).toHaveAttribute(
      'aria-invalid',
      'true',
    );
    expect(await axeViolations(page)).toStrictEqual([]);
    await context.close();
  });
});
