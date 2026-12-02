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

// add-purchases tasks 9.1 and 9.2 (AD-STK-03 · AD-DET-03 · AD-QA-03 · P6.PUR.02 / 06 / 07) — purchases on the
// screens. Ma Hnin (1280 × 800) drafts P1 with empty quantity and cost fields, types them, saves and sends it to
// admin; U Kyaw Zin finds it under *Waiting to post*, sees the Post dialog's B3 row and 85,000 Ks, posts it, and
// *Stock levels* has moved by 5 and 8 (the run shares its database with others, so the quantities are compared
// with what the API said before, never with fixed numbers); the expense of 85,000 Ks is in the database. U Kyaw
// Zin then posts P2 (three branch rows, B2 "no expense"), Ko Zaw (360 × 800, MM) reads P2 with its hidden-branch
// lines, and Ma Hnin sees the lock banner on P1 and no actions. axe runs on the list, the form and the page;
// nothing scrolls sideways at 360. Elements by test id or role, never by text (CG-TEST-06).
// Code requests in this file: 3, verifies: 3 (≤ 8 each — e2e/README.md).

test.describe.configure({ mode: 'serial' });

const EMAIL = { hnin: 'hnin@point.test', kyawZin: 'kyawzin@point.test', zaw: 'zaw@point.test' };
const WCAG_21_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const INVOICE = `INV-E2E-${Date.now()}`;

let hnin: Session;
let admin: Session;
let zaw: Session;
let adminApi: APIRequestContext;
let p1 = '';
let p2 = '';

const ids = {
  b1: '',
  b2: '',
  b3: '',
  pomade: '',
  hairColourBlack: '',
  shampoo: '',
};

const levelsBody = z.object({
  items: z.array(z.object({ product: z.object({ id: z.string() }), quantity_on_hand: z.number() })),
});
const purchaseBody = z.object({ id: z.string() });

const idOf = (query: string): string => sql(query).trim();

/** The quantity at B3 of one product, 0 while it has no row (the levels list shows existing rows only). */
async function quantityAtB3(product: string): Promise<number> {
  const res = await adminApi.get(`/api/v1/stock-levels?branch_id=${ids.b3}&limit=100`);
  const { items } = await readJson(levelsBody, res);
  return items.find((item) => item.product.id === product)?.quantity_on_hand ?? 0;
}

async function violations(page: Page): Promise<string[]> {
  const { violations: found } = await new AxeBuilder({ page }).withTags(WCAG_21_AA).analyze();
  return found.map(
    ({ id, nodes }) => `${id}: ${nodes.map(({ target }) => target.join(' ')).join(' | ')}`,
  );
}

async function noSidewaysScroll(page: Page): Promise<void> {
  expect(await page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')).toBe(
    true,
  );
}

test.beforeAll(async ({ playwright }) => {
  await restartApi(playwright);
  for (const email of Object.values(EMAIL)) setLanguage(email, 'en');
  hnin = await sessionOf(playwright, EMAIL.hnin);
  admin = await sessionOf(playwright, EMAIL.kyawZin);
  zaw = await sessionOf(playwright, EMAIL.zaw);
  adminApi = await apiAs(playwright, admin);
  ids.b1 = idOf(`SELECT id FROM branches WHERE code = 'B1';`);
  ids.b2 = idOf(`SELECT id FROM branches WHERE code = 'B2';`);
  ids.b3 = idOf(`SELECT id FROM branches WHERE code = 'B3';`);
  ids.pomade = idOf(`SELECT id FROM products WHERE name_en = 'Pomade';`);
  ids.hairColourBlack = idOf(`SELECT id FROM products WHERE name_en = 'Hair colour black';`);
  ids.shampoo = idOf(`SELECT id FROM products WHERE name_en = 'Shampoo';`);
});

test.afterEach(() => {
  try {
    expect(walkinViolations, 'securitypolicyviolation events').toStrictEqual([]);
  } finally {
    walkinViolations.length = 0;
  }
});

