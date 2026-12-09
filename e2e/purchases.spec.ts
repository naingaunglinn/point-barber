import { randomUUID } from 'node:crypto';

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
  type Session,
  apiAs,
  pageAs,
  sessionOf,
  setLanguage,
  walkinViolations,
} from './helpers/walkin.js';

// add-purchases tasks 9.1 / 9.2 (AD-STK-03 · AD-DET-03 · AD-QA-03 · P6.PUR.02 / 06 / 07 · design D11 / D13):
// - 9.1 Ma Hnin (1280 × 800) drafts P1 with the quantity and cost fields empty, types them (Hair colour black
//   5 × 9,000 and Shampoo 8 × 5,000 at B3), saves and sends to admin; U Kyaw Zin opens it from *Waiting to post*,
//   sees the Post dialog's B3 row and 85,000 Ks, posts, and the stock of Hair colour black is 8 and Shampoo 11.
// - 9.2 U Kyaw Zin posts P2 (B1, B2 and B3 lines; B2 is free, "no expense"); Ko Zaw (360 × 800, Myanmar) opens
//   P2 read-only with the hidden-branch lines; Ma Hnin sees the lock banner on P1 and no actions; axe on the list,
//   the form and the page; no horizontal scroll at 360.
// Open in the change: the Finance expense of the post (waits for add-expenses' screen on main) and 9.3 (the bell
// and the inbox tab, with add-notifications-inbox). Opening stock is set through the adjustment API as U Kyaw Zin,
// so a stack that has run before starts from the same quantities (3 at B3). Elements by test id or role, never by
// text (CG-TEST-06). Code requests in this file: 3, verifies: 3 (≤ 8 each — e2e/README.md).

test.describe.configure({ mode: 'serial' });

const PEOPLE = {
  hnin: 'hnin@point.test',
  kyawZin: 'kyawzin@point.test',
  zaw: 'zaw@point.test',
} as const;

const WCAG_21_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

let hnin: Session;
let kyawZin: Session;
let zaw: Session;
let kyawZinApi: APIRequestContext;
/** The id of P1 (9.1), read from the address of the saved draft. */
let p1 = '';

const idOf = (query: string): string => sql(query).trim();
const branch = (code: string): string => idOf(`SELECT id FROM branches WHERE code = '${code}';`);
const product = (name: string): string =>
  idOf(`SELECT id FROM products WHERE name_en = '${name}';`);

test.beforeAll(async ({ playwright }) => {
  await restartApi(playwright);
  hnin = await sessionOf(playwright, PEOPLE.hnin);
  kyawZin = await sessionOf(playwright, PEOPLE.kyawZin);
  zaw = await sessionOf(playwright, PEOPLE.zaw);
  kyawZinApi = await apiAs(playwright, kyawZin);
});
// The screens run under the content-security policy: no violation in any context pageAs opened.
test.afterEach(() => {
  try {
    expect(walkinViolations, 'securitypolicyviolation events').toStrictEqual([]);
  } finally {
    walkinViolations.length = 0;
  }
});
test.afterAll(async () => {
  await kyawZinApi.dispose();
});

const levelsBody = z.object({
  items: z.array(z.object({ product: z.object({ id: z.string() }), quantity_on_hand: z.number() })),
});
const reasonsBody = z.object({ items: z.array(z.object({ id: z.string() })) });
const purchaseBody = z.object({ id: z.string() });

/** Brings a product's quantity at a branch to `target` with one manual adjustment (stock enters through the ledger). */
async function setQuantity(
  api: APIRequestContext,
  branchId: string,
  productId: string,
  target: number,
): Promise<void> {
  const levels = await readJson(
    levelsBody,
    await api.get(`/api/v1/stock-levels?branch_id=${branchId}&limit=100`),
  );
  const current =
    levels.items.find((level) => level.product.id === productId)?.quantity_on_hand ?? 0;
  if (current === target) return;
  const reasons = await readJson(
    reasonsBody,
    await api.get('/api/v1/stock-adjustment-reasons?status=1'),
  );
  const reason = reasons.items[0];
  if (reason === undefined) throw new Error('no adjustment reason');
  const adjusted = await api.post('/api/v1/stock-adjustments', {
    headers: { ...APP_HEADERS, 'Idempotency-Key': randomUUID() },
    data: {
      branch_id: branchId,
      product_id: productId,
      quantity_delta: target - current,
      reason_id: reason.id,
    },
  });
  if (adjusted.status() !== 201 && adjusted.status() !== 200) {
    throw new Error(`adjustment answered ${adjusted.status()}`);
  }
}

