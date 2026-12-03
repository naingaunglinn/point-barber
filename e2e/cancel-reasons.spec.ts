import { AxeBuilder } from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';

import { expect, test } from './fixtures.js';
import { restartApi, sql } from './helpers/stack.js';
import {
  DESKTOP,
  MOBILE,
  PEOPLE,
  type Session,
  pageAs,
  sessionOf,
  setLanguage,
  walkinViolations,
} from './helpers/walkin.js';

// add-booking-cancel-reasons group 5 (tasks 5.1 and 5.2) — Settings › Cancel reasons end to end on the
// stack (AD-SET-04 · AD-NAV-02 · AD-PERM-02 · AD-QA-01 · P3.CRS.02 – 05 · D-BKG-14 · D-BKG-17): U Kyaw Zin
// (Admin, company scope) adds "Customer နေမကောင်း" / "Customer is sick", moves it above "Other", saves the
// order, switches "Barber not available" off and on and archives the new reason, in Myanmar and in English
// at 1280 × 800; the no-show row shows its lock, has no Archive and edits only its names; at 360 × 800 the
// list and the dialog fit without horizontal scrolling; Ko Aung (Barber B3) has no entry and gets the "no
// access" page. The master list is company-wide and the suite shares one database, so every flow puts back
// what it changed: the added reason ends archived, "Barber not available" ends Active, and the no-show
// names are never touched. Elements by test id or role, never by text (CG-TEST-06). Code requests in this
// file: 2, verifies: 2 (≤ 8 each — e2e/README.md).

test.describe.configure({ mode: 'serial' });

const KYAW_ZIN = 'kyawzin@point.test';
const NEW_MM = 'Customer နေမကောင်း';
const NEW_EN = 'Customer is sick';
const BARBER_OUT = 'Barber not available';
const OTHER = 'Other';
const NO_SHOW = 'Customer no-show';
const ENTRY = 'a[href="/settings/cancel-reasons"]';
const WCAG_21_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

let admin: Session;
let aung: Session;

test.beforeAll(async ({ playwright }) => {
  await restartApi(playwright);
  admin = await sessionOf(playwright, KYAW_ZIN);
  aung = await sessionOf(playwright, PEOPLE.aung);
});
test.beforeEach(() => {
  walkinViolations.length = 0;
  // A run that stopped half-way: no reason of the flow is left active, and the toggled one is Active.
  sql(
    `UPDATE booking_cancel_reasons SET archived_at = now() WHERE name_en = '${NEW_EN}' AND archived_at IS NULL;
     UPDATE booking_cancel_reasons SET status = 1 WHERE name_en = '${BARBER_OUT}';`,
  );
});
test.afterEach(() => {
  expect(walkinViolations, 'securitypolicyviolation events').toStrictEqual([]);
});

/** The id of the active reason with this English name — the list's test ids carry it. */
const idOf = (nameEn: string): string =>
  sql(
    `SELECT id FROM booking_cancel_reasons WHERE name_en = '${nameEn}' AND archived_at IS NULL;`,
  ).trim();

/** The English names of the non-archived reasons in `sort_order`, as the API lists them. */
const order = (): string[] =>
  sql(
    `SELECT name_en FROM booking_cancel_reasons WHERE archived_at IS NULL ORDER BY sort_order, id;`,
  )
    .trim()
    .split('\n');

const statusOf = (nameEn: string): string =>
  sql(`SELECT status FROM booking_cancel_reasons WHERE name_en = '${nameEn}';`).trim();

/** The row of the shared reorder list that holds a reason. */
const rowOf = (page: Page, id: string): Locator =>
  page
    .getByTestId('cancel-reasons-order')
    .locator('li')
    .filter({
      has: page.getByTestId(`cancel-reason-row-${id}`),
    });

/** "Save order" — the one button of the list outside its rows. */
const saveOrderButton = (page: Page): Locator =>
  page.getByTestId('cancel-reasons-order').locator(':scope > div > button');

/** No horizontal page scroll (AD-LAY-03 · AD-QA-01). */
async function expectNoSideScroll(page: Page): Promise<void> {
  const width = await page.evaluate(() => ({
    page: document.documentElement.scrollWidth,
    window: window.innerWidth,
  }));
  expect(width.page).toBeLessThanOrEqual(width.window);
}

/**
 * Waits until the open dialog has stopped animating. The dialog fades in over 200 ms (`--motion-overlay`); while
 * its opacity is below 1, axe blends the muted hint text with what is behind it and reports a contrast it does
 * not have once the dialog is open (`--muted-foreground` is 4.74 : 1 on `--background`).
 */
