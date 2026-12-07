import { AxeBuilder } from '@axe-core/playwright';
import type { APIRequestContext, Page } from '@playwright/test';

import { expect, test } from './fixtures.js';
import { APP_HEADERS } from './helpers/sign-in.js';
import { restartApi, sql } from './helpers/stack.js';
import {
  DESKTOP,
  type Session,
  apiAs,
  pageAs,
  sessionOf,
  setLanguage,
  walkinViolations,
} from './helpers/walkin.js';

// add-product-lines task 7.6 and the reasons-screen half of 8.3 (AD-SET-01 / 04 · AD-QA-03 · design D14 · PL8 ★) —
// U Kyaw Zin (the admin, 1280 × 800 EN) on *Settings › Stock adjustment reasons*: the lock icon is on the reason the
// write-off setting names and that reason offers Rename only; another tab chooses Entry error meanwhile, so the
// screen's old Disable on Entry error is refused with `reason_in_use_by_setting` and the message under the title;
// after a reload the lock has moved to Entry error. The setting goes back to its default through the reset
// endpoint, so a second run starts the same. Elements by test id or role, never by text (CG-TEST-06), except the
// refusal's message. Code requests in this file: 1, verifies: 1 (≤ 8 each — e2e/README.md).

test.describe.configure({ mode: 'serial' });

const KYAW_ZIN = 'kyawzin@point.test';
const KEY = 'stock.refund_damaged_reason_id';
const WCAG_21_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const IN_USE_EN =
  'This reason is used for damaged refunds. Choose another reason in Settings first.';

let admin: Session;
let adminApi: APIRequestContext;
let seededId = '';
let entryErrorId = '';

test.beforeAll(async ({ playwright }) => {
  // Empties the per-IP code-sign-in limiter before this file's code request (e2e/README.md).
  await restartApi(playwright);
  setLanguage(KYAW_ZIN, 'en');
  admin = await sessionOf(playwright, KYAW_ZIN);
  adminApi = await apiAs(playwright, admin);
  // The base-seed reason of the setting's default (P6-RULE-07) and the fixture's Entry error.
  seededId = sql(
    "SELECT id FROM stock_adjustment_reasons WHERE name_en = 'Damaged — customer return' LIMIT 1;",
  ).trim();
  entryErrorId = sql(
    "SELECT id FROM stock_adjustment_reasons WHERE name_en = 'Entry error' ORDER BY created_at LIMIT 1;",
  ).trim();
  expect(seededId).not.toBe('');
  expect(entryErrorId).not.toBe('');
  await resetSetting();
});

test.afterEach(() => {
  try {
    expect(walkinViolations, 'securitypolicyviolation events').toStrictEqual([]);
  } finally {
    walkinViolations.length = 0;
  }
});

test.afterAll(async () => {
  await resetSetting();
  await adminApi.dispose();
});

/** P1.SET.04 through the admin's session: the company value back to its default. */
async function resetSetting(): Promise<void> {
  const res = await adminApi.post(`/api/v1/settings/${KEY}/reset`, {
    headers: APP_HEADERS,
    data: {},
  });
  expect(res.status(), `reset ${KEY}`).toBe(200);
}

async function violations(page: Page): Promise<string[]> {
  const { violations: found } = await new AxeBuilder({ page }).withTags(WCAG_21_AA).analyze();
  return found.map(
    ({ id, nodes }) => `${id}: ${nodes.map(({ target }) => target.join(' ')).join(' | ')}`,
  );
}

test('the lock follows the write-off setting; Disable on the reason it moved to is refused with its message', async ({
  browser,
}) => {
  const { context, page } = await pageAs(browser, admin, DESKTOP);
  await page.goto('/settings/stock-adjustment-reasons');
  await expect(page.getByTestId(`adjustment-reason-row-${seededId}`)).toBeVisible();
  // The default reason is locked: Rename only. Entry error is free: Rename and Disable.
  await expect(page.getByTestId(`adjustment-reason-lock-${seededId}`)).toBeVisible();
  await expect(page.getByTestId(`adjustment-reason-rename-${seededId}`)).toBeVisible();
  await expect(page.getByTestId(`adjustment-reason-toggle-${seededId}`)).toHaveCount(0);
  await expect(page.getByTestId(`adjustment-reason-lock-${entryErrorId}`)).toHaveCount(0);
  await expect(page.getByTestId(`adjustment-reason-toggle-${entryErrorId}`)).toBeVisible();
  expect(await violations(page)).toStrictEqual([]);

  // Another screen picks Entry error (Additional settings › Stock); this list is now out of date.
  const chosen = await adminApi.put(`/api/v1/settings/${KEY}`, {
    headers: APP_HEADERS,
    data: { value: entryErrorId },
  });
  expect(chosen.status()).toBe(200);
  await page.getByTestId(`adjustment-reason-toggle-${entryErrorId}`).click();
  await expect(page.getByTestId('adjustment-reasons-alert')).toContainText(IN_USE_EN);
  // Nothing was disabled: the reason is still offered, with no badge.
  await expect(
    page.getByTestId(`adjustment-reason-row-${entryErrorId}`).locator('..').getByText('Disabled'),
  ).toHaveCount(0);

  // After a reload the lock has moved to Entry error, and the old reason can be disabled again.
  await page.reload();
  await expect(page.getByTestId(`adjustment-reason-lock-${entryErrorId}`)).toBeVisible();
  await expect(page.getByTestId(`adjustment-reason-toggle-${entryErrorId}`)).toHaveCount(0);
  await expect(page.getByTestId(`adjustment-reason-rename-${entryErrorId}`)).toBeVisible();
  await expect(page.getByTestId(`adjustment-reason-lock-${seededId}`)).toHaveCount(0);
  await expect(page.getByTestId(`adjustment-reason-toggle-${seededId}`)).toBeVisible();
  expect(await violations(page)).toStrictEqual([]);
  await context.close();
});
