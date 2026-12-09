import { AxeBuilder } from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { z } from 'zod';

import { expect, test } from './fixtures.js';
import { APP_ORIGIN, SITE_ORIGIN } from './hosts.js';
import { mailpit } from './helpers/mailpit.js';
import { readJson } from './helpers/json.js';
import { restartApi } from './helpers/stack.js';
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

// add-pwa-install task 6.1 — the manifest, the page head, the guide, the entries and the first-login tip on
// the stack (spec requirements 1, 2, 4, 5, 6 and 10 · AD-PWA-01 · AD-LOGIN-05 · AD-QA-03 · AD-A11Y-01).
// Elements are found by test id (CG-TEST-06). Code requests in this file: 2 (Ko Aung on the login screen,
// U Kyaw Zin), verifies: 2 (≤ 8 each — e2e/README.md). The tip test signs Ko Aung in on the screen and keeps
// his session for the guide tests after it.

test.describe.configure({ mode: 'serial' });

const KYAW_ZIN = 'kyawzin@point.test';
/** The colour of `--background` as hex — the neutral white of tokens.css (PW2). */
const BACKGROUND = '#ffffff';

let aung: Session;
let admin: Session;

test.beforeAll(async ({ playwright }) => {
  await restartApi(playwright);
  setLanguage(PEOPLE.aung, 'my');
  setLanguage(KYAW_ZIN, 'en');
  admin = await sessionOf(playwright, KYAW_ZIN);
});
test.beforeEach(() => {
  walkinViolations.length = 0;
});
test.afterEach(() => {
  expect(walkinViolations, 'securitypolicyviolation events').toStrictEqual([]);
});

const manifestSchema = z.object({
  id: z.string(),
  start_url: z.string(),
  scope: z.string(),
  display: z.string(),
  name: z.string(),
  short_name: z.string(),
  theme_color: z.string(),
  background_color: z.string(),
  icons: z.array(z.object({ src: z.string(), sizes: z.string(), purpose: z.string() })),
});

/** What Chrome fires when the app can be installed: an event with `prompt()` and `userChoice`. */
async function fireInstallPrompt(page: Page): Promise<void> {
  await page.evaluate(() => {
    const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
      prompt: () => Promise.resolve(),
      userChoice: Promise.resolve({ outcome: 'dismissed' }),
    });
    window.dispatchEvent(event);
  });
}

test.describe('add-pwa-install · ui-foundation · the manifest (requirements 1 and 3)', () => {
  test('Scenario: The manifest without a session — and the icons', async ({ app }) => {
    const response = await app.get('/manifest.webmanifest');
    expect(response.status()).toBe(200);
    expect(response.headers()['content-type']).toContain('application/manifest+json');
    const manifest = await readJson(manifestSchema, response);
    expect(manifest).toMatchObject({
      id: '/',
      start_url: '/',
      scope: '/',
      display: 'standalone',
      name: 'Point Barbershop',
      short_name: 'Point',
      theme_color: BACKGROUND,
      background_color: BACKGROUND,
    });
    expect(manifest.icons.map((icon) => [icon.src, icon.sizes, icon.purpose])).toEqual([
      ['/icons/icon-192.png', '192x192', 'any'],
      ['/icons/icon-512.png', '512x512', 'any'],
      ['/icons/icon-maskable-512.png', '512x512', 'maskable'],
    ]);
    for (const { src } of manifest.icons) {
      const icon = await app.get(src);
      expect(icon.status(), src).toBe(200);
      expect(icon.headers()['content-type']).toBe('image/png');
    }
    expect((await app.get('/icons/apple-touch-icon.png')).status()).toBe(200);
  });

  test('Scenario: The public site has no manifest', async ({ site, page }) => {
    expect((await site.get('/manifest.webmanifest')).status()).toBe(404);
    await page.goto(`${SITE_ORIGIN}/`);
    await expect(page.locator('link[rel="manifest"]')).toHaveCount(0);
    await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveCount(0);
    await expect(page.locator('meta[name="theme-color"]')).toHaveCount(0);
  });
});

test.describe('add-pwa-install · ui-foundation · the head of a staff page (requirement 2)', () => {
  test('Scenario: The head of the login screen, without a session, each tag exactly once', async ({
    browser,
  }) => {
    const context = await browser.newContext({
      baseURL: APP_ORIGIN,
      ignoreHTTPSErrors: true,
      viewport: MOBILE,
    });
    const page = await context.newPage();
    await page.goto('/login');
    await expect(page.locator('link[rel="manifest"]')).toHaveAttribute(
      'href',
      '/manifest.webmanifest',
    );
    await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute(
      'href',
      '/icons/apple-touch-icon.png',
    );
    const content = async (name: string) => {
      const tags = page.locator(`meta[name="${name}"]`);
      await expect(tags, name).toHaveCount(1);
      return tags.getAttribute('content');
    };
    expect(await content('theme-color')).toBe(BACKGROUND);
    expect(await content('apple-mobile-web-app-capable')).toBe('yes');
    expect(await content('mobile-web-app-capable')).toBe('yes');
    expect(await content('apple-mobile-web-app-status-bar-style')).toBe('default');
    expect(await content('apple-mobile-web-app-title')).toBe('Point');
    expect(await content('viewport')).toContain('viewport-fit=cover');
    await context.close();
  });
});