async function dialogSettled(page: Page): Promise<void> {
  await page.getByRole('dialog').evaluate(async (dialog) => {
    await Promise.all(
      dialog.getAnimations({ subtree: true }).map((animation) => animation.finished),
    );
  });
}

async function axeViolations(page: Page, include?: string): Promise<string[]> {
  const builder = new AxeBuilder({ page }).withTags(WCAG_21_AA);
  const { violations } = await (
    include === undefined ? builder : builder.include(include)
  ).analyze();
  return violations.map(
    ({ id, nodes }) => `${id}: ${nodes.map(({ target }) => target.join(' ')).join(' | ')}`,
  );
}

/** Saves the open dialog and waits for the answer of the write it sends. */
async function saveDialog(page: Page, method: 'POST' | 'PATCH', status: number): Promise<void> {
  const answered = page.waitForResponse(
    (res) =>
      res.request().method() === method && res.url().includes('/api/v1/booking-cancel-reasons'),
  );
  await page.getByTestId('cancel-reason-save').click();
  expect((await answered).status()).toBe(status);
  await expect(page.getByTestId('cancel-reason-form')).toBeHidden();
}

test.describe('5.1 U Kyaw Zin adds, orders, switches and archives a cancel reason (1280 × 800)', () => {
  for (const language of ['my', 'en'] as const) {
    test(`${language.toUpperCase()} — add "${NEW_EN}", move it above "${OTHER}", save the order, switch "${BARBER_OUT}" off and on, archive the new reason`, async ({
      browser,
    }) => {
      setLanguage(KYAW_ZIN, language);
      const { context, page } = await pageAs(browser, admin, DESKTOP);
      try {
        await page.goto('/settings/cancel-reasons');
        await expect(page.getByTestId('cancel-reasons-list')).toBeVisible();
        await expect(page.getByTestId('cancel-reasons-order')).toBeVisible();
        // The seed rows are there, the no-show row among them; Save order only appears after a change.
        await expect(saveOrderButton(page)).toHaveCount(0);

        // Add — the new reason lands last.
        await page.getByTestId('cancel-reason-new').click();
        await page.getByTestId('cancel-reason-name-mm').fill(NEW_MM);
        await page.getByTestId('cancel-reason-name-en').fill(NEW_EN);
        await saveDialog(page, 'POST', 201);
        const added = idOf(NEW_EN);
        await expect(page.getByTestId(`cancel-reason-row-${added}`)).toBeVisible();
        expect(order().at(-1)).toBe(NEW_EN);

        // Move it above "Other" (the row before it) and save the order.
        const moveUp = rowOf(page, added).locator('button[aria-describedby]').first();
        await moveUp.click();
        const reordered = page.waitForResponse(
          (res) => res.request().method() === 'PUT' && res.url().endsWith('/order'),
        );
        await saveOrderButton(page).click();
        expect((await reordered).status()).toBe(200);
        await expect(saveOrderButton(page)).toHaveCount(0);
        const names = order();
        expect(names.indexOf(NEW_EN)).toBeLessThan(names.indexOf(OTHER));
        expect(names.indexOf(NEW_EN)).toBe(names.indexOf(OTHER) - 1);

        // "Barber not available" off, then on again.
        const barber = idOf(BARBER_OUT);
        await page.getByTestId(`cancel-reason-edit-${barber}`).click();
        await page.getByTestId('cancel-reason-inactive').click();
        await saveDialog(page, 'PATCH', 200);
        expect(statusOf(BARBER_OUT)).toBe('0');
        await expect(rowOf(page, barber).locator('[data-slot="status-badge"]')).toBeVisible();
        await page.getByTestId(`cancel-reason-edit-${barber}`).click();
        await page.getByTestId('cancel-reason-active').click();
        await saveDialog(page, 'PATCH', 200);
        expect(statusOf(BARBER_OUT)).toBe('1');
        await expect(rowOf(page, barber).locator('[data-slot="status-badge"]')).toHaveCount(0);

        // Archive the new reason through the confirm dialog, then find it under "Show archived".
        await page.getByTestId(`cancel-reason-archive-${added}`).click();
        const dialog = page.getByRole('alertdialog');
        await expect(dialog).toBeVisible();
        const archived = page.waitForResponse(
          (res) => res.request().method() === 'POST' && res.url().endsWith(`/${added}/archive`),
        );
        // The footer: Cancel, then the confirm button, last (AD-LAY-04).
        await dialog.getByRole('button').last().click();
        expect((await archived).status()).toBe(200);
        await expect(dialog).toBeHidden();
        await expect(page.getByTestId('cancel-reasons-order')).not.toContainText(NEW_MM);
        await expect(page.getByTestId(`cancel-reason-row-${added}`)).toHaveCount(0);
        await page.getByTestId('cancel-reasons-archived').click();
        await expect(
          page
            .getByTestId('cancel-reasons-archived-list')
            .getByTestId(`cancel-reason-row-${added}`),
        ).toBeVisible();
        expect(order()).not.toContain(NEW_EN);
      } finally {
        await context.close();
      }
    });
  }
});

