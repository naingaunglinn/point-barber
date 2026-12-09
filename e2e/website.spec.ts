import { AxeBuilder } from '@axe-core/playwright';
import type { APIRequestContext, Page } from '@playwright/test';
import { z } from 'zod';

import { expect, test } from './fixtures.js';
import { SITE_ORIGIN } from './hosts.js';
import { readJson } from './helpers/json.js';
import { APP_HEADERS } from './helpers/sign-in.js';
import { restartApi } from './helpers/stack.js';
import { type Session, apiAs, sessionOf } from './helpers/walkin.js';

// add-public-website-pages part B6, tasks 9.2 and 9.3 — the public site on the Compose stack (FE-QA-02 info pages ·
// FE-IA-02 · FE-A11Y-01 · FE-GOAL-05):
// - 9.2 the visitor paths at 360 × 800 and 1280 × 800: the printed QR link, the language switch, "Open now", the
//   status page during maintenance, reduced motion.
// - 9.3 axe, no horizontal scroll and a visible keyboard focus on six pages at 320, 360, 768 and 1280 px.
// NOT here (blocked): task 9.1 and the two 9.2 cases that need an admin save to reach the cached pages (the hours
// change, the closure banner, Ko Aung's card after the *Show barbers* switch). Nothing on main consumes the
// `site.revalidate` job yet — task 3.4's `RevalidateHandler` is open — so a saved change reaches the page only
// at the 5-minute fallback, not within 10 s; the *Show prices* and hero-title halves also wait for add-website-
// management part A6 (P8.WEB.02 answers 501). They return once those two have merged.
// The device's clock is not the server's: "now" of the status line comes from `GET /api/v1/system/status`, which a
// page.route answers with 10:00 AM (or 8:30 AM) of the server's real Myanmar date, so the test never depends on the
// hour it runs. Elements by `data-slot`, test id or role; texts are asserted after the element is found
// (CG-TEST-06). Code requests in this file: 1, verifies: 1 (≤ 8 each — e2e/README.md).

const KYAW_ZIN = 'kyawzin@point.test';
const WCAG_21_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const PHONE = { width: 360, height: 800 } as const;
const DESKTOP = { width: 1280, height: 800 } as const;
const WIDTHS = [320, 360, 768, 1280] as const;

const status = z.object({
  maintenance: z.boolean(),
  until: z.string().nullable(),
  message_mm: z.string().nullable(),
  message_en: z.string().nullable(),
  version: z.string(),
  server_time: z.string(),
});
const text = z.string();

let admin: Session;
let adminApi: APIRequestContext;

test.beforeAll(async ({ playwright }) => {
  await restartApi(playwright);
  admin = await sessionOf(playwright, KYAW_ZIN);
  adminApi = await apiAs(playwright, admin);
});
test.afterAll(async () => {
  await adminApi.dispose();
});

/** The server's Myanmar calendar date (`server_time` is written in +06:30) and the status the site reads. */
async function serverStatus(site: APIRequestContext) {
  const res = await site.get('/api/v1/system/status');
  expect(res.status(), 'system status').toBe(200);
  return readJson(status, res);
}
const dateOf = (serverTime: string): string => serverTime.slice(0, 10);

/** The status line's clock: the page asks `/api/v1/system/status`; this answers it at `time` of the server's date. */
async function setClock(page: Page, server: z.infer<typeof status>, time: string): Promise<void> {
  await page.route('**/api/v1/system/status', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        ...server,
        server_time: `${dateOf(server.server_time)}T${time}+06:30`,
      }),
    }),
  );
}

const site = (path: string) => `${SITE_ORIGIN}${path}`;

async function violations(page: Page): Promise<string[]> {
  const { violations: found } = await new AxeBuilder({ page }).withTags(WCAG_21_AA).analyze();
  return found.map(
    ({ id, nodes }) => `${id}: ${nodes.map(({ target }) => target.join(' ')).join(' | ')}`,
  );
}