test.afterAll(async () => {
  await adminApi.dispose();
  setLanguage(EMAIL.zaw, 'en');
});

test.describe('9.1 Ma Hnin drafts P1 at 1280 × 800, U Kyaw Zin posts it', () => {
  test('empty fields typed, saved and sent; the Admin posts from Waiting to post; stock and expense follow', async ({
    browser,
  }) => {
    const before = {
      hairColourBlack: await quantityAtB3(ids.hairColourBlack),
      shampoo: await quantityAtB3(ids.shampoo),
    };

    const drafter = await pageAs(browser, hnin, DESKTOP);
    const { page } = drafter;
    await page.goto('/stock/purchases');
    await expect(page.getByTestId('purchases-list')).toBeVisible();
    expect(await violations(page), 'axe on the list').toStrictEqual([]);
    await page.getByTestId('purchase-new').click();
    await expect(page.getByTestId('purchase-form')).toBeVisible();

    await page
      .getByTestId('purchase-supplier')
      .getByRole('radio', { name: 'Shwe Hla Trading' })
      .click();
    await page.getByTestId('purchase-invoice').fill(INVOICE);
    await page.getByTestId('purchase-add-line').click();
    // The fields start empty (PU3 ★): Save is refused until both are typed.
    await expect(page.getByTestId('purchase-line-0-quantity')).toHaveValue('');
    await page.getByTestId('purchase-line-0-choose').click();
    await page.getByTestId(`picker-row-${ids.hairColourBlack}`).click();
    await page.getByTestId('purchase-save').click();
    await expect(page.getByTestId('purchase-form')).toBeVisible();
    await expect(page).toHaveURL(/\/stock\/purchases\/new$/);

    await page.getByTestId('purchase-line-0-quantity').fill('5');
    await page.getByTestId('purchase-line-0').getByLabel('Unit cost').fill('9000');
    await page.getByTestId('purchase-add-line').click();
    await page.getByTestId('purchase-line-1-choose').click();
    await page.getByTestId(`picker-row-${ids.shampoo}`).click();
    await page.getByTestId('purchase-line-1-quantity').fill('8');
    await page.getByTestId('purchase-line-1').getByLabel('Unit cost').fill('5000');
    await expect(page.getByTestId('purchase-total')).toContainText('85,000');
    expect(await violations(page), 'axe on the form').toStrictEqual([]);
    await page.getByTestId('purchase-save').click();
    await expect(page).toHaveURL(/\/stock\/purchases\/[0-9a-f-]{36}$/);
    p1 = page.url().split('/').at(-1) ?? '';
    await expect(page.getByTestId('purchase-form')).toBeVisible();
    expect(await violations(page), 'axe on the page').toStrictEqual([]);

    await page.getByTestId('purchase-send').click();
    await expect(page.getByTestId('purchase-requested')).toBeVisible();
    await drafter.context.close();

    const poster = await pageAs(browser, admin, DESKTOP);
    await poster.page.goto('/stock/purchases?post_requested=true');
    await poster.page.getByTestId(`purchase-row-${p1}`).first().click();
    await expect(poster.page.getByTestId('purchase-screen')).toBeVisible();
    await poster.page.getByTestId('purchase-post').click();
    const dialog = poster.page.getByTestId('purchase-post-dialog');
    await expect(dialog.getByTestId(`post-row-${ids.b3}`)).toContainText('85,000');
    await expect(dialog.getByTestId('post-total')).toContainText('85,000');
    await poster.page.getByRole('alertdialog').getByRole('button').last().click();
    await expect(poster.page.getByTestId('purchase-lock')).toBeVisible();

    expect(
      sql(`SELECT amount FROM expenses WHERE purchase_id = '${p1}' AND deleted_at IS NULL;`).trim(),
    ).toBe('85000');
    expect(await quantityAtB3(ids.hairColourBlack)).toBe(before.hairColourBlack + 5);
    expect(await quantityAtB3(ids.shampoo)).toBe(before.shampoo + 8);
    await poster.page.goto(`/stock/levels?branch=${ids.b3}&product=${ids.shampoo}`);
    await expect(poster.page.getByTestId(`level-quantity-${ids.shampoo}`).first()).toHaveText(
      String(before.shampoo + 8),
    );
    await poster.context.close();
  });
});