test.describe('5.2 the no-show row, the phone and the 403 page', () => {
  test('the no-show row shows the lock, has no Archive and its form edits only the names; axe on the list and the form (1280 × 800)', async ({
    browser,
  }) => {
    setLanguage(KYAW_ZIN, 'en');
    const { context, page } = await pageAs(browser, admin, DESKTOP);
    try {
      await page.goto('/settings/cancel-reasons');
      await expect(page.getByTestId('cancel-reasons-order')).toBeVisible();
      const noShow = idOf(NO_SHOW);
      await expect(page.getByTestId(`cancel-reason-lock-${noShow}`)).toBeVisible();
      await expect(page.getByTestId(`cancel-reason-edit-${noShow}`)).toBeVisible();
      await expect(page.getByTestId(`cancel-reason-archive-${noShow}`)).toHaveCount(0);
      // Another row has Archive and no lock.
      const other = idOf(OTHER);
      await expect(page.getByTestId(`cancel-reason-archive-${other}`)).toBeVisible();
      await expect(page.getByTestId(`cancel-reason-lock-${other}`)).toHaveCount(0);
      expect(await axeViolations(page)).toStrictEqual([]);

      await page.getByTestId(`cancel-reason-edit-${noShow}`).click();
      await expect(page.getByTestId('cancel-reason-form')).toBeVisible();
      await expect(page.getByTestId('cancel-reason-locked')).toBeVisible();
      await expect(page.getByTestId('cancel-reason-name-mm')).toBeEditable();
      await expect(page.getByTestId('cancel-reason-name-en')).toBeEditable();
      await expect(page.getByTestId('cancel-reason-field-requires_note')).toHaveCount(0);
      await expect(page.getByTestId('cancel-reason-field-status')).toHaveCount(0);
      await dialogSettled(page);
      expect(await axeViolations(page, '[role="dialog"]')).toStrictEqual([]);
      await page.getByTestId('cancel-reason-cancel').click();
      await expect(page.getByTestId('cancel-reason-form')).toBeHidden();
    } finally {
      await context.close();
    }
  });

  test('at 360 × 800 the list and the dialog fit without horizontal scrolling, in Myanmar and in English', async ({
    browser,
  }) => {
    for (const language of ['my', 'en'] as const) {
      setLanguage(KYAW_ZIN, language);
      const { context, page } = await pageAs(browser, admin, MOBILE);
      try {
        await page.goto('/more');
        await page.getByTestId('more-settings-cancelReasons').click();
        await expect(page).toHaveURL(/\/settings\/cancel-reasons$/);
        await expect(page.getByTestId('cancel-reasons-order')).toBeVisible();
        await expectNoSideScroll(page);

        await page.getByTestId(`cancel-reason-edit-${idOf(OTHER)}`).click();
        const form = page.getByTestId('cancel-reason-form');
        await expect(form).toBeVisible();
        await expectNoSideScroll(page);
        const dialog = await page.getByRole('dialog').evaluate((node) => ({
          scroll: node.scrollWidth,
          client: node.clientWidth,
        }));
        expect(dialog.scroll).toBeLessThanOrEqual(dialog.client);
        await page.getByTestId('cancel-reason-cancel').click();
        await expect(form).toBeHidden();
      } finally {
        await context.close();
      }
    }
  });

  test('Ko Aung — no entry in More or the rail; /settings/cancel-reasons is the "no access" page', async ({
    browser,
  }) => {
    setLanguage(PEOPLE.aung, 'en');
    const phone = await pageAs(browser, aung, MOBILE);
    try {
      await phone.page.goto('/more');
      await expect(phone.page.getByTestId('more-name')).toBeVisible();
      await expect(phone.page.locator(ENTRY)).toHaveCount(0);
    } finally {
      await phone.context.close();
    }

    const laptop = await pageAs(browser, aung, DESKTOP);
    try {
      await laptop.page.goto('/today');
      await expect(laptop.page.locator('[data-slot="rail"] a').first()).toBeVisible();
      await expect(laptop.page.locator(ENTRY)).toHaveCount(0);
      await laptop.page.goto('/settings/cancel-reasons');
      await expect(laptop.page.getByTestId('refused-page')).toBeVisible();
      await expect(laptop.page.getByTestId('cancel-reasons-list')).toHaveCount(0);
    } finally {
      await laptop.context.close();
    }
  });
});
