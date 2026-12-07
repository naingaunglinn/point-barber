import { randomUUID } from 'node:crypto';

import { AxeBuilder } from '@axe-core/playwright';
import type { APIRequestContext, Page } from '@playwright/test';
import { z } from 'zod';

import { expect, test } from './fixtures.js';
import { readJson } from './helpers/json.js';
import { pdfText } from './helpers/pdf.js';
import { APP_HEADERS } from './helpers/sign-in.js';
import { restartApi, sql } from './helpers/stack.js';
import {
  DESKTOP,
  MOBILE,
  PEOPLE,
  type Session,
  apiAs,
  clearOpenVisits,
  giveReason,
  nextReceipt,
  pageAs,
  sessionOf,
  setLanguage,
  walkinViolations,
} from './helpers/walkin.js';

// add-product-lines tasks 8.1 – 8.3 (AD-POS-04 / 06 / 07 / 12 · AD-STK-02 · AD-RCPT-01 · AD-SET-01 · AD-QA-03 ·
// PL1 = A · PL2 ★ · PL9 ★) — products on a sale end to end on the stack. Ko Aung (a B3 barber, Haircut 10,000, his
// own price) adds Pomade (12,000) to a walk-in at 360 × 800 and sells products alone; U Kyaw Zin (the admin,
// 1280 × 800 EN) reads the stock movement of the sale and puts the write-off reason of the Stock group on Entry
// error. Opening stock is made through the API (a manual adjustment as Ma Hnin, the reason id read by SQL), so a
// second run starts from the same quantity: Pomade 5 at B3. The write-off setting goes back to its default
// through the reset endpoint. Elements by test id or role, never by text (CG-TEST-06), bodies through zod.
// Departures: (1) the sale's movement is read from `GET /v1/stock-movements`, as U Kyaw Zin's request — the
// *Movements* screen is add-stock-levels-usage part B2, which is not on `main`; (2) the reasons-screen steps of 8.3
// (the lock icon moving to Entry error, `reason_in_use_by_setting` on Disable) need *Settings › Stock adjustment
// reasons* (add-product-catalogue task 8.2) and task 7.6 of this change, which are not on `main` either; they join
// when those screens land.
// Code requests in this file: 3, verifies: 3 (≤ 8 each — e2e/README.md).

test.describe.configure({ mode: 'serial' });

const KYAW_ZIN = 'kyawzin@point.test';
const WRITE_OFF = 'stock.refund_damaged_reason_id';
const OPENING_POMADE = 5;
const WCAG_21_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

const meSchema = z.object({ branches_in_scope: z.array(z.object({ id: z.string() })) });
const levelsSchema = z.object({
  items: z.array(
    z.object({
      product: z.object({ id: z.string(), name_en: z.string().nullable() }),
      quantity_on_hand: z.number(),
    }),
  ),
});
const movementsSchema = z.object({
  items: z.array(
    z.object({
      movement_type: z.number(),
      quantity_delta: z.number(),
      balance_after: z.number(),
      reference: z.object({ type: z.string(), label: z.string().nullable() }).nullable(),
    }),
  ),
});
const saleSchema = z.object({ id: z.string() });

let aung: Session;
let hnin: Session;
let admin: Session;
let aungApi: APIRequestContext;
let hninApi: APIRequestContext;
let adminApi: APIRequestContext;
let branchId = '';
let pomadeId = '';
let reasonId = '';

test.beforeAll(async ({ playwright }) => {
  // Empties the per-IP code-sign-in limiter before this file's 3 code requests (e2e/README.md).
  await restartApi(playwright);
  setLanguage(KYAW_ZIN, 'en');
  aung = await sessionOf(playwright, PEOPLE.aung);
  hnin = await sessionOf(playwright, PEOPLE.hnin);
  admin = await sessionOf(playwright, KYAW_ZIN);
  aungApi = await apiAs(playwright, aung);
  hninApi = await apiAs(playwright, hnin);
  adminApi = await apiAs(playwright, admin);
  const me = await readJson(meSchema, await hninApi.get('/api/v1/me'));
  branchId = me.branches_in_scope[0]?.id ?? '';
  expect(branchId).not.toBe('');
  const pomade = (await levels()).find((item) => item.product.name_en === 'Pomade');
  pomadeId = pomade?.product.id ?? '';
  expect(pomadeId).not.toBe('');
  reasonId = sql(
    "SELECT id FROM stock_adjustment_reasons WHERE name_en = 'Entry error' ORDER BY created_at LIMIT 1;",
  ).trim();
  expect(reasonId).not.toBe('');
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
  await hninApi.dispose();
  await adminApi.dispose();
});