test.describe('9.2 U Kyaw Zin posts P2; Ko Zaw reads it; Ma Hnin sees the lock on P1', () => {
  test('three branch rows with B2 as no expense; the partial view at 360 × 800 in MM; the lock banner', async ({
    browser,
  }) => {
    const created = await adminApi.post('/api/v1/purchases', {
      headers: APP_HEADERS,
      data: {
        supplier_id: null,
        purchased_at: new Date().toISOString(),
        items: [
          { branch_id: ids.b1, product_id: ids.pomade, quantity: 5, unit_cost_amount: 6000 },
          { branch_id: ids.b2, product_id: ids.hairColourBlack, quantity: 1, unit_cost_amount: 0 },
          { branch_id: ids.b3, product_id: ids.pomade, quantity: 5, unit_cost_amount: 6000 },
          { branch_id: ids.b3, product_id: ids.shampoo, quantity: 5, unit_cost_amount: 5000 },
        ],
      },
    });
    expect(created.status()).toBe(201);
    p2 = (await readJson(purchaseBody, created)).id;

    const poster = await pageAs(browser, admin, DESKTOP);
    await poster.page.goto(`/stock/purchases/${p2}`);
    await poster.page.getByTestId('purchase-post').click();
    const dialog = poster.page.getByTestId('purchase-post-dialog');
    await expect(dialog.getByTestId(`post-row-${ids.b1}`)).toContainText('30,000');
    await expect(dialog.getByTestId(`post-row-${ids.b2}`)).not.toContainText('30,000');
    await expect(dialog.getByTestId(`post-row-${ids.b3}`)).toContainText('55,000');
    await expect(dialog.getByTestId('post-total')).toContainText('85,000');
    await poster.page.getByRole('alertdialog').getByRole('button').last().click();
    await expect(poster.page.getByTestId('purchase-lock')).toBeVisible();
    expect(
      sql(
        `SELECT count(*) FROM expenses WHERE purchase_id = '${p2}' AND deleted_at IS NULL;`,
      ).trim(),
    ).toBe('2');
    await poster.context.close();

    setLanguage(EMAIL.zaw, 'my');
    const reader = await pageAs(browser, zaw, MOBILE);
    await reader.page.goto(`/stock/purchases/${p2}`);
    await expect(reader.page.getByTestId('purchase-lines')).toBeVisible();
    await expect(reader.page.getByTestId(`purchase-hidden-${ids.b2}`)).toBeVisible();
    await expect(reader.page.getByTestId(`purchase-hidden-${ids.b3}`)).toBeVisible();
    await expect(reader.page.getByTestId('purchase-grand-total')).toHaveCount(0);
    await expect(reader.page.getByTestId('purchase-actions')).toHaveCount(0);
    await noSidewaysScroll(reader.page);
    expect(await violations(reader.page), 'axe on the page at 360').toStrictEqual([]);
    await reader.page.goto('/stock/purchases');
    await expect(reader.page.getByTestId('purchases-list')).toBeVisible();
    await noSidewaysScroll(reader.page);
    await reader.context.close();

    const drafter = await pageAs(browser, hnin, DESKTOP);
    await drafter.page.goto(`/stock/purchases/${p1}`);
    await expect(drafter.page.getByTestId('purchase-lock')).toBeVisible();
    for (const id of ['purchase-form', 'purchase-send', 'purchase-post', 'purchase-cancel']) {
      await expect(drafter.page.getByTestId(id)).toHaveCount(0);
    }
    await drafter.context.close();
  });
});
