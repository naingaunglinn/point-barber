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

// add-unsaved-changes-guard group 5 — the guard end to end on the stack (AD-FORM-08 · AD-NAV-06 · AD-QA-01 ·
// AD-QA-03 · AD-A11Y-01 · UG1 – UG5). U Kyaw Zin (Admin, company scope) edits the company phone on Settings ›
// Company: on a laptop the rail, the sub-navigation, a Ctrl-click, the language switch, a reload and Sign out;
// on a phone the bottom navigation, the centre ＋ and the browser's Back (`page.goBack()` — Chrome's own
// Back button is the manual check of task 6.3). Stored phone: `09 400 000 111`; typed: `09 400 000 112`.
// "Creating B4 opens its page without a question" is the component test of the new-branch screen: the
// branch spec owns B4 and a branch is never deleted (D-DAT-05). Elements by test id, role or address, never
// by text (CG-TEST-06). Code requests in this file: 1, verifies: 1 (≤ 8 each — e2e/README.md).

test.describe.configure({ mode: 'serial' });

const KYAW_ZIN = 'kyawzin@point.test';
const STORED = '09 400 000 111';
const TYPED = '09 400 000 112';
const COMPANY = '/settings/company';
const RAIL_TODAY = '[data-slot="rail"] a[href="/today"]';
// U Kyaw Zin holds tile codes, so item 1 of the bottom navigation is Home, not Today (add-dashboards owner DS1).
const NAV_HOME = '[data-slot="bottom-nav"] a[href="/home"]';
const WCAG_21_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

let kyawZin: Session;

/** The company as the fixture has it, with the stored phone the scenarios read. */
function resetCompany(): void {
  sql(`UPDATE companies SET phone = '${STORED}', email = NULL, address_mm = NULL, address_en = NULL,
       website_url = NULL, social_links = NULL, updated_at = now();`);
}

test.beforeAll(async ({ playwright }) => {
  await restartApi(playwright);
  kyawZin = await sessionOf(playwright, KYAW_ZIN);
});
test.beforeEach(() => {
  resetCompany();
  walkinViolations.length = 0;
});
test.afterEach(() => {
  expect(walkinViolations, 'securitypolicyviolation events').toStrictEqual([]);
});
test.afterAll(() => {
  // The company as company.spec.ts expects it (no contacts); the account back to the system language.
  sql(`UPDATE companies SET phone = NULL, updated_at = now();`);
  sql(`UPDATE users SET ui_language = NULL WHERE email = '${KYAW_ZIN}';`);
});

const phoneOf = (page: Page) => page.getByTestId('company-phone');
const question = (page: Page) => page.getByRole('alertdialog');

/**
 * Axe reads the colours at the moment it runs, so the question still fading in (its overlay and its text) would
 * read as low contrast. Wait until every animation of the page has finished; the rule stays on.
 */
async function animationsSettled(page: Page): Promise<void> {
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity)
        .map((animation) => animation.finished),
    ),
  );
}

/**
 * Opens the company form and types the new phone (a click first: a reload question needs an interaction), then
 * waits until the guard has pushed its own history entry (design D4). The entry follows the typing by a few
 * renders (the form's dirty flag, the provider's state, an effect), so a Back right after `fill()` could run
 * before it and leave the page without a question (CI: Back 9 ms after `fill`, no `alertdialog`).
 */
async function typePhone(page: Page): Promise<void> {
  await expect(page.getByTestId('company-form')).toBeVisible();
  const entries = await page.evaluate(() => window.history.length);
  await phoneOf(page).click();
  await phoneOf(page).fill(TYPED);
  await expect.poll(() => page.evaluate(() => window.history.length)).toBe(entries + 1);
}

