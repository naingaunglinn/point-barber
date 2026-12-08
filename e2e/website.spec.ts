import { AxeBuilder } from '@axe-core/playwright';
import type { APIRequestContext, Page } from '@playwright/test';
import { z } from 'zod';

import { expect, test } from './fixtures.js';
import { SITE_ORIGIN } from './hosts.js';
import { readJson } from './helpers/json.js';
import { APP_HEADERS } from './helpers/sign-in.js';
import { restartApi, sql } from './helpers/stack.js';
import { type Session, apiAs, sessionOf } from './helpers/walkin.js';

// add-public-website-pages part B6, tasks 9.1 – 9.3 — the public site on the Compose stack (FE-QA-02 info pages ·
// FE-IA-02 · FE-A11Y-01 · FE-GOAL-05 · D-WEB-01 · ADR-006 action item 5, the hours half):
// - 9.1 Ma Hnin closes Monday at B3; `/en/branches/B3` shows "Closed" within 10 s of the save, and the week is put back.
//   The *Show prices* and hero-title halves wait for the content save of add-website-management part A6 (P8.WEB.02
//   answers 501 and the `site.*` settings are read-only until then), so they are not in this file.
// - 9.2 the visitor paths at 360 × 800 and 1280 × 800: the printed QR link, the language switch, "Open now", the
//   closure banner, Ko Aung's card link, the status page during maintenance, reduced motion.
// - 9.3 axe, no horizontal scroll and a visible keyboard focus on six pages at 320, 360, 768 and 1280 px.
// The device's clock is not the server's: "now" of the status line comes from `GET /api/v1/system/status`, which a
// page.route answers with 10:00 AM (or 8:30 AM) of the server's real Myanmar date, so the test never depends on the
// hour it runs. Elements by `data-slot`, test id or role; texts are asserted after the element is found
// (CG-TEST-06). Code requests in this file: 2, verifies: 2 (≤ 8 each — e2e/README.md).

test.describe.configure({ mode: 'serial' });

/** B3 of the fixture (spec-fixtures §1 — packages/shared/src/testing/fixture-ids.ts). */
const B3 = '0199a3f2-0000-7000-8001-0000000000b3';
const HNIN = 'hnin@point.test';
const KYAW_ZIN = 'kyawzin@point.test';
const AUNG = 'aung@point.test';
const FRESH_MS = 10_000;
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
const week = z.object({
  updated_at: z.string().nullable(),
  days: z.array(
    z.object({
      day_of_week: z.number(),
      is_closed: z.boolean(),
      opens_at: z.string().nullable(),
      closes_at: z.string().nullable(),
    }),
  ),
});
const closure = z.object({ closure: z.object({ id: z.string() }) });
const text = z.string();

let hnin: Session;
let admin: Session;
let hninApi: APIRequestContext;
let adminApi: APIRequestContext;

test.beforeAll(async ({ playwright }) => {
  await restartApi(playwright);
  hnin = await sessionOf(playwright, HNIN);
  admin = await sessionOf(playwright, KYAW_ZIN);
  hninApi = await apiAs(playwright, hnin);
  adminApi = await apiAs(playwright, admin);
});
test.afterAll(async () => {
  await Promise.all([hninApi.dispose(), adminApi.dispose()]);
});

/** The server's Myanmar calendar date (`server_time` is written in +06:30) and the status the site reads. */
async function serverStatus(site: APIRequestContext) {
  const res = await site.get('/api/v1/system/status');
  expect(res.status(), 'system status').toBe(200);
  return readJson(status, res);
}
const dateOf = (serverTime: string): string => serverTime.slice(0, 10);

/** `date` plus `days`, as a calendar date (UTC arithmetic on a date without a time is exact). */
function plusDays(date: string, days: number): string {
  const moved = new Date(`${date}T00:00:00Z`);
  moved.setUTCDate(moved.getUTCDate() + days);
  return moved.toISOString().slice(0, 10);
}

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