async function levels() {
  const res = await hninApi.get(`/api/v1/stock-levels?branch_id=${branchId}&limit=100`);
  return (await readJson(levelsSchema, res)).items;
}

/** Brings Pomade at B3 to the opening quantity with one manual adjustment (the ledger is append-only). */
async function resetPomade(): Promise<void> {
  const row = (await levels()).find((item) => item.product.id === pomadeId);
  if (row === undefined) throw new Error('no level row for Pomade');
  const delta = OPENING_POMADE - row.quantity_on_hand;
  if (delta === 0) return;
  const res = await hninApi.post('/api/v1/stock-adjustments', {
    headers: { ...APP_HEADERS, 'Idempotency-Key': randomUUID() },
    data: { branch_id: branchId, product_id: pomadeId, quantity_delta: delta, reason_id: reasonId },
  });
  expect(res.status()).toBe(201);
}

/**
 * axe over the page once every finite animation has ended. A sheet slides and fades in and out over its overlay
 * motion, a toast fades in; while an opacity is below 1, axe blends the muted text of the rows
 * (`--muted-foreground`, 4.74 : 1 on `--background`) with what is behind it and reports a contrast it does not
 * have once the screen is still. Endless animations (a spinner) are not waited for.
 */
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

/** A walk-in with the Haircut chip, up to the in-progress screen. */
async function startWalkIn(page: Page): Promise<void> {
  await page.goto('/visits/new');
  await page.getByTestId('arrival-walk-in').click();
  await expect(page.getByTestId('start-chips')).toBeVisible();
  await page.getByTestId('start-chips').getByRole('button').first().click();
  await page.getByTestId('start-submit').click();
  await expect(page.getByTestId('visit-in-progress')).toBeVisible();
}

/** "＋ Add product" → the Pomade row of the picker; the sheet closes with the answer. */
async function addPomade(page: Page): Promise<void> {
  await page.getByTestId('add-product').click();
  await page.getByTestId(`picker-row-${pomadeId}`).click();
}

/** "Sell products only" on /visits/new → the product sale with its picker open. */
async function startProductSale(page: Page): Promise<void> {
  await page.goto('/visits/new');
  await page.getByTestId('sell-products').click();
  await expect(page.getByTestId('product-sale-header')).toBeVisible();
  await expect(page.getByTestId('product-picker')).toBeVisible();
}

/** The success panel's receipt PDF: its text, read again with the context's own cookies. */
async function receiptText(
  page: Page,
  request: APIRequestContext,
  finish: () => Promise<void>,
): Promise<string> {
  const pdf = page.waitForResponse((res) => res.url().includes('/receipt?format=pdf'));
  await finish();
  await expect(page.getByTestId('success-panel')).toBeVisible();
  const answer = await pdf;
  expect(answer.status()).toBe(200);
  // The page reads the file as a Blob and Chromium hands the response's bytes to it without passing them to
  // the inspector, so `answer.body()` is empty (CI run 41968379042); the same file is read again.
  const file = await request.get(answer.url());
  expect(file.status()).toBe(200);
  expect(file.headers()['content-type']).toContain('application/pdf');
  return pdfText(await file.body());
}

/** Cancels a product-only sale through the API (a test's own cleanup, never a flow under test). */
async function cancelSale(page: Page): Promise<void> {
  const id = /\/sales\/([^/?]+)/.exec(page.url())?.[1];
  if (id === undefined) throw new Error(`no sale in ${page.url()}`);
  const res = await aungApi.post(`/api/v1/sales/${id}/cancel`, {
    headers: APP_HEADERS,
    data: { reason: 'e2e reset' },
  });
  expect(res.status()).toBe(200);
}