test.describe('5.1 laptop at 1280 × 800', () => {
  for (const language of ['en', 'my'] as const) {
    test(`${language.toUpperCase()} — the rail asks; Keep editing keeps the value; Discard opens Today and nothing is stored`, async ({
      browser,
    }) => {
      setLanguage(KYAW_ZIN, language);
      const { context, page } = await pageAs(browser, kyawZin, DESKTOP);
      await page.goto(COMPANY);
      await typePhone(page);
      await page.locator(RAIL_TODAY).click();
      await expect(question(page)).toBeVisible();
      await expect(page).toHaveURL(/\/settings\/company$/);
      await page.getByTestId('unsaved-keep-editing').click();
      await expect(question(page)).toHaveCount(0);
      await expect(phoneOf(page)).toHaveValue(TYPED);
      await expect(page).toHaveURL(/\/settings\/company$/);

      await page.locator(RAIL_TODAY).click();
      await page.getByTestId('unsaved-discard').click();
      await expect(page).toHaveURL(/\/today$/);
      await page.goto(COMPANY);
      await expect(phoneOf(page)).toHaveValue(STORED);
      await context.close();
    });
  }

  test('a sub-navigation link asks too; an untouched form does not ask', async ({ browser }) => {
    setLanguage(KYAW_ZIN, 'en');
    const { context, page } = await pageAs(browser, kyawZin, DESKTOP);
    await page.goto(COMPANY);
    await expect(page.getByTestId('company-form')).toBeVisible();
    await page.locator(RAIL_TODAY).click();
    await expect(page).toHaveURL(/\/today$/);
    await expect(question(page)).toHaveCount(0);

    await page.goto(COMPANY);
    await typePhone(page);
    await page.locator('[data-slot="sub-nav"] a[href="/settings/branches"]').click();
    await expect(question(page)).toBeVisible();
    await expect(page).toHaveURL(/\/settings\/company$/);
    await context.close();
  });

  test('the language switch keeps the value; a reload raises the browser’s question; Sign out asks', async ({
    browser,
  }) => {
    setLanguage(KYAW_ZIN, 'en');
    const { context, page } = await pageAs(browser, kyawZin, DESKTOP);
    await page.goto(COMPANY);
    await typePhone(page);

    await page.locator('[data-slot="language-switch"] button[aria-pressed="false"]').click();
    await expect(
      page.locator('[data-slot="language-switch"] button[aria-pressed="true"]'),
    ).toBeVisible();
    await expect(question(page)).toHaveCount(0);
    await expect(phoneOf(page)).toHaveValue(TYPED);

    // The browser's own question on reload: the guard cancels `beforeunload`.
    const raised = page.waitForEvent('dialog');
    const reloading = page.reload({ timeout: 5_000 }).catch(() => undefined);
    const dialog = await raised;
    expect(dialog.type()).toBe('beforeunload');
    await dialog.dismiss();
    await reloading;
    await expect(phoneOf(page)).toHaveValue(TYPED);

    const logouts: string[] = [];
    page.on('request', (request) => {
      if (request.url().endsWith('/api/v1/auth/logout')) logouts.push(request.url());
    });
    await page.getByTestId('user-menu-toggle').click();
    await page.getByTestId('user-menu-sign-out').click();
    await expect(question(page)).toBeVisible();
    expect(logouts).toStrictEqual([]);
    await page.getByTestId('unsaved-keep-editing').click();
    await expect(phoneOf(page)).toHaveValue(TYPED);
    await context.close();
  });

  // The requirement is that the guard lets a modified click through (Ctrl / Cmd opens the browser's own new tab). The tab
  // is the browser's job and the unreliable part on CI: in headless Chromium a real background tab hung this test until
  // the 60 s timeout, in `waitForEvent('page')` and in `waitForURL` (#336 · #256 · #381 · run 47992850774 on #347). So no
  // tab is opened: a Ctrl-click is dispatched on the rail link and read once, in the page, where the guard has
  // already run (React listens on the root; a `window` listener in the bubble phase comes after it). That listener
  // then cancels the click, so the page itself goes nowhere either.
  test('a Ctrl-click opens a new tab without asking', async ({ browser }) => {
    setLanguage(KYAW_ZIN, 'en');
    const { context, page } = await pageAs(browser, kyawZin, DESKTOP);
    await page.goto(COMPANY);
    await typePhone(page);

    const click = await page.evaluate((selector) => {
      const link = document.querySelector<HTMLAnchorElement>(selector);
      if (link === null) return null;
      let guardPrevented: boolean | null = null;
      window.addEventListener(
        'click',
        (event) => {
          guardPrevented = event.defaultPrevented;
          event.preventDefault();
        },
        { once: true },
      );
      link.dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true, metaKey: false }),
      );
      return { guardPrevented, href: link.getAttribute('href') };
    }, RAIL_TODAY);
    // The guard left the click alone, and the link is the one that opens `/today` in the new tab.
    expect(click).toStrictEqual({ guardPrevented: false, href: '/today' });

    // The page, read once: no question, still on Settings › Company, the typed phone in place.
    expect(await question(page).count()).toBe(0);
    expect(page.url()).toMatch(/\/settings\/company$/);
    expect(
      await page.evaluate(
        () =>
          document.querySelector<HTMLInputElement>('[data-testid="company-phone"]')?.value ?? null,
      ),
    ).toBe(TYPED);

    await context.close();
  });
});