/** B3's week as the admin screen reads it, and a save of the same week with Monday changed. */
async function readWeek() {
  const res = await hninApi.get(`/api/v1/website/branches/${B3}/hours`);
  expect(res.status(), 'B3 week').toBe(200);
  return readJson(week, res);
}
async function saveWeek(
  days: z.infer<typeof week>['days'],
  expectedUpdatedAt: string | null,
): Promise<z.infer<typeof week>> {
  const res = await hninApi.put(`/api/v1/website/branches/${B3}/hours`, {
    headers: APP_HEADERS,
    data: { days, expected_updated_at: expectedUpdatedAt },
  });
  expect(res.status(), 'hours save').toBe(200);
  return readJson(week, res);
}

test.describe('9.1 freshness — an admin save reaches the page within 10 seconds', () => {
  test('Scenario: Hours change reaches the branch page — Ma Hnin closes Monday at B3', async ({
    page,
  }) => {
    const before = await readWeek();
    const monday = page
      .locator('[data-slot="opening-hours"] tr')
      .filter({ has: page.getByRole('rowheader', { name: 'Monday' }) });
    await page.goto(site('/en/branches/B3'));
    await expect(page.getByTestId('site-branch')).toBeVisible();
    await expect(monday.getByRole('cell')).not.toHaveText('Closed');
    let saved: z.infer<typeof week> | null = null;
    try {
      saved = await saveWeek(
        before.days.map((day) =>
          day.day_of_week === 1
            ? { day_of_week: 1, is_closed: true, opens_at: null, closes_at: null }
            : day,
        ),
        before.updated_at,
      );
      // By 10:00:10 for a save at 10:00:00 (ADR-006 action item 5): the clock starts at the save's answer.
      await expect
        .poll(
          async () => {
            await page.reload();
            return text.parse(await monday.getByRole('cell').textContent());
          },
          { timeout: FRESH_MS, intervals: [500, 1000] },
        )
        .toBe('Closed');
    } finally {
      // The week is put back as it was, and the page shows it again before the next test.
      const current = saved ?? (await readWeek());
      await saveWeek(before.days, current.updated_at);
      await expect
        .poll(
          async () => {
            await page.reload();
            return text.parse(await monday.getByRole('cell').textContent());
          },
          { timeout: FRESH_MS, intervals: [500, 1000] },
        )
        .not.toBe('Closed');
    }
  });
});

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

    test('Scenario: A closure next week — the home banner and the B3 card, not dismissible', async ({
      page,
      site: siteRequest,
    }) => {
      const server = await serverStatus(siteRequest);
      await setClock(page, server, '10:00:00');
      const today = dateOf(server.server_time);
      const created = await hninApi.post('/api/v1/website/closures', {
        headers: APP_HEADERS,
        data: {
          branch_id: B3,
          start_date: plusDays(today, 3),
          end_date: plusDays(today, 4),
          notice_mm: 'ပိတ်ပါတယ် (စမ်းသပ်)',
          notice_en: 'Closed (test)',
        },
      });
      expect(created.status(), 'closure create').toBe(201);
      const { closure: made } = await readJson(closure, created);
      const sentence = /^Point 3\.0 is closed .+ – .+ · Closed \(test\)$/;
      try {
        const banner = page.locator('[data-slot="home-closures"] [data-slot="closure-notice"]');
        await expect
          .poll(
            async () => {
              await page.goto(site('/en'));
              return banner.count();
            },
            { timeout: FRESH_MS, intervals: [500, 1000] },
          )
          .toBe(1);
        await expect(banner).toHaveText(sentence);
        await expect(banner.getByRole('button')).toHaveCount(0);
        await expect(
          page
            .locator('[data-slot="branch-card"][data-branch="B3"] [data-slot="closure-notice"]')
            .first(),
        ).toHaveText(sentence);
      } finally {
        const archived = await hninApi.post(`/api/v1/website/closures/${made.id}/archive`, {
          headers: APP_HEADERS,
          data: {},
        });
        expect(archived.status(), 'closure archive').toBe(200);
      }
      await expect
        .poll(
          async () => {
            await page.goto(site('/en'));
            return page.locator('[data-slot="closure-notice"]').count();
          },
          { timeout: FRESH_MS, intervals: [500, 1000] },
        )
        .toBe(0);
    });

    test("Scenario: A barber card's link — Book with Ko Aung is /en/book?branch=B3&barber=<id>", async ({
      page,
    }) => {
      const publicBefore = sql(
        `SELECT e.public_profile FROM employees e JOIN users u ON u.id = e.user_id WHERE u.email = '${AUNG}';`,
      ).trim();
      const aungId = sql(
        `SELECT e.id FROM employees e JOIN users u ON u.id = e.user_id WHERE u.email = '${AUNG}';`,
      ).trim();
      const showBefore = sql(
        `SELECT value FROM settings WHERE key = 'site.show_barbers' AND branch_id IS NULL;`,
      ).trim();
      const revalidate = async () => {
        const res = await adminApi.post('/api/v1/website/revalidate', {
          headers: APP_HEADERS,
          data: {},
        });
        expect(res.ok(), 'revalidate').toBe(true);
      };
      try {
        // set-up through SQL, then one explicit refresh: the freshness of the save path is 9.1's.
        sql(`
          UPDATE employees SET public_profile = true
            WHERE user_id = (SELECT id FROM users WHERE email = '${AUNG}');
          UPDATE settings SET value = 'true'::jsonb, updated_at = now()
            WHERE key = 'site.show_barbers' AND branch_id IS NULL;
          INSERT INTO settings (id, company_id, key, value, updated_by_user_id)
            SELECT gen_random_uuid(), c.id, 'site.show_barbers', 'true'::jsonb, u.id
            FROM companies c, users u
            WHERE u.email = '${KYAW_ZIN}'
              AND NOT EXISTS (SELECT 1 FROM settings WHERE key = 'site.show_barbers' AND branch_id IS NULL)
            LIMIT 1;`);
        await revalidate();
        const link = page.getByRole('link', { name: 'Book with Ko Aung' });
        await expect
          .poll(
            async () => {
              await page.goto(site('/en/branches/B3'));
              return link.count();
            },
            { timeout: FRESH_MS, intervals: [500, 1000] },
          )
          .toBeGreaterThan(0);
        await expect(link.first()).toHaveAttribute('href', `/en/book?branch=B3&barber=${aungId}`);
      } finally {
        sql(`
          UPDATE employees SET public_profile = ${publicBefore === 't' ? 'true' : 'false'}
            WHERE user_id = (SELECT id FROM users WHERE email = '${AUNG}');
          UPDATE settings SET value = '${showBefore === '' ? 'false' : showBefore}'::jsonb, updated_at = now()
            WHERE key = 'site.show_barbers' AND branch_id IS NULL;`);
        await revalidate();
      }
    });

    test('Scenario: During maintenance — the status page shows the state and the message', async ({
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
        await page.getByRole('contentinfo').scrollIntoViewIfNeeded();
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
      for (const [path, landmark] of PAGES) {
        await page.goto(site(path));
        await expect(page.getByTestId(landmark), path).toBeVisible();
        expect(await violations(page), `axe on ${path}`).toStrictEqual([]);
        const overflow = z
          .number()
          .parse(
            await page.evaluate(
              'document.documentElement.scrollWidth - document.documentElement.clientWidth',
            ),
          );
        expect(overflow, `horizontal scroll on ${path}`).toBeLessThanOrEqual(0);
        await page.keyboard.press('Tab');
        const outlined = z.boolean().parse(
          await page.evaluate(
            `(() => { const el = document.activeElement; if (el === null || el === document.body) return false;
                 const s = getComputedStyle(el);
                 return (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== 'none'; })()`,
          ),
        );
        expect(outlined, `a visible focus after Tab on ${path}`).toBe(true);
      }
      await context.close();
    });
  }
});
