import { AxeBuilder } from '@axe-core/playwright';
import type { APIRequestContext, Page } from '@playwright/test';
import { z } from 'zod';

import { expect, test } from './fixtures.js';
import { readJson } from './helpers/json.js';
import { APP_HEADERS } from './helpers/sign-in.js';
import { restartApi, sql } from './helpers/stack.js';
import {
  DESKTOP,
  MOBILE,
  PEOPLE,
  type Session,
  apiAs,
  clearOpenVisits,
  pageAs,
  sessionOf,
  setLanguage,
  walkinViolations,
} from './helpers/walkin.js';

// add-commission-estimate tasks 3.10 – 3.12 (AD-POS-07 · AD-TODAY-01 · AD-PERM-05 · D-DSH-03 · AD-A11Y-01 – 04 ·
// CG-TEST-06) — the barber's own figures end to end on the stack. Ko Aung is a B3 barber on "Point ပုံမှန်" (15 % up
// to 2,250,000, 20 % above). Set-up by SQL (test set-up only): his all-branch assignment when he has none, and one
// FINISHED service sale of 2,300,000 on the first of the month, so his month is above the threshold whatever the other
// specs finished before. U Kyaw Zin turns the flag with PATCH /v1/employees/{id}; Ma Hnin (Manager, no
// `employee.earnings_update`) never sees a figure. Every expectation is computed from the figures the API gives
// before the sale (`GET /v1/me/earnings`), the sale's own lines (SQL) and the tier table above, because the clock
// is real and the other specs also finish Ko Aung's sales. Elements by test id or role, never by text; amounts are
// compared in English only (the Myanmar UI writes its own digits), the Myanmar run checks the unit word.
// Departures from the spec scenario, recorded in the PR: the walk-in catalogue gives Ko Aung Haircut + Shave +
// Hair wash (the sale lines take no variant yet), so the sale is that sum, not Hair colour 30,000, and with the month
// above the threshold the estimate is 20 % of it; the flag switched from another session is shown on the Today tile,
// because only `/me` is refetched on `session.updated` and the checkout reads the sale it has already loaded.
// Code requests in this file: 3 (Ko Aung, Ma Hnin, U Kyaw Zin), verifies: 3 (≤ 8 each — e2e/README.md).

test.describe.configure({ mode: 'serial' });

const WCAG_21_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const ZIN = 'kyawzin@point.test';
const THRESHOLD = 2_250_000;
const SEEDED_MONTH_BASE = 2_300_000;

const earningsBody = z.object({
  today_sales_amount: z.number(),
  month_sales_amount: z.number(),
  commission_estimate_amount: z.number().nullable(),
});
const saleBody = z.object({
  commission_estimate: z
    .object({
      estimate_amount: z.number(),
      base_amount: z.number(),
      month_to_date_base_amount: z.number(),
    })
    .nullable(),
});

let aung: Session;
let hnin: Session;
let zin: Session;
let aungApi: APIRequestContext;
let hninApi: APIRequestContext;
let zinApi: APIRequestContext;
let aungId = '';

/** The tier table of "Point ပုံမှန်": the commission of a month base, half-up on the total (D-COM-02). */
const tiers = (base: number): number =>
  Math.floor((Math.min(base, THRESHOLD) * 15 + Math.max(base - THRESHOLD, 0) * 20 + 50) / 100);
/** `1,234,567` — the app's English digits; the amount is a whole word of the text, never part of a longer figure. */
const grouped = (amount: number): string => amount.toLocaleString('en-US');
const amountIn = (amount: number): RegExp => new RegExp(`(?<![\\d,])${grouped(amount)}(?![\\d,])`);

async function setFlag(on: boolean): Promise<void> {
  const res = await zinApi.patch(`/api/v1/employees/${aungId}`, {
    headers: APP_HEADERS,
    data: { show_own_earnings: on },
  });
  expect(res.status(), 'PATCH show_own_earnings').toBe(200);
}