test.describe('8.1 Haircut and two Pomade on one walk-in — Ko Aung (EN, 360 × 800)', () => {
  test('Pomade twice is one line of 2, the sale takes 34,000 and the shelf goes 5 → 3', async ({
    browser,
  }) => {
    setLanguage(PEOPLE.aung, 'en');
    await clearOpenVisits(aungApi);
    await resetPomade();
    const { context, page } = await pageAs(browser, aung, MOBILE);
    await startWalkIn(page);
    // The picker rows carry the price and the stock at the branch, not a flag.
    await page.getByTestId('add-product').click();
    const row = page.getByTestId(`picker-row-${pomadeId}`);
    await expect(row).toContainText('12,000 Ks');
    await expect(row).toContainText(`${OPENING_POMADE} in stock`);
    await row.click();
    const times = page.getByTestId('line-quantity-times');
    await expect(times).toHaveText('1 × 12,000 Ks');
    // Picking it again raises the quantity of the same line: one line of 2, never a second line.
    await addPomade(page);
    await expect(times).toHaveText('2 × 12,000 Ks');
    await expect(times).toHaveCount(1);
    await expect(page.getByTestId('line-quantity')).toHaveText('2');
    await page.getByTestId('visit-done').click();
    await expect(page.getByTestId('checkout')).toBeVisible();
    await expect(page.getByTestId('checkout-total')).toHaveText('34,000 Ks');
    await page.getByTestId('pay-CASH').click();
    const finish = page.getByTestId('finish-submit');
    await expect(finish).toHaveText('Finish · 34,000 Ks');
    const expected = await nextReceipt(aungApi, 'sale');
    await finish.click();
    await expect(page.getByTestId('success-number')).toHaveText(expected);
    await expect(page.getByTestId('success-total')).toContainText('34,000');
    await context.close();

    // U Kyaw Zin finds the movement of the sale: Sale out −2, the balance 3, the receipt number as its reference.
    const res = await adminApi.get(
      `/api/v1/stock-movements?branch_id=${branchId}&product_id=${pomadeId}&limit=5`,
    );
    const [newest] = (await readJson(movementsSchema, res)).items;
    expect(newest?.movement_type).toBe(4);
    expect(newest?.quantity_delta).toBe(-2);
    expect(newest?.balance_after).toBe(OPENING_POMADE - 2);
    expect(newest?.reference).toStrictEqual({ type: 'sale', label: expected });
  });
});

test.describe('8.2 Sell products only — Ko Aung, a sale without a visit', () => {
  for (const [name, language] of [
    ['MM at 360 × 800', 'my'],
    ['EN at 360 × 800', 'en'],
  ] as const) {
    test(`${name}: add, pay, finish; a second product sale is cancelled and read-only; no Barber on the receipt`, async ({
      browser,
    }) => {
      setLanguage(PEOPLE.aung, language);
      await clearOpenVisits(aungApi);
      await resetPomade();
      const { context, page } = await pageAs(browser, aung, MOBILE);
      await startProductSale(page);
      // No performer, no visit header: the header names the sale, the branch and the start time only.
      await expect(page.getByTestId('visit-header')).toHaveCount(0);
      await expect(
        page.getByTestId('product-sale-header').locator('[data-slot="employee-chip"]'),
      ).toHaveCount(0);
      await page.getByTestId(`picker-row-${pomadeId}`).click();
      await expect(page.getByTestId('line-quantity-times')).toHaveText(/^1 × /);
      await expect(page.getByTestId('checkout-total')).toContainText('12,000');
      await page.getByTestId('pay-CASH').click();
      const expected = await nextReceipt(aungApi, 'sale');
      const text = await receiptText(page, context.request, () =>
        page.getByTestId('finish-submit').click(),
      );
      await expect(page.getByTestId('success-number')).toHaveText(expected);
      expect(text).toContain(expected);
      expect(text).toContain('Pomade');
      // A sale of products has no performer: the receipt has no "Barber" line (AD-RCPT-01). The company's own
      // name on the receipt, "Point Barbershop", is not that line, so "Barbershop" is left out of the match.
      expect(text).not.toMatch(/Barber(?!shop)/);

      // A second product sale: cancelled with a reason, then shown read-only; the shelf is untouched.
      await startProductSale(page);
      await page.getByTestId(`picker-row-${pomadeId}`).click();
      await expect(page.getByTestId('line-quantity-times')).toHaveText(/^1 × /);
      await page.getByTestId('sale-more').click();
      await page.getByTestId('sale-cancel').click();
      await giveReason(page, 'Customer changed their mind');
      await expect(page.getByTestId('sale-cancelled')).toBeVisible();
      await expect(page.getByTestId('add-product')).toHaveCount(0);
      await expect(page.getByTestId('pay-CASH')).toHaveCount(0);
      await expect(page.getByTestId('finish-submit')).toHaveCount(0);
      expect((await levels()).find((item) => item.product.id === pomadeId)?.quantity_on_hand).toBe(
        OPENING_POMADE - 1,
      );
      await context.close();
    });
  }
});

