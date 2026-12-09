import { AxeBuilder } from '@axe-core/playwright';
import type { Page } from '@playwright/test';

import { expect, test } from './fixtures.js';
import { restartApi } from './helpers/stack.js';
import {
  DESKTOP,
  MOBILE,
  type Session,
  pageAs,
  sessionOf,
  setLanguage,
  walkinViolations,
} from './helpers/walkin.js';

// add-service-prices group 10 (10.1 – 10.3) — Settings › Prices end to end on the stack (AD-CMP-13 ·
// P2.PRC.02 / 04 / 05 · owner SP1 = C · AD-PERM-02 · AD-STATE-04 · AD-QA-01 · CG-TEST-06). Elements by test id
// or role, never by text; the texts checked are the English ones the spec names. The stack runs on the real
// clock: "tomorrow" is the date the editor's "Change prices from" box shows. Every flow ends with its
// scheduled grid withdrawn, so the fixture prices (B3 Haircut 8,000, Ko Aung 10,000) are back for the next.
// Code requests in this file: 3 (U Kyaw Zin, Ma Hnin, Ko Aung), verifies: 3 (≤ 8 each — e2e/README.md).

test.describe.configure({ mode: 'serial' });

const EMAIL = {
  kyawZin: 'kyawzin@point.test',
  hnin: 'hnin@point.test',
  aung: 'aung@point.test',
} as const;
const HAIRCUT = '0199a3f2-0000-7000-8005-000000000001';
const WCAG_21_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

let kyawZin: Session;
let hnin: Session;
let aung: Session;

test.beforeAll(async ({ playwright }) => {
  // Empties the per-IP code-sign-in limiter before this file's 3 code requests (e2e/README.md).
  await restartApi(playwright);
  for (const email of Object.values(EMAIL)) setLanguage(email, 'en');
  kyawZin = await sessionOf(playwright, EMAIL.kyawZin);
  hnin = await sessionOf(playwright, EMAIL.hnin);
  aung = await sessionOf(playwright, EMAIL.aung);
});
test.beforeEach(() => {
  walkinViolations.length = 0;
});
test.afterEach(() => {
  expect(walkinViolations, 'securitypolicyviolation events').toStrictEqual([]);
});

const WCAG_VIOLATIONS = async (page: Page): Promise<string[]> => {
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG_21_AA).analyze();
  return violations.map(
    ({ id, nodes }) => `${id}: ${nodes.map(({ target }) => target.join(' ')).join(' | ')}`,
  );
};

/** Settings › Prices → Point 3.0 → Haircut. */
async function openHaircutAtB3(page: Page): Promise<void> {
  await page.goto('/settings/prices');
  await page.getByRole('radio', { name: 'Point 3.0' }).click();
  // The branch lives in the address and the service links are built from it: follow a link only once the page has
  // moved to Point 3.0, or the click lands on the previous branch's grid (CI run 48212182748: the copy ran into B1).
  await expect(page.getByRole('radio', { name: 'Point 3.0' })).toBeChecked();
  await page.getByRole('link', { name: 'Haircut' }).click();
  await expect(page.getByTestId('price-grid-current')).toBeVisible();
}
const shopField = (page: Page) => page.getByRole('textbox', { name: 'Shop' });
const tomorrowOf = async (page: Page) =>
  page.getByRole('textbox', { name: 'Change prices from' }).inputValue();