async function earningsOf(api: APIRequestContext): Promise<z.infer<typeof earningsBody>> {
  const res = await api.get('/api/v1/me/earnings');
  expect(res.status(), 'GET /v1/me/earnings').toBe(200);
  return readJson(earningsBody, res);
}

/** The set-up rows of the header comment; written only when Ko Aung does not already have them. */
function seed(): void {
  sql(`
DO $seed$
DECLARE
  v_branch uuid; v_code text; v_emp uuid; v_admin uuid; v_service uuid; v_plan uuid;
  v_at timestamptz; v_day date; v_sale uuid := gen_random_uuid(); v_seq int; v_month_base bigint;
BEGIN
  SELECT id, code INTO v_branch, v_code FROM branches WHERE code = 'B3';
  SELECT id INTO v_emp FROM employees WHERE employee_code = 'E004';
  SELECT id INTO v_admin FROM users WHERE email = '${ZIN}';
  SELECT id INTO v_service FROM services WHERE name_en = 'Haircut' ORDER BY created_at LIMIT 1;
  SELECT id INTO v_plan FROM commission_plans WHERE name_mm = 'Point ပုံမှန်' LIMIT 1;
  IF v_plan IS NULL THEN RAISE EXCEPTION 'the plan Point ပုံမှန် is missing'; END IF;
  IF NOT EXISTS (SELECT 1 FROM employee_commission_plans
                  WHERE employee_id = v_emp AND archived_at IS NULL AND effective_to IS NULL) THEN
    INSERT INTO employee_commission_plans (id, employee_id, commission_plan_id, branch_id, effective_from, assigned_by_user_id)
    VALUES (gen_random_uuid(), v_emp, v_plan, NULL, DATE '2026-01-01', v_admin);
  END IF;
  v_at := LEAST(((date_trunc('month', now() AT TIME ZONE 'Asia/Yangon') + interval '12 hours') AT TIME ZONE 'Asia/Yangon'),
                now() - interval '1 minute');
  v_day := (v_at AT TIME ZONE 'Asia/Yangon')::date;
  SELECT coalesce(sum(si.line_total_amount), 0) INTO v_month_base
    FROM sale_items si JOIN sales s ON s.id = si.sale_id
   WHERE s.status = 2 AND si.line_type = 1 AND si.removed_at IS NULL AND si.performed_by_employee_id = v_emp
     AND s.business_date BETWEEN date_trunc('month', v_day)::date AND v_day;
  IF v_month_base >= ${THRESHOLD} THEN RETURN; END IF;
  INSERT INTO receipt_counters (branch_id, kind, receipt_year, receipt_month, last_seq, updated_at)
  VALUES (v_branch, 1, extract(year FROM v_day)::int, extract(month FROM v_day)::int, 1, now())
  ON CONFLICT (branch_id, kind, receipt_year, receipt_month)
  DO UPDATE SET last_seq = receipt_counters.last_seq + 1, updated_at = now()
  RETURNING last_seq INTO v_seq;
  INSERT INTO sales (id, client_request_id, branch_id, status, subtotal_amount, total_amount)
  VALUES (v_sale, gen_random_uuid(), v_branch, 1, ${SEEDED_MONTH_BASE}, ${SEEDED_MONTH_BASE});
  INSERT INTO sale_items (id, sale_id, sort_order, line_type, service_id, performed_by_employee_id,
                          description_mm, list_price_amount, unit_price_amount)
  VALUES (gen_random_uuid(), v_sale, 1, 1, v_service, v_emp, 'Seeded month base', ${SEEDED_MONTH_BASE}, ${SEEDED_MONTH_BASE});
  UPDATE sales SET status = 2,
         receipt_number = v_code || '-' || extract(year FROM v_day)::int || '-' || upper(to_char(v_day, 'MON')) || '-' || lpad(v_seq::text, 5, '0'),
         receipt_year = extract(year FROM v_day)::int, receipt_month = extract(month FROM v_day)::int, receipt_seq = v_seq,
         finished_at = v_at, finished_by_user_id = v_admin, business_date = v_day
   WHERE id = v_sale;
END
$seed$;`);
}

