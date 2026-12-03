import type { Locator, Page } from '@playwright/test';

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

// add-leave-types group 4 (part B2) — Settings › Leave types end to end on the stack (P2.LVT.01 – 04 ·
// AD-SET-04 · AD-NAV-02 · AD-PERM-02 · AD-STATE-04 · CG-TEST-06). Elements by test id or role, never by text;
// a row is found by the name it shows, in English.
// Code requests in this file: 3 (U Kyaw Zin, Ma Hnin, Ko Aung), verifies: 3 (≤ 8 each — e2e/README.md).

test.describe.configure({ mode: 'serial' });

const EMAIL = {
  kyawZin: 'kyawzin@point.test',
  hnin: 'hnin@point.test',
  aung: 'aung@point.test',
} as const;

let admin: Session;
let hnin: Session;
let aung: Session;

test.beforeAll(async ({ playwright }) => {
  await restartApi(playwright);
  // Training is made by the test and archived by it; a run that stopped half way left an active one, which
  // the next create would refuse as taken. Archived, never deleted (D-DAT-05).
  sql(
    `UPDATE leave_types SET archived_at = now() WHERE name_en = 'Training' AND archived_at IS NULL;`,
  );
  setLanguage(EMAIL.kyawZin, 'en');
  setLanguage(EMAIL.hnin, 'en');
  setLanguage(EMAIL.aung, 'en');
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

/** The row of a type in the list, found by the exact name it shows ("Paid leave" is not "Unpaid leave"). */
const rowNamed = (page: Page, name: string): Locator =>
  page.locator('[data-testid^="leave-type-row-"]', {
    hasText: new RegExp(`^${name}$`),
  });

/** The list item of the reorder list that holds a type. */
const itemNamed = (page: Page, name: string): Locator =>
  page.getByTestId('leave-types-order').getByRole('listitem').filter({ hasText: name });

const saved = (page: Page, method: 'POST' | 'PATCH', status: number) =>
  page.waitForResponse(
    (res) =>
      res.request().method() === method &&
      /\/api\/v1\/leave-types(\/[0-9a-f-]{36})?$/.test(res.url()) &&
      res.status() === status,
  );

test.describe('add-leave-types · scheduling · Settings › Leave types end to end', () => {
  test('4.1 — U Kyaw Zin creates Training, moves it to the top, switches Sick leave off and on, archives Training and finds it under Archived (1280 × 800)', async ({
    browser,
  }) => {
    const { context, page } = await pageAs(browser, admin, DESKTOP);
    await page.goto('/settings/leave-types');
    await expect(page.getByTestId('leave-types-list')).toBeVisible();
    await expect(rowNamed(page, 'Paid leave')).toBeVisible();

    // Create: Training, paid — it is placed last (LT1).
    await page.getByTestId('leave-type-new').click();
    await expect(page.getByTestId('leave-type-form')).toBeVisible();
    await page.getByTestId('leave-type-name-mm').fill('သင်တန်းခွင့်');
    await page.getByTestId('leave-type-name-en').fill('Training');
    await page.getByTestId('leave-type-paid').check();
    const created = saved(page, 'POST', 201);
    await page.getByTestId('leave-type-save').click();
    await created;
    await expect(page.getByTestId('leave-type-form')).toHaveCount(0);
    await expect(rowNamed(page, 'Training')).toBeVisible();
    await expect(page.getByTestId('leave-types-order').getByRole('listitem').last()).toContainText(
      'Training',
    );

    // Move it to the top (three places) and save the order: one PATCH per moved row (LT2).
    for (let step = 0; step < 3; step += 1)
      await itemNamed(page, 'Training').getByRole('button', { name: 'Move up' }).click();
    await expect(page.getByTestId('leave-types-order').getByRole('listitem').first()).toContainText(
      'Training',
    );
    const reordered = saved(page, 'PATCH', 200);
    await page.getByRole('button', { name: 'Save order' }).click();
    await reordered;
    await expect(page.getByRole('button', { name: 'Save order' })).toHaveCount(0);
    await page.reload();
    await expect(page.getByTestId('leave-types-order').getByRole('listitem').first()).toContainText(
      'Training',
    );

    // Sick leave off: an Inactive type leaves the default (Active) list and shows under the Inactive chip.
    await rowNamed(page, 'Sick leave').click();
    await page.getByTestId('leave-type-inactive').check();
    const off = saved(page, 'PATCH', 200);
    await page.getByTestId('leave-type-save').click();
    await off;
    await expect(page.getByTestId('leave-type-form')).toHaveCount(0);
    await expect(rowNamed(page, 'Sick leave')).toHaveCount(0);
    await page.locator('[data-slot="status-chips"] button').nth(1).click();
    await expect(rowNamed(page, 'Sick leave')).toBeVisible();

    // Sick leave on again.
    await rowNamed(page, 'Sick leave').click();
    await page.getByTestId('leave-type-active').check();
    const on = saved(page, 'PATCH', 200);
    await page.getByTestId('leave-type-save').click();
    await on;
    await expect(page.getByTestId('leave-type-form')).toHaveCount(0);
    await page.reload();
    await expect(rowNamed(page, 'Sick leave')).toBeVisible();

    // Archive Training: confirmed first, then gone from the list and listed under Archived.
    await rowNamed(page, 'Training').click();
    await page.getByTestId('leave-type-archive').click();
    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toBeVisible();
    const archivedResponse = page.waitForResponse(
      (res) => res.request().method() === 'POST' && res.url().endsWith('/archive'),
    );
    // The footer: the cancel button, then the confirm button, last (AD-CONF-01).
    await dialog.getByRole('button').last().click();
    expect((await archivedResponse).status()).toBe(200);
    await expect(rowNamed(page, 'Training')).toHaveCount(0);
    await page.getByTestId('leave-types-archived').click();
    const archived = page.getByTestId('leave-types-archived-list');
    await expect(archived).toBeVisible();
    await expect(archived).toContainText('Training');
    // An archived type has no drag handle: only the three live types do.
    await expect(page.getByTestId('reorder-handle')).toHaveCount(3);
    await context.close();
  });

  test("4.2 — Ma Hnin's More has no Leave types and Ko Aung gets the forbidden page at /settings/leave-types (360 × 800)", async ({
    browser,
  }) => {
    const manager = await pageAs(browser, hnin, MOBILE);
    await manager.page.goto('/more');
    await expect(manager.page.getByTestId('more')).toBeVisible();
    await expect(manager.page.getByTestId('more-settings-leaveTypes')).toHaveCount(0);
    await manager.page.goto('/settings/leave-types');
    await expect(manager.page.getByTestId('refused-page')).toBeVisible();
    await manager.context.close();

    const barber = await pageAs(browser, aung, MOBILE);
    await barber.page.goto('/more');
    await expect(barber.page.getByTestId('more')).toBeVisible();
    await expect(barber.page.getByTestId('more-settings-leaveTypes')).toHaveCount(0);
    await barber.page.goto('/settings/leave-types');
    await expect(barber.page.getByTestId('refused-page')).toBeVisible();
    await expect(barber.page.getByTestId('leave-types-list')).toHaveCount(0);
    await barber.context.close();
  });
});