test.describe('5.2 phone at 360 × 800', () => {
  /** More → Settings › Company, the phone typed. */
  async function fromMore(page: Page): Promise<void> {
    await page.goto('/more');
    await page.getByTestId('more-settings-company').click();
    await expect(page).toHaveURL(/\/settings\/company$/);
    await typePhone(page);
  }

  test('MM — the bottom navigation and the centre ＋ ask; Discard opens the link', async ({
    browser,
  }) => {
    setLanguage(KYAW_ZIN, 'my');
    const { context, page } = await pageAs(browser, kyawZin, MOBILE);
    await fromMore(page);
    await page.locator(NAV_HOME).click();
    await expect(question(page)).toBeVisible();
    await expect(page).toHaveURL(/\/settings\/company$/);
    await animationsSettled(page);
    expect(
      (await new AxeBuilder({ page }).withTags(WCAG_21_AA).analyze()).violations.map(
        ({ id }) => id,
      ),
    ).toStrictEqual([]);
    await page.getByTestId('unsaved-keep-editing').click();
    await expect(phoneOf(page)).toHaveValue(TYPED);

    // U Kyaw Zin holds `booking.create`, so the centre ＋ offers Start and New booking (add-staff-booking B2).
    await page.locator('[data-slot="nav-centre"]').click();
    await page.getByTestId('plus-start').click();
    await expect(question(page)).toBeVisible();
    await page.getByTestId('unsaved-discard').click();
    await expect(page).toHaveURL(/\/visits\/new$/);
    await context.close();
  });

  test('Back asks; Keep editing, then Back asks again; Discard shows More', async ({ browser }) => {
    setLanguage(KYAW_ZIN, 'en');
    const { context, page } = await pageAs(browser, kyawZin, MOBILE);
    await fromMore(page);
    await page.goBack();
    await expect(question(page)).toBeVisible();
    await expect(page).toHaveURL(/\/settings\/company$/);
    await expect(phoneOf(page)).toHaveValue(TYPED);
    await page.getByTestId('unsaved-keep-editing').click();
    await expect(question(page)).toHaveCount(0);

    await page.goBack();
    await expect(question(page)).toBeVisible();
    await expect(page).toHaveURL(/\/settings\/company$/);
    await page.getByTestId('unsaved-discard').click();
    await expect(page).toHaveURL(/\/more$/);
    await context.close();
  });

  test('a link Discard, then one Back, shows the company form again; without edits Back leaves at once', async ({
    browser,
  }) => {
    setLanguage(KYAW_ZIN, 'en');
    const { context, page } = await pageAs(browser, kyawZin, MOBILE);
    await fromMore(page);
    await page.locator(NAV_HOME).click();
    await page.getByTestId('unsaved-discard').click();
    await expect(page).toHaveURL(/\/home$/);
    await page.goBack();
    await expect(page).toHaveURL(/\/settings\/company$/);
    await expect(page.getByTestId('company-form')).toBeVisible();
    await expect(question(page)).toHaveCount(0);

    // Untouched: Back leaves at once.
    await page.goBack();
    await expect(page).toHaveURL(/\/more$/);
    await expect(question(page)).toHaveCount(0);
    await context.close();
  });
});