/** The base of the sale: Ko Aung's SERVICE lines, from the rows (the walk-in catalogue sets them). */
function baseOfSale(saleId: string): number {
  return Number(
    sql(
      `SELECT coalesce(sum(line_total_amount), 0) FROM sale_items
        WHERE sale_id = '${saleId}' AND line_type = 1 AND removed_at IS NULL AND performed_by_employee_id = '${aungId}';`,
    ).trim(),
  );
}

const saleIdOf = (page: Page): string => new URL(page.url()).pathname.split('/').pop() ?? '';

/** START with the first three chips (Haircut, Shave, Hair wash), then Done → the checkout; returns the sale id. */
async function toCheckout(page: Page): Promise<string> {
  await page.goto('/visits/new');
  await page.getByTestId('arrival-walk-in').click();
  await expect(page.getByTestId('start-chips')).toBeVisible();
  for (const index of [0, 1, 2]) {
    await page.getByTestId('start-chips').getByRole('button').nth(index).click();
  }
  await page.getByTestId('start-submit').click();
  await expect(page.getByTestId('visit-in-progress')).toBeVisible();
  await page.getByTestId('visit-done').click();
  await expect(page.getByTestId('checkout')).toBeVisible();
  return saleIdOf(page);
}

/** axe over the page once every finite animation has ended. */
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

/** AD-A11Y-04: the page never scrolls sideways. */
async function noSideScroll(page: Page): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, 'horizontal overflow in px').toBeLessThanOrEqual(0);
}

test.beforeAll(async ({ playwright }) => {
  // Empties the per-IP code-sign-in limiter before this file's 3 code requests (e2e/README.md).
  await restartApi(playwright);
  aung = await sessionOf(playwright, PEOPLE.aung);
  hnin = await sessionOf(playwright, PEOPLE.hnin);
  zin = await sessionOf(playwright, ZIN);
  aungApi = await apiAs(playwright, aung);
  hninApi = await apiAs(playwright, hnin);
  zinApi = await apiAs(playwright, zin);
  aungId = sql(`SELECT id FROM employees WHERE employee_code = 'E004';`).trim();
  seed();
});

test.beforeEach(async () => {
  walkinViolations.length = 0;
  await clearOpenVisits(aungApi);
});

test.afterEach(() => {
  try {
    expect(walkinViolations, 'securitypolicyviolation events').toStrictEqual([]);
  } finally {
    walkinViolations.length = 0;
  }
});

test.afterAll(async () => {
  await setFlag(false);
  await aungApi.dispose();
  await hninApi.dispose();
  await zinApi.dispose();
});

test('3.10 flag OFF — no line, no tile, no menu item, no page (phone)', async ({ browser }) => {
  await setFlag(false);
  setLanguage(PEOPLE.aung, 'en');
  const phone = await pageAs(browser, aung, MOBILE);
  const { page } = phone;
  await toCheckout(page);
  await expect(page.getByTestId('commission-estimate')).toHaveCount(0);
  await expect(page.getByTestId('checkout-total')).toBeVisible();
  await page.goto('/today');
  await expect(page.getByTestId('today')).toBeVisible();
  await expect(page.getByTestId('earnings-tile')).toHaveCount(0);
  await page.goto('/more');
  await expect(page.getByTestId('more-my-earnings')).toHaveCount(0);
  await page.goto('/me/earnings');
  await expect(page.getByTestId('earnings-forbidden')).toBeVisible();
  expect((await aungApi.get('/api/v1/me/earnings')).status()).toBe(403);
  await phone.context.close();
});