for (const [label, viewport] of [
  ['360 × 800', PHONE],
  ['1280 × 800', DESKTOP],
] as const) {
  test.describe(`9.2 visitor paths at ${label}`, () => {
    test.use({ viewport });

    test('Scenario: A printed QR link — /book?branch=b3 is a 307 to /my/book?branch=b3, which shows B3', async ({
      page,
      site: siteRequest,
    }) => {
      const redirect = await siteRequest.get('/book?branch=b3', { maxRedirects: 0 });
      expect(redirect.status()).toBe(307);
      const location = new URL(redirect.headers()['location'] ?? '', SITE_ORIGIN);
      expect(`${location.pathname}${location.search}`).toBe('/my/book?branch=b3');
      await page.goto(site('/book?branch=b3'));
      await expect(page).toHaveURL(/\/my\/book\?branch=b3$/);
      // What the page rendered, named in the failure when it is not the branch page (a cache hit may differ from a miss).
      const rendered = z
        .array(z.string())
        .parse(
          await page.evaluate(
            `Array.from(document.querySelectorAll('[data-testid^="site-"]')).map((el) => el.getAttribute('data-testid'))`,
          ),
        );
      expect(rendered, `${page.url()} rendered`).toContain('site-branch');
      await expect(page.getByTestId('site-branch')).toHaveAttribute('data-branch', 'B3');
    });

    test('Scenario: Switch on the branch page — EN keeps the page and sets NEXT_LOCALE', async ({
      page,
      context,
    }) => {
      await page.goto(site('/my/branches/B3'));
      await expect(page.locator('html')).toHaveAttribute('lang', 'my');
      await page.locator('[data-slot="site-language-switch"] a[hreflang="en"]').first().click();
      await expect(page).toHaveURL(/\/en\/branches\/B3$/);
      await expect(page.locator('html')).toHaveAttribute('lang', 'en');
      await expect(page.getByTestId('site-branch')).toHaveAttribute('data-branch', 'B3');
      const cookies = await context.cookies(SITE_ORIGIN);
      expect(cookies.find((cookie) => cookie.name === 'NEXT_LOCALE')?.value).toBe('en');
    });

    test('Scenario: The B3 card says "Open now · closes 9:00 PM" at 10:00 AM, and before opening "Closed now"', async ({
      page,
      site: siteRequest,
    }) => {
      const server = await serverStatus(siteRequest);
      await setClock(page, server, '10:00:00');
      await page.goto(site('/en'));
      const card = page.locator('[data-slot="branch-card"][data-branch="B3"]');
      await expect(card.locator('[data-slot="open-status"]')).toHaveText(
        'Open now · closes 9:00 PM',
      );
      await page.unroute('**/api/v1/system/status');
      await setClock(page, server, '08:30:00');
      await page.reload();
      await expect(card.locator('[data-slot="open-status"]')).toHaveText(
        'Closed now · opens 9:00 AM today',
      );
    });

    test('Scenario: Reduced motion — every section is in place, with no transform or opacity set', async ({
      browser,
    }) => {
      const context = await browser.newContext({
        baseURL: SITE_ORIGIN,
        ignoreHTTPSErrors: true,
        viewport,
        reducedMotion: 'reduce',
      });
      const page = await context.newPage();
      for (const path of ['/en', '/my', '/en/branches/B3']) {
        await page.goto(site(path));
        // To the end of the page: every section has been in view, so an entrance would have set its styles.
        await page.evaluate('window.scrollTo(0, document.documentElement.scrollHeight)');
        await expect(page.locator('main [style*="transform"]')).toHaveCount(0);
        await expect(page.locator('main [style*="opacity"]')).toHaveCount(0);
      }
      await context.close();
    });
  });
}

test.describe('9.3 axe, no horizontal scroll and a visible focus', () => {
  const PAGES = [
    ['/my', 'site-home'],
    ['/en', 'site-home'],
    ['/my/branches/B3', 'site-branch'],
    ['/en/branches/B3', 'site-branch'],
    ['/en/no-such-page', 'site-not-found'],
    ['/en/status', 'site-status'],
  ] as const;
  for (const width of WIDTHS) {
    test(`six pages at ${String(width)} px`, async ({ browser }) => {
      // Reduced motion keeps the entrances out of axe's colour blend (a fading section reads as low contrast).
      const context = await browser.newContext({
        baseURL: SITE_ORIGIN,
        ignoreHTTPSErrors: true,
        viewport: { width, height: 800 },
        reducedMotion: 'reduce',
      });
      const page = await context.newPage();
      // Every page is read before the verdict, so one run names all that fail (not only the first).
      const problems: string[] = [];
      for (const [path, landmark] of PAGES) {
        await page.goto(site(path));
        await expect(page.getByTestId(landmark), path).toBeVisible();
        const found = await violations(page);
        if (found.length > 0) problems.push(`axe on ${path}: ${found.join(' ; ')}`);
        const overflow = z
          .number()
          .parse(
            await page.evaluate(
              'document.documentElement.scrollWidth - document.documentElement.clientWidth',
            ),
          );
        if (overflow > 0) problems.push(`horizontal scroll on ${path}: ${String(overflow)} px`);
        await page.keyboard.press('Tab');
        const outlined = z.boolean().parse(
          await page.evaluate(
            `(() => { const el = document.activeElement; if (el === null || el === document.body) return false;
                 const s = getComputedStyle(el);
                 return (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== 'none'; })()`,
          ),
        );
        if (!outlined) problems.push(`no visible focus after Tab on ${path}`);
      }
      expect(problems, `the six pages at ${String(width)} px`).toStrictEqual([]);
      await context.close();
    });
  }
});

// Last on purpose: maintenance is on for a moment, and no other case of this file should meet it.
test('Scenario: During maintenance — the status page shows the state and the message (last: it turns maintenance on for a moment)', async ({
  page,
}) => {
  await page.goto(site('/en/status'));
  const state = page.locator('[data-slot="maintenance-state"]');
  await expect(page.getByTestId('site-status')).toBeVisible();
  const off = text.parse(await state.textContent());
  try {
    const on = await adminApi.put('/api/v1/system/maintenance', {
      headers: APP_HEADERS,
      data: { enabled: true, message_en: 'Server update' },
    });
    expect(on.status(), 'maintenance on').toBe(200);
    await page.goto(site('/en/status'));
    await expect(state).not.toHaveText(off);
    await expect(page.getByTestId('site-status')).toContainText('Server update');
  } finally {
    const done = await adminApi.put('/api/v1/system/maintenance', {
      headers: APP_HEADERS,
      data: { enabled: false },
    });
    expect(done.status(), 'maintenance off').toBe(200);
  }
  await page.goto(site('/en/status'));
  await expect(state).toHaveText(off);
});