test.describe('8.3 The write-off reason and accessibility — U Kyaw Zin, 1280 × 800 EN', () => {
  test('Entry error is picked in Additional settings › Stock, and the group passes axe', async ({
    browser,
  }) => {
    try {
      const { context, page } = await pageAs(browser, admin, DESKTOP);
      await page.goto('/settings/additional');
      const row = page.getByTestId(`setting-${WRITE_OFF}-row`);
      await expect(page.getByTestId('settings-group-stock')).toBeVisible();
      await row.getByTestId(`setting-${WRITE_OFF}-choice-${reasonId}`).click();
      const saved = page.waitForResponse(
        (res) => res.request().method() === 'PUT' && res.url().endsWith(`/settings/${WRITE_OFF}`),
      );
      await page.getByTestId(`setting-${WRITE_OFF}-save`).click();
      expect((await saved).status()).toBe(200);
      await expect(row.locator('[data-slot="setting-source"]')).toHaveAttribute(
        'data-source',
        'company',
      );
      expect(await violations(page)).toStrictEqual([]);
      await context.close();
    } finally {
      // The company value back to the default (the seeded "Damaged — customer return").
      const res = await adminApi.post(`/api/v1/settings/${WRITE_OFF}/reset`, {
        headers: APP_HEADERS,
        data: {},
      });
      expect(res.status(), `reset ${WRITE_OFF}`).toBe(200);
    }
  });

  test('the POS screens with product lines pass axe — in progress, the product sale, its checkout', async ({
    browser,
  }) => {
    setLanguage(PEOPLE.aung, 'en');
    await clearOpenVisits(aungApi);
    await resetPomade();
    const { context, page } = await pageAs(browser, aung, DESKTOP);
    await startWalkIn(page);
    await page.getByTestId('add-product').click();
    // The picker sheet itself, with its rows open.
    await expect(page.getByTestId(`picker-row-${pomadeId}`)).toBeVisible();
    expect(await violations(page)).toStrictEqual([]);
    await page.getByTestId(`picker-row-${pomadeId}`).click();
    await expect(page.getByTestId('line-quantity-times')).toHaveText('1 × 12,000 Ks');
    // The sheet closes with an exit animation; axe would blend the rows still fading out.
    await expect(page.getByTestId('product-picker')).toBeHidden();
    expect(await violations(page)).toStrictEqual([]);
    await clearOpenVisits(aungApi);

    await startProductSale(page);
    await page.getByTestId(`picker-row-${pomadeId}`).click();
    await expect(page.getByTestId('line-quantity-times')).toHaveText('1 × 12,000 Ks');
    // The sheet closes with an exit animation; axe would blend the rows still fading out.
    await expect(page.getByTestId('product-picker')).toBeHidden();
    expect(await violations(page)).toStrictEqual([]);
    await cancelSale(page);
    await page.reload();
    await expect(page.getByTestId('sale-cancelled')).toBeVisible();
    expect(await violations(page)).toStrictEqual([]);
    await context.close();
  });
});