test('3.10 + 3.11 flag ON — the line, the breakdown, the tile; Ma Hnin sees none of it (phone and desktop)', async ({
  browser,
}) => {
  await setFlag(true);
  setLanguage(PEOPLE.aung, 'en');
  setLanguage(PEOPLE.hnin, 'en');
  const before = await earningsOf(aungApi);
  expect(
    before.month_sales_amount,
    'the seeded month is above the threshold',
  ).toBeGreaterThanOrEqual(THRESHOLD);
  const phone = await pageAs(browser, aung, MOBILE);
  const laptop = await pageAs(browser, hnin, DESKTOP);

  // The tile before the sale: today's sales and the month's estimate with the words "final at month end".
  await phone.page.goto('/today');
  const tile = phone.page.getByTestId('earnings-tile');
  await expect(tile).toBeVisible();
  await expect(tile).toHaveAttribute('aria-live', 'polite');
  await expect(phone.page.getByTestId('earnings-tile-today')).toContainText(
    amountIn(before.today_sales_amount),
  );
  await expect(phone.page.getByTestId('earnings-tile-estimate')).toContainText(
    amountIn(tiers(before.month_sales_amount)),
  );
  await noSideScroll(phone.page);
  expect(await violations(phone.page), 'axe violations of the Today tile').toStrictEqual([]);

  // The checkout: section 5 between the total and the payment.
  const saleId = await toCheckout(phone.page);
  const base = baseOfSale(saleId);
  expect(base).toBeGreaterThan(0);
  const estimate = tiers(before.month_sales_amount + base) - tiers(before.month_sales_amount);
  const section = phone.page.getByTestId('commission-estimate');
  await expect(section).toBeVisible();
  await expect(phone.page.getByTestId('commission-estimate-line')).toContainText(
    amountIn(estimate),
  );
  const order = await phone.page.evaluate(() => {
    const position = (id: string): number => {
      const node = document.querySelector(`[data-testid="${id}"]`);
      const total = document.querySelector('[data-testid="checkout-total"]');
      if (node === null || total === null) return Number.NaN;
      return total.compareDocumentPosition(node);
    };
    const line = document.querySelector('[data-testid="commission-estimate"]');
    const pay = document.querySelector('[data-testid="pay-CASH"]');
    return {
      afterTotal: position('commission-estimate') & Node.DOCUMENT_POSITION_FOLLOWING,
      beforePayment:
        line !== null && pay !== null
          ? line.compareDocumentPosition(pay) & Node.DOCUMENT_POSITION_FOLLOWING
          : 0,
    };
  });
  expect(order.afterTotal, 'the line follows the total').not.toBe(0);
  expect(order.beforePayment, 'the payment follows the line').not.toBe(0);

  // "How is this calculated?" opens from the keyboard and shows this sale, the month so far and the estimate.
  const summary = phone.page.getByTestId('commission-estimate-help').locator('summary');
  await summary.focus();
  await phone.page.keyboard.press('Enter');
  await expect(phone.page.getByTestId('commission-estimate-help')).toHaveAttribute('open', '');
  await expect(phone.page.getByTestId('commission-estimate-base')).toContainText(amountIn(base));
  await expect(phone.page.getByTestId('commission-estimate-month')).toContainText(
    amountIn(before.month_sales_amount),
  );
  await expect(phone.page.getByTestId('commission-estimate-amount')).toContainText(
    amountIn(estimate),
  );
  await noSideScroll(phone.page);
  expect(await violations(phone.page), 'axe violations of the checkout line').toStrictEqual([]);

  // The sale answer: the performer's estimate; Ma Hnin's answer and screen hold none (3.11).
  const own = await readJson(saleBody, await aungApi.get(`/api/v1/sales/${saleId}`));
  expect(own.commission_estimate?.estimate_amount).toBe(estimate);
  const managers = await readJson(saleBody, await hninApi.get(`/api/v1/sales/${saleId}`));
  expect(managers.commission_estimate).toBeNull();
  await laptop.page.goto(`/sales/${saleId}`);
  await expect(laptop.page.getByTestId('checkout')).toBeVisible();
  await expect(laptop.page.getByTestId('commission-estimate')).toHaveCount(0);
  await laptop.page.goto('/today');
  await expect(laptop.page.getByTestId('today')).toBeVisible();
  await expect(laptop.page.getByTestId('earnings-tile')).toHaveCount(0);
  await laptop.page.getByTestId('user-menu-toggle').click();
  await expect(laptop.page.getByTestId('user-menu-sign-out')).toBeVisible();
  await expect(laptop.page.getByTestId('user-menu-my-earnings')).toHaveCount(0);
  expect((await hninApi.get('/api/v1/me/earnings')).status()).toBe(403);

  // Finish with cash: the tile counts the sale (today and the month's estimate).
  await phone.page.getByTestId('pay-CASH').click();
  await phone.page.getByTestId('finish-submit').click();
  await expect(phone.page.getByTestId('success-number')).toBeVisible();
  await phone.page.goto('/today');
  await expect(phone.page.getByTestId('earnings-tile-today')).toContainText(
    amountIn(before.today_sales_amount + base),
  );
  await expect(phone.page.getByTestId('earnings-tile-estimate')).toContainText(
    amountIn(tiers(before.month_sales_amount + base)),
  );

  // The menu item: in the More list on the phone, in the user menu on the desktop.
  await phone.page.goto('/more');
  await expect(phone.page.getByTestId('more-my-earnings')).toBeVisible();
  const desktop = await pageAs(browser, aung, DESKTOP);
  await desktop.page.goto('/today');
  await desktop.page.getByTestId('user-menu-toggle').click();
  await expect(desktop.page.getByTestId('user-menu-my-earnings')).toBeVisible();

  // My earnings: the month figures, axe clean, no sideways scroll.
  await phone.page.goto('/me/earnings');
  await expect(phone.page.getByTestId('earnings')).toBeVisible();
  await noSideScroll(phone.page);
  expect(await violations(phone.page), 'axe violations of My earnings').toStrictEqual([]);
  await desktop.context.close();
  await phone.context.close();
  await laptop.context.close();
});