/** A moment a minute ago, as the wire writes it (Myanmar time). */
const aMinuteAgo = (): string =>
  new Date(Date.now() - 60_000 + 6.5 * 3_600_000).toISOString().replace(/\.\d+Z$/, '+06:30');

async function expectNoViolations(page: Page): Promise<void> {
  // A toast fades out grey on white and axe reads that frame as a colour-contrast violation, so scan once the
  // toasts have left: the page itself is what is checked.
  await expect(page.locator('[data-sonner-toast]')).toHaveCount(0, { timeout: 15_000 });
  expect((await new AxeBuilder({ page }).withTags(WCAG_21_AA).analyze()).violations).toStrictEqual(
    [],
  );
}

async function expectNoOverflow(page: Page, width: number): Promise<void> {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    width,
  );
}

test.describe('9.1 Flow "draft, send, post" — P1 at B3', () => {
  test('Ma Hnin drafts P1 with empty fields and sends it; U Kyaw Zin posts it from Waiting to post; the stock is 8 and 11', async ({
    browser,
  }) => {
    const b3 = branch('B3');
    const black = product('Hair colour black');
    const shampoo = product('Shampoo');
    await setQuantity(kyawZinApi, b3, black, 3);
    await setQuantity(kyawZinApi, b3, shampoo, 3);
    setLanguage(PEOPLE.hnin, 'en');
    setLanguage(PEOPLE.kyawZin, 'en');

    const manager = await pageAs(browser, hnin, DESKTOP);
    const { page } = manager;
    await page.goto('/stock/purchases/new');
    await expect(page.getByTestId('purchase-form')).toBeVisible();
    await page.getByTestId('purchase-add-line').click();
    await page.getByTestId('purchase-line-0-choose').click();
    await page.getByTestId(`picker-row-${black}`).click();
    // PU3 ★ — the quantity and the unit cost start empty, never 1 or 0.
    const first = page.getByTestId('purchase-line-0');
    await expect(page.getByTestId('purchase-line-0-quantity')).toHaveValue('');
    await expect(first.getByLabel(/Unit cost/)).toHaveValue('');
    await page.getByTestId('purchase-line-0-quantity').fill('5');
    await first.getByLabel(/Unit cost/).fill('9000');
    await page.getByTestId('purchase-add-line').click();
    await page.getByTestId('purchase-line-1-choose').click();
    await page.getByTestId(`picker-row-${shampoo}`).click();
    await page.getByTestId('purchase-line-1-quantity').fill('8');
    await page
      .getByTestId('purchase-line-1')
      .getByLabel(/Unit cost/)
      .fill('5000');
    await expect(page.getByTestId('purchase-total')).toContainText('85,000');
    await expectNoViolations(page);
    await page.getByTestId('purchase-save').click();
    await expect(page.getByTestId('purchase-screen')).toBeVisible();
    p1 = page.url().split('/').at(-1) ?? '';
    expect(p1).not.toBe('');

    // Ma Hnin cannot post (owner D2): she sends it to the admin.
    await expect(page.getByTestId('purchase-post')).toHaveCount(0);
    await page.getByTestId('purchase-send').click();
    await expect(page.getByTestId('purchase-requested')).toBeVisible();
    await manager.context.close();

    const admin = await pageAs(browser, kyawZin, DESKTOP);
    const desk = admin.page;
    await desk.goto('/stock/purchases');
    await desk.getByTestId('purchases-waiting').click();
    await desk.getByTestId(`purchase-row-${p1}`).click();
    await expect(desk.getByTestId('purchase-screen')).toBeVisible();
    await desk.getByTestId('purchase-post').click();
    const dialog = desk.getByTestId('purchase-post-dialog');
    await expect(dialog.getByTestId(`post-row-${b3}`)).toBeVisible();
    await expect(dialog.getByTestId('post-total')).toContainText('85,000');
    await desk.getByRole('alertdialog').getByRole('button').last().click();
    await expect(desk.getByTestId('purchase-lock')).toBeVisible();

    // Hair colour black 3 + 5 = 8 and Shampoo 3 + 8 = 11 at B3.
    await desk.goto(`/stock/products/${black}`);
    await expect(desk.getByTestId(`stock-quantity-${b3}`)).toHaveText('8');
    await expect(desk.getByTestId('last-purchase-cost')).toContainText('9,000');
    await desk.goto(`/stock/products/${shampoo}`);
    await expect(desk.getByTestId(`stock-quantity-${b3}`)).toHaveText('11');
    await admin.context.close();
  });
});

