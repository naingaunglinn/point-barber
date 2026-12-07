import { AxeBuilder } from '@axe-core/playwright';
import type { Page } from '@playwright/test';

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

// add-reports-operations tasks 8.3 and 8.4 (and AD-QA-03 for the two screens) — the report screens of ⑨ Bookings &
// customers and ⑩ Stock end to end on the stack (P8.RPT.10 / .11 · AD-RPT-01 · AD-RPT-04 rows 9 and 10 · AD-QA-01 ·
// AD-QA-03 · AD-NAV-02): Ma Hnin (Manager of B3) opens ⑨ on Today at 1280 × 800, sees the summary cards and turns
// compare on (the second request carries `compare=true` and is answered 200), and opens ⑩ at 360 × 800 in Myanmar, where
// the screen is a column of cards without a sideways scroll and has no compare switch; axe finds nothing on either;
// Ko Aung (Barber) has no Reports item and /reports is the no-access page. The figures of the design's scenario rows
// (5 bookings and ▲ 400 %; Low stock chips and in transit 2) are those of the integration and component tests: the stack
// holds only the fixture people, so this file proves the screens work on it, not the numbers. Elements by test id or
// role, never by text (CG-TEST-06). Code requests in this file: 2, verifies: 2 (≤ 8 each — e2e/README.md).

test.describe.configure({ mode: 'serial' });

const WCAG_21_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
let hnin: Session;
let aung: Session;

test.beforeAll(async ({ playwright }) => {
  await restartApi(playwright);
  hnin = await sessionOf(playwright, PEOPLE.hnin);
  aung = await sessionOf(playwright, PEOPLE.aung);
});
test.beforeEach(() => {
  walkinViolations.length = 0;
});
test.afterEach(() => {
  expect(walkinViolations, 'securitypolicyviolation events').toStrictEqual([]);
});
test.afterAll(() => {
  // Both accounts back to the seed's language (none — the system default), as global-setup left them.
  sql(`UPDATE users SET ui_language = NULL WHERE email IN ('${PEOPLE.hnin}', '${PEOPLE.aung}');`);
});

async function axeViolations(page: Page): Promise<string[]> {
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG_21_AA).analyze();
  return violations.map(
    ({ id, nodes }) => `${id}: ${nodes.map(({ target }) => target.join(' ')).join(' | ')}`,
  );
}

/** The screen has loaded: its "Generated …" line is there. */
async function loaded(page: Page): Promise<void> {
  await expect(page.getByTestId('report-generated')).toBeVisible();
}

test.describe('8.3 the ⑨ screen', () => {
  test('Ma Hnin opens ⑨ on Today and turns compare on (1280 × 800, English)', async ({
    browser,
  }) => {
    setLanguage(PEOPLE.hnin, 'en');
    const { context, page } = await pageAs(browser, hnin, DESKTOP);
    try {
      const first = page.waitForResponse(
        (res) => res.url().includes('/api/v1/reports/bookings-customers?') && res.status() === 200,
      );
      await page.goto('/reports/bookings-customers');
      const request = new URL((await first).url());
      expect(request.searchParams.get('from')).toBe(request.searchParams.get('to'));
      expect(request.searchParams.get('compare')).toBeNull();
      await loaded(page);
      await expect(page.getByTestId('report-bookings_customers')).toBeVisible();
      await expect(page.locator('[data-slot="kpi-tile"]').first()).toBeVisible();
      expect(await axeViolations(page)).toStrictEqual([]);

      const compared = page.waitForResponse(
        (res) =>
          res.url().includes('compare=true') && res.url().includes('/reports/bookings-customers'),
      );
      await page.getByTestId('report-compare').click();
      expect((await compared).status()).toBe(200);
      await expect(page).toHaveURL(/compare=true/);
      await loaded(page);
    } finally {
      await context.close();
    }
  });

  test('the report menu: Ma Hnin has Reports and the page lists ⑨ and ⑩; Ko Aung has no item and /reports is the no-access page', async ({
    browser,
  }) => {
    setLanguage(PEOPLE.hnin, 'en');
    const manager = await pageAs(browser, hnin, DESKTOP);
    try {
      await manager.page.goto('/reports');
      await expect(manager.page.getByTestId('reports-catalogue')).toBeVisible();
      await expect(manager.page.getByTestId('report-card-bookings_customers')).toBeVisible();
      await expect(manager.page.getByTestId('report-card-stock')).toBeVisible();
      await expect(manager.page.locator('a[href="/reports"]').first()).toBeVisible();
    } finally {
      await manager.context.close();
    }
    const barber = await pageAs(browser, aung, DESKTOP);
    try {
      await barber.page.goto('/reports');
      await expect(barber.page.getByTestId('refused-page')).toBeVisible();
      await expect(barber.page.locator('a[href="/reports"]')).toHaveCount(0);
    } finally {
      await barber.context.close();
    }
  });
});

test.describe('8.4 the ⑩ screen', () => {
  test('Ma Hnin opens ⑩ at 360 × 800 in Myanmar: the cards, no compare switch, no sideways scroll, axe clean', async ({
    browser,
  }) => {
    setLanguage(PEOPLE.hnin, 'my');
    const { context, page } = await pageAs(browser, hnin, MOBILE);
    try {
      const answered = page.waitForResponse(
        (res) => res.url().includes('/api/v1/reports/stock?') && res.status() === 200,
      );
      await page.goto('/reports/stock');
      await answered;
      await loaded(page);
      await expect(page.getByTestId('report-stock')).toBeVisible();
      // The seven summary cards of ⑩; the screen has no compare switch (⑩ takes none).
      await expect(page.locator('[data-slot="kpi-tile"]')).toHaveCount(7);
      await expect(page.getByTestId('report-compare')).toHaveCount(0);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
      expect(await axeViolations(page)).toStrictEqual([]);
    } finally {
      await context.close();
    }
  });
});
