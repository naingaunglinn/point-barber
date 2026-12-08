import { AxeBuilder } from '@axe-core/playwright';
import type { APIRequestContext, Page } from '@playwright/test';

import { expect, test } from './fixtures.js';
import { pdfText } from './helpers/pdf.js';
import { restartApi } from './helpers/stack.js';
import {
  DESKTOP,
  MOBILE,
  PEOPLE,
  type Session,
  apiAs,
  clearOpenVisits,
  nextReceipt,
  pageAs,
  sessionOf,
  setLanguage,
  walkinViolations,
} from './helpers/walkin.js';

// add-price-override task 5.1 (AD-POS-07 / 10 · AD-QA-03 · AD-A11Y · owner PO1 / PO2 ★) — a price change end to
// end on the stack, in Myanmar and English. Ko Aung (a B3 barber, 360 × 800, Haircut 10,000 — his own price) starts a
// walk-in; Ma Hnin (the B3 manager, 1280 × 800) opens the sale by its link, changes the Haircut to 8,000 with a
// reason and axe checks the dialog; Ko Aung's screen, after a refetch, shows the struck-through list price, the
// charged price, "Price changed" and the reason and no control; he takes Cash 8,000 and finishes, and the
// receipt PDF prints 8,000 and never 10,000. Elements by test id or role, never by text (CG-TEST-06); the Finish
// button's amount is read in English only (the Myanmar UI writes its own digits).
// Code requests in this file: 2, verifies: 2 (≤ 8 each — e2e/README.md).

test.describe.configure({ mode: 'serial' });

const WCAG_21_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const REASON = 'Customer complaint — uneven fringe';

let aung: Session;
let hnin: Session;
let aungApi: APIRequestContext;

test.beforeAll(async ({ playwright }) => {
  // Empties the per-IP code-sign-in limiter before this file's 2 code requests (e2e/README.md).
  await restartApi(playwright);
  aung = await sessionOf(playwright, PEOPLE.aung);
  hnin = await sessionOf(playwright, PEOPLE.hnin);
  aungApi = await apiAs(playwright, aung);
});

test.afterEach(() => {
  try {
    expect(walkinViolations, 'securitypolicyviolation events').toStrictEqual([]);
  } finally {
    walkinViolations.length = 0;
  }
});

test.afterAll(async () => {
  await aungApi.dispose();
});

/** axe over the page once every finite animation has ended (the dialog fades in over its overlay). */
async function violations(page: Page): Promise<string[]> {
  await page.evaluate(async () => {
    const running = document
      .getAnimations()
      .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity);
    await Promise.all(running.map((animation) => animation.finished.catch(() => undefined)));
  });
  const { violations: found } = await new AxeBuilder({ page }).withTags(WCAG_21_AA).analyze();
  return found.map(
    ({ id, nodes }) => `${id}: ${nodes.map(({ target }) => target.join(' ')).join(' | ')}`,
  );
}

for (const [name, language] of [
  ['EN', 'en'],
  ['MM', 'my'],
] as const) {
  test(`5.1 Ma Hnin lowers Ko Aung's Haircut to 8,000 — ${name}`, async ({ browser }) => {
    setLanguage(PEOPLE.aung, language);
    setLanguage(PEOPLE.hnin, language);
    await clearOpenVisits(aungApi);
    const phone = await pageAs(browser, aung, MOBILE);
    const laptop = await pageAs(browser, hnin, DESKTOP);

    // Ko Aung starts a walk-in with the Haircut chip (his own price, 10,000).
    await phone.page.goto('/visits/new');
    await phone.page.getByTestId('arrival-walk-in').click();
    await phone.page.getByTestId('start-chips').getByRole('button').first().click();
    await phone.page.getByTestId('start-submit').click();
    await expect(phone.page.getByTestId('visit-in-progress')).toBeVisible();
    await expect(phone.page.getByTestId('price-change')).toHaveCount(0);
    const link = new URL(phone.page.url()).pathname;

    // Ma Hnin opens the sale by its link and changes the price.
    await laptop.page.goto(link);
    await expect(laptop.page.getByTestId('visit-in-progress')).toBeVisible();
    await laptop.page.getByTestId('price-change').click();
    const dialog = laptop.page.getByRole('alertdialog');
    const save = dialog.getByRole('button').last();
    await expect(dialog.getByTestId('price-list')).toBeVisible();
    await expect(save).toBeDisabled();
    expect(await violations(laptop.page), 'axe violations of the dialog').toStrictEqual([]);
    await dialog.getByTestId('price-amount').locator('input').fill('8000');
    await expect(save).toBeDisabled();
    await dialog.getByRole('textbox').last().fill(REASON);
    await expect(save).toBeEnabled();
    await save.click();
    await expect(dialog).toHaveCount(0);
    await expect(laptop.page.getByTestId('line-list-price')).toBeVisible();
    await expect(laptop.page.getByTestId('line-price-reason')).toHaveText(REASON);

    // Ko Aung's screen, after a refetch: the change and no control.
    await phone.page.reload();
    await expect(phone.page.getByTestId('line-list-price')).toBeVisible();
    await expect(phone.page.getByTestId('line-price-changed')).toBeVisible();
    await expect(phone.page.getByTestId('line-price-reason')).toHaveText(REASON);
    await expect(phone.page.getByTestId('price-change')).toHaveCount(0);

    // Cash 8,000 and Finish; the receipt prints the charged price only.
    await phone.page.getByTestId('visit-done').click();
    await expect(phone.page.getByTestId('checkout')).toBeVisible();
    await phone.page.getByTestId('pay-CASH').click();
    const finish = phone.page.getByTestId('finish-submit');
    await expect(finish).toBeVisible();
    if (language === 'en') await expect(finish).toContainText('8,000');
    const expected = await nextReceipt(aungApi, 'sale');
    const pdf = phone.page.waitForResponse((res) => res.url().includes('/receipt?format=pdf'));
    await finish.click();
    await expect(phone.page.getByTestId('success-number')).toHaveText(expected);
    const answer = await pdf;
    expect(answer.status()).toBe(200);
    // The page reads the file as a Blob, so the response body is empty to the inspector; read it again.
    const file = await phone.context.request.get(answer.url());
    expect(file.status()).toBe(200);
    const text = await pdfText(await file.body());
    expect(text).toContain('8,000');
    expect(text).not.toContain('10,000');
    await phone.context.close();
    await laptop.context.close();
  });
}