test.describe('add-pwa-install · ui-foundation · the first-login tip (requirement 10)', () => {
  test('Scenario: Ko Aung signs in on his phone — the tip once, Not now keeps it away, no service worker (360 × 800, Myanmar)', async ({
    browser,
  }) => {
    const context = await browser.newContext({
      baseURL: APP_ORIGIN,
      ignoreHTTPSErrors: true,
      viewport: MOBILE,
    });
    const page = await context.newPage();
    await page.goto('/login');
    // Chrome may offer the install before the sign-in; the listener on the login screen keeps it for the
    // page, and a new page after the sign-in gets the event again.
    await page.getByTestId('login-email').fill(PEOPLE.aung);
    const since = new Date();
    await page.getByTestId('login-send-code').click();
    await expect(page.getByTestId('login-code')).toBeVisible();
    await page.getByTestId('login-code').fill(await mailpit.readCode(PEOPLE.aung, since));
    await page.getByTestId('login-submit').click();
    await expect(page.getByTestId('today')).toBeVisible();

    await fireInstallPrompt(page);
    await expect(page.getByTestId('install-tip')).toBeVisible();
    await page.getByTestId('install-tip-dismiss').click();
    await expect(page.getByTestId('install-tip')).toHaveCount(0);

    // The next sign-in is a new page load on the same device: the browser fires the event again.
    await page.reload();
    await expect(page.getByTestId('today')).toBeVisible();
    await fireInstallPrompt(page);
    await expect(page.getByTestId('install-tip')).toHaveCount(0);

    // Requirement 4: no service worker, no notification permission.
    const worker = await page.evaluate(async () => ({
      registrations:
        'serviceWorker' in navigator
          ? (await navigator.serviceWorker.getRegistrations()).length
          : 0,
      permission: Notification.permission,
    }));
    expect(worker).toEqual({ registrations: 0, permission: 'default' });
    aung = await context.storageState();
    await context.close();
  });

  test('Scenario: No tip on a laptop (1280 × 800)', async ({ browser }) => {
    const { context, page } = await pageAs(browser, admin, DESKTOP);
    await page.goto('/');
    await expect(page.getByTestId('today')).toBeVisible();
    await fireInstallPrompt(page);
    await expect(page.getByTestId('install-tip')).toHaveCount(0);
    await context.close();
  });
});

test.describe('add-pwa-install · ui-foundation · the guide (requirements 5 and 6)', () => {
  /** The sections of the guide in page order. */
  const order = (page: Page) =>
    page
      .locator('[data-testid="install-android"], [data-testid="install-ios"]')
      .evaluateAll((sections) => sections.map((section) => section.getAttribute('data-testid')));

  test('Scenario: From the More screen on a phone — the title, Android first (360 × 800, Myanmar)', async ({
    browser,
  }) => {
    const { context, page } = await pageAs(browser, aung, MOBILE);
    await page.goto('/');
    await page.locator('[data-slot="bottom-nav"] a[href="/more"]').click();
    await page.getByTestId('more-install').click();
    await expect(page).toHaveURL(/\/install$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('App ထည့်နည်း');
    expect(await order(page)).toEqual(['install-android', 'install-ios']);
    await expect(page.getByTestId('install-button')).toHaveCount(0);
    await expect(page.getByTestId('install-android-steps').getByRole('listitem')).toHaveCount(3);
    await expect(page.getByTestId('install-ios-steps').getByRole('listitem')).toHaveCount(5);
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(results.violations.map((violation) => violation.id)).toEqual([]);
    await context.close();
  });

  test('Scenario: From the user menu on a laptop — the title, an install prompt shows the button (1280 × 800, English)', async ({
    browser,
  }) => {
    const { context, page } = await pageAs(browser, admin, DESKTOP);
    await page.goto('/');
    await page.getByTestId('user-menu-toggle').click();
    await page.getByTestId('user-menu-install').click();
    await expect(page).toHaveURL(/\/install$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Install app');
    await fireInstallPrompt(page);
    await expect(page.getByTestId('install-button')).toBeVisible();
    await expect(page.getByTestId('install-android-steps')).toHaveCount(0);
    await page.getByTestId('install-button').click();
    await expect(page.getByTestId('install-button')).toHaveCount(0);
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(results.violations.map((violation) => violation.id)).toEqual([]);
    await context.close();
  });

  test('Scenario: An iPhone sees its own steps first — navigator.standalone is defined', async ({
    browser,
  }) => {
    const { context, page } = await pageAs(browser, aung, MOBILE);
    await context.addInitScript(() => {
      Object.defineProperty(navigator, 'standalone', { value: false, configurable: true });
    });
    await page.goto('/install');
    await expect(page.getByTestId('install')).toBeVisible();
    expect(await order(page)).toEqual(['install-ios', 'install-android']);
    await context.close();
  });
});