test.describe('add-service-prices · Settings › Prices end to end', () => {
  test('10.1 — U Kyaw Zin sets B3 Haircut 9,000 from tomorrow, sees it beside the current 8,000, withdraws it after the confirmation (1280 × 800 EN, 360 × 800 MM)', async ({
    browser,
  }) => {
    const { context, page } = await pageAs(browser, kyawZin, DESKTOP);
    await openHaircutAtB3(page);
    await expect(page.getByTestId('price-grid-current').getByText('8,000 Ks')).toBeVisible();

    await page.getByTestId('prices-change').click();
    await expect(page.getByTestId('price-edit')).toBeVisible();
    const from = await tomorrowOf(page);
    await shopField(page).fill('9000');
    const saved = page.waitForResponse(
      (res) =>
        res.request().method() === 'PUT' && res.url().endsWith(`/services/${HAIRCUT}/prices`),
    );
    await page.getByTestId('price-save').click();
    expect((await saved).status()).toBe(200);
    const scheduled = page.locator('[data-testid^="price-grid-2"]');
    await expect(scheduled).toHaveCount(1);
    await expect(scheduled.getByText('9,000 Ks')).toBeVisible();
    await expect(scheduled.getByText(`From ${from}`)).toBeVisible();
    await expect(page.getByTestId('price-grid-current').getByText('8,000 Ks')).toBeVisible();

    // The same page in Myanmar at phone width: nothing scrolls sideways.
    const phone = await pageAs(browser, kyawZin, MOBILE);
    setLanguage(EMAIL.kyawZin, 'my');
    await phone.page.goto(`/settings/prices/${HAIRCUT}`);
    await expect(phone.page.getByTestId('price-grid-current')).toBeVisible();
    expect(
      await phone.page.evaluate('document.documentElement.scrollWidth <= window.innerWidth'),
    ).toBe(true);
    setLanguage(EMAIL.kyawZin, 'en');
    await phone.context.close();

    await scheduled.getByRole('button', { name: 'Withdraw' }).click();
    const withdrawn = page.waitForResponse(
      (res) => res.request().method() === 'POST' && res.url().endsWith('/prices/withdraw'),
    );
    await page.getByRole('button', { name: 'Withdraw prices' }).click();
    expect((await withdrawn).status()).toBe(200);
    await expect(page.locator('[data-testid^="price-grid-2"]')).toHaveCount(0);
    await context.close();
  });

  test('10.2 — U Kyaw Zin copies B2 into B3 for tomorrow through the confirmation naming Ko Aung 10,000 Ks, then gives Ko Min 9,000 and saves (1280 × 800 EN)', async ({
    browser,
  }) => {
    const { context, page } = await pageAs(browser, kyawZin, DESKTOP);
    await openHaircutAtB3(page);
    await page.getByTestId('prices-change').click();
    await expect(page.getByTestId('price-edit')).toBeVisible();

    await page.getByRole('button', { name: 'Copy from branch…' }).click();
    await page.getByRole('menuitem', { name: 'Point 2.0' }).click();
    const items = page.getByTestId('copy-items');
    await expect(items.getByRole('listitem')).toHaveText(['Ko Aung 10,000 Ks']);
    const copied = page.waitForResponse(
      (res) => res.request().method() === 'POST' && res.url().endsWith('/prices/copy'),
    );
    await page.getByRole('button', { name: 'Copy prices' }).click();
    expect((await copied).status()).toBe(200);
    const scheduled = page.locator('[data-testid^="price-grid-2"]');
    await expect(scheduled.getByText('7,000 Ks')).toBeVisible();
    await expect(scheduled.getByText('Ko Aung')).toHaveCount(0);

    // Ko Min gets his own price from the same date.
    await page.getByTestId('prices-change').click();
    await expect(page.getByTestId('price-edit')).toBeVisible();
    await expect(shopField(page)).toHaveValue('7,000');
    await page.getByRole('textbox', { name: 'Ko Min', exact: true }).fill('9000');
    const saved = page.waitForResponse(
      (res) =>
        res.request().method() === 'PUT' && res.url().endsWith(`/services/${HAIRCUT}/prices`),
    );
    await page.getByTestId('price-save').click();
    expect((await saved).status()).toBe(200);
    await expect(scheduled.getByText('9,000 Ks')).toBeVisible();

    // Withdraw the scheduled grid (P2.PRC.05). It archives the rows that start tomorrow — Shop 7,000 and
    // Ko Min 9,000 — and re-opens the Shop row. Ko Aung's 10,000 row only ENDS today (the copy stopped it): "a
    // key that only ends on effective_from − 1 day is left as it is", so the page keeps one scheduled grid
    // from tomorrow with the Shop 8,000 alone, and only a new write brings Ko Aung's price back.
    await scheduled.getByRole('button', { name: 'Withdraw' }).click();
    const withdrawn = page.waitForResponse(
      (res) => res.request().method() === 'POST' && res.url().endsWith('/prices/withdraw'),
    );
    await page.getByRole('button', { name: 'Withdraw prices' }).click();
    expect((await withdrawn).status()).toBe(200);
    await expect(scheduled.getByText('9,000 Ks')).toHaveCount(0);
    await expect(scheduled.getByText('7,000 Ks')).toHaveCount(0);
    await expect(scheduled.getByText('Ko Min')).toHaveCount(0);
    await expect(scheduled.getByText('Ko Aung')).toHaveCount(0);
    await expect(scheduled.getByText('8,000 Ks')).toBeVisible();
    await context.close();
  });

  test('10.3 — Ma Hnin sees the page read-only; Ko Aung sees no Prices item and the 403 page by address; axe on /settings/prices and the price page', async ({
    browser,
  }) => {
    const manager = await pageAs(browser, hnin, DESKTOP);
    await manager.page.goto('/settings/prices');
    await expect(manager.page.getByTestId('prices-list')).toBeVisible();
    expect(await WCAG_VIOLATIONS(manager.page)).toStrictEqual([]);
    await manager.page.getByRole('link', { name: 'Haircut' }).click();
    await expect(manager.page.getByTestId('price-grid-current')).toBeVisible();
    await expect(manager.page.getByTestId('prices-change')).toHaveCount(0);
    await expect(manager.page.getByRole('button', { name: 'Copy from branch…' })).toHaveCount(0);
    await expect(manager.page.getByRole('button', { name: 'Withdraw' })).toHaveCount(0);
    expect(await WCAG_VIOLATIONS(manager.page)).toStrictEqual([]);
    await manager.context.close();

    const barber = await pageAs(browser, aung, MOBILE);
    await barber.page.goto('/more');
    await expect(barber.page.getByTestId('more')).toBeVisible();
    await expect(barber.page.getByTestId('more-settings-prices')).toHaveCount(0);
    await barber.page.goto(`/settings/prices/${HAIRCUT}`);
    await expect(barber.page.getByTestId('refused-page')).toBeVisible();
    await expect(barber.page.getByTestId('prices-panel')).toHaveCount(0);
    await barber.context.close();
  });
});