test('3.10 Myanmar — the line carries the unit word and the estimate (desktop)', async ({
  browser,
}) => {
  await setFlag(true);
  setLanguage(PEOPLE.aung, 'my');
  const before = await earningsOf(aungApi);
  const desktop = await pageAs(browser, aung, DESKTOP);
  try {
    const saleId = await toCheckout(desktop.page);
    const base = baseOfSale(saleId);
    const estimate = tiers(before.month_sales_amount + base) - tiers(before.month_sales_amount);
    const line = desktop.page.getByTestId('commission-estimate-line');
    await expect(line).toContainText('ကျပ်');
    await expect(line).toContainText(grouped(estimate));
    await desktop.page.getByTestId('commission-estimate-help').locator('summary').click();
    await expect(desktop.page.getByTestId('commission-estimate-amount')).toContainText('ကျပ်');
    expect(await violations(desktop.page), 'axe violations of the Myanmar checkout').toStrictEqual(
      [],
    );
  } finally {
    setLanguage(PEOPLE.aung, 'en');
    await desktop.context.close();
  }
});

test('3.11 the flag is switched on from another session and the Today tile appears without a reload', async ({
  browser,
}) => {
  await setFlag(false);
  setLanguage(PEOPLE.aung, 'en');
  const phone = await pageAs(browser, aung, MOBILE);
  await phone.page.goto('/today');
  await expect(phone.page.getByTestId('today')).toBeVisible();
  await expect(phone.page.getByTestId('earnings-tile')).toHaveCount(0);
  // U Kyaw Zin's session turns the flag on; `session.updated` loads `/me` again and the tile mounts.
  await setFlag(true);
  await expect(phone.page.getByTestId('earnings-tile')).toBeVisible({ timeout: 15_000 });
  await phone.context.close();
});