test.describe('9.2 Flow "three branches, hidden lines, lock" — P2', () => {
  test('U Kyaw Zin posts P2 (B2 without an expense); Ko Zaw reads it with hidden lines at 360 px; Ma Hnin sees the lock on P1', async ({
    browser,
  }) => {
    test.skip(p1 === '', '9.1 made no P1');
    const [b1, b2, b3] = [branch('B1'), branch('B2'), branch('B3')];
    const [pomade, black, shampoo] = [
      product('Pomade'),
      product('Hair colour black'),
      product('Shampoo'),
    ];
    setLanguage(PEOPLE.kyawZin, 'en');
    setLanguage(PEOPLE.zaw, 'my');
    setLanguage(PEOPLE.hnin, 'en');
    // P2 (design D13): Pomade 5 × 6,000 at B1 and at B3, Shampoo 5 × 5,000 at B3, one free line at B2.
    const created = await kyawZinApi.post('/api/v1/purchases', {
      headers: APP_HEADERS,
      data: {
        purchased_at: aMinuteAgo(),
        items: [
          { branch_id: b1, product_id: pomade, quantity: 5, unit_cost_amount: 6000 },
          { branch_id: b2, product_id: black, quantity: 1, unit_cost_amount: 0 },
          { branch_id: b3, product_id: pomade, quantity: 5, unit_cost_amount: 6000 },
          { branch_id: b3, product_id: shampoo, quantity: 5, unit_cost_amount: 5000 },
        ],
      },
    });
    expect(created.status()).toBe(201);
    const p2 = (await readJson(purchaseBody, created)).id;

    const admin = await pageAs(browser, kyawZin, DESKTOP);
    const desk = admin.page;
    await desk.goto('/stock/purchases');
    await expect(desk.getByTestId('purchases-list')).toBeVisible();
    await expectNoViolations(desk);
    await desk.goto(`/stock/purchases/${p2}`);
    await expect(desk.getByTestId('purchase-screen')).toBeVisible();
    await desk.getByTestId('purchase-post').click();
    const dialog = desk.getByTestId('purchase-post-dialog');
    for (const id of [b1, b2, b3]) await expect(dialog.getByTestId(`post-row-${id}`)).toBeVisible();
    // The free line at B2 records no expense (owner D1): the row says so, with 0.
    await expect(dialog.getByTestId(`post-row-${b2}`)).toContainText('no expense');
    await expect(dialog.getByTestId('post-total')).toContainText('85,000');
    await desk.getByRole('alertdialog').getByRole('button').last().click();
    await expect(desk.getByTestId('purchase-lock')).toBeVisible();
    await admin.context.close();

    // Ko Zaw (manager of B1, Myanmar, 360 × 800): his own B1 line, the other branches as hidden lines, no action.
    const phone = await pageAs(browser, zaw, MOBILE);
    const small = phone.page;
    await small.goto(`/stock/purchases/${p2}`);
    await expect(small.getByTestId('purchase-screen')).toBeVisible();
    await expect(small.getByTestId(`purchase-branch-${b1}`)).toBeVisible();
    await expect(small.getByTestId(`purchase-hidden-${b2}`)).toBeVisible();
    await expect(small.getByTestId(`purchase-hidden-${b3}`)).toBeVisible();
    for (const action of ['purchase-send', 'purchase-post', 'purchase-cancel']) {
      await expect(small.getByTestId(action)).toHaveCount(0);
    }
    await expectNoOverflow(small, MOBILE.width);
    await expectNoViolations(small);
    await phone.context.close();

    // Ma Hnin: the lock banner on P1 and no action.
    const manager = await pageAs(browser, hnin, DESKTOP);
    const page = manager.page;
    await page.goto(`/stock/purchases/${p1}`);
    await expect(page.getByTestId('purchase-lock')).toBeVisible();
    for (const action of ['purchase-send', 'purchase-post', 'purchase-cancel']) {
      await expect(page.getByTestId(action)).toHaveCount(0);
    }
    await expectNoViolations(page);
    await manager.context.close();
  });
});
