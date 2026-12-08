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
  PEOPLE,
  type Session,
  apiAs,
  pageAs,
  sessionOf,
  setLanguage,
  tapCounter,
  walkinViolations,
} from './helpers/walkin.js';

// add-stock-levels-usage tasks 7.4 / 7.5 (AD-STK-01 / 02 / 05 · AD-GOAL-01 · AD-QA-01 · AD-QA-03) — Ko Aung records
// "Used up" of Shampoo on a 360 × 800 phone in three taps and reads the low-stock toast and his own list;
// Ma Hnin at 1280 × 800 sees Shampoo flagged *Low stock*, raises Pomade's threshold to 6, lists the Pomade
// movements with their balances, opens one in the drawer and recomputes after a drifted level. Opening stock
// is made through the API (a manual adjustment as Ma Hnin, the reason id read by SQL), so a second run starts
// from the same quantities: Pomade 5, Shampoo 3 at B3, thresholds back to the product defaults. Elements by
// test id or role, never by text (CG-TEST-06), bodies through zod.
// Departure: the step "adjusts +5 with Entry error" through the dialog needs `GET /v1/stock-adjustment-reasons`
// (add-product-catalogue 5.5), which is not on `main`; it joins when that route lands.
// Code requests in this file: 2, verifies: 2 (≤ 8 each — e2e/README.md).

test.describe.configure({ mode: 'serial' });

const WCAG_21_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const OPENING = { Pomade: 5, Shampoo: 3 } as const;

const meSchema = z.object({ branches_in_scope: z.array(z.object({ id: z.string() })) });
const levelsSchema = z.object({
  items: z.array(
    z.object({
      product: z.object({ id: z.string(), name_en: z.string().nullable() }),
      quantity_on_hand: z.number(),
      low_stock_threshold: z.number().nullable(),
      updated_at: z.string().nullable(),
    }),
  ),
});
const recomputeSchema = z.object({ checked: z.number(), fixed: z.number() });

let aung: Session;
let hnin: Session;
let hninApi: APIRequestContext;
let branchId = '';
let reasonId = '';
const productIds = new Map<string, string>();

const productId = (name: string): string => {
  const id = productIds.get(name);
  if (id === undefined) throw new Error(`no product ${name}`);
  return id;
};

async function levels() {
  const res = await hninApi.get(`/api/v1/stock-levels?branch_id=${branchId}&limit=100`);
  return (await readJson(levelsSchema, res)).items;
}

/** Brings a product at B3 to `target` with one manual adjustment (the ledger is append-only) and its threshold back to the default. */
async function resetProduct(name: keyof typeof OPENING): Promise<void> {
  const row = (await levels()).find((item) => item.product.id === productId(name));
  if (row === undefined) throw new Error(`no level row for ${name}`);
  const delta = OPENING[name] - row.quantity_on_hand;
  if (delta !== 0) {
    const res = await hninApi.post('/api/v1/stock-adjustments', {
      headers: { ...APP_HEADERS, 'Idempotency-Key': randomUUID() },
      data: {
        branch_id: branchId,
        product_id: row.product.id,
        quantity_delta: delta,
        reason_id: reasonId,
      },
    });
    expect(res.status()).toBe(201);
  }
  if (row.low_stock_threshold !== null) {
    const res = await hninApi.patch(`/api/v1/stock-levels/${branchId}/${row.product.id}`, {
      headers: APP_HEADERS,
      data: { low_stock_threshold: null, expected_updated_at: row.updated_at },
    });
    expect(res.status()).toBe(200);
  }
}

/**
 * Axe reads the colours at the moment it runs: the movement drawer still sliding in (and its overlay fading in)
 * reads as low contrast on its labels (#329 / #330, 7/Dec/2026). Wait until every animation that ends has
 * finished, then scan with every rule on; an endless one (a spinner) is not waited for.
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

/** No horizontal page scroll (AD-QA-01): the document is not wider than the window. */
async function scrollsSideways(page: Page): Promise<boolean> {
  return z
    .boolean()
    .parse(
      await page.evaluate(
        'document.documentElement.scrollWidth > document.documentElement.clientWidth',
      ),
    );
}

test.beforeAll(async ({ playwright }) => {
  // Empties the per-IP code-sign-in limiter before this file's 2 code requests (e2e/README.md).
  await restartApi(playwright);
  aung = await sessionOf(playwright, PEOPLE.aung);
  hnin = await sessionOf(playwright, PEOPLE.hnin);
  hninApi = await apiAs(playwright, hnin);
  const me = await readJson(meSchema, await hninApi.get('/api/v1/me'));
  branchId = me.branches_in_scope[0]?.id ?? '';
  for (const item of await levels()) {
    if (item.product.name_en !== null) productIds.set(item.product.name_en, item.product.id);
  }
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
  await hninApi.dispose();
});

test.describe('7.4 Ko Aung on a 360 × 800 phone — Usage in three taps; Ma Hnin sees the flag and sets a threshold', () => {
  test('Ko Aung: More → Usage → Shampoo → Save, the low-stock toast and My recent usage', async ({
    browser,
  }) => {
    await resetProduct('Shampoo');
    await resetProduct('Pomade');
    setLanguage(PEOPLE.aung, 'en');
    const { context, page } = await pageAs(browser, aung, MOBILE);
    await page.goto('/more');
    const taps = tapCounter();
    await taps.tap(page.getByTestId('more-stock-usage'));
    await expect(page.getByTestId('stock-usage')).toBeVisible();
    await taps.tap(page.getByTestId(`picker-row-${productId('Shampoo')}`));
    await taps.tap(page.getByTestId('usage-save'));
    expect(taps.count).toBe(3);
    // 3 → 2 meets Shampoo's threshold of 2: the answer warns, and the toast says so.
    await expect(page.getByText(/Shampoo 2 left/)).toBeVisible();
    await expect(page.getByTestId('usage-sheet')).toHaveCount(0);
    await expect(page.getByTestId('my-usages')).toContainText('Shampoo');
    expect(await scrollsSideways(page)).toBe(false);
    await context.close();
  });

  test('Ma Hnin at 1280 × 800: Shampoo is flagged Low stock; Pomade’s threshold becomes 6', async ({
    browser,
  }) => {
    setLanguage(PEOPLE.hnin, 'en');
    const { context, page } = await pageAs(browser, hnin, DESKTOP);
    await page.goto('/stock/levels');
    const row = (name: string) =>
      page.getByRole('row').filter({ has: page.getByTestId(`level-row-${productId(name)}`) });
    await expect(row('Shampoo')).toContainText('Low stock');
    await expect(page.getByTestId(`level-quantity-${productId('Shampoo')}`)).toHaveText('2');
    await expect(row('Pomade')).not.toContainText('Low stock');
    await page.getByTestId(`set-threshold-${productId('Pomade')}`).click();
    const dialog = page.getByTestId('threshold-dialog');
    await dialog.getByTestId('threshold-default').click();
    await dialog.getByRole('textbox').fill('6');
    await page.getByTestId('threshold-save').click();
    await expect(dialog).toHaveCount(0);
    // Pomade 5 is now at or below its own threshold of 6.
    await expect(row('Pomade')).toContainText('Low stock');
    await expect(row('Pomade')).toContainText('6');
    await context.close();
  });
});

test.describe('7.5 Ma Hnin — the Pomade movements, the drawer, Recompute; axe, MM and EN, 360 px', () => {
  test('lists the Pomade movements with their balances, opens one, recomputes after a drifted level', async ({
    browser,
  }) => {
    await resetProduct('Pomade');
    setLanguage(PEOPLE.hnin, 'en');
    const { context, page } = await pageAs(browser, hnin, DESKTOP);
    await page.goto('/stock/movements');
    await page.getByTestId('movements-product').click();
    await page.getByTestId(`picker-row-${productId('Pomade')}`).click();
    const table = page.getByRole('table');
    const rows = table
      .getByRole('row')
      .filter({ has: page.locator('[data-testid^="movement-row-"]') });
    await expect(rows.first()).toBeVisible();
    const quantity = (await levels()).find(
      (item) => item.product.id === productId('Pomade'),
    )?.quantity_on_hand;
    // The newest row's balance is the level: open it in the drawer.
    await rows.first().click();
    await expect(page.getByTestId('movement-drawer')).toBeVisible();
    await expect(page.getByTestId('movement-balance')).toHaveText(String(quantity));
    expect(await violations(page)).toStrictEqual([]);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('movement-drawer')).toHaveCount(0);
    // The cache drifts without a movement; Recompute repairs it and says how many it checked.
    const rowsAtBranch = Number(
      sql(`SELECT count(*) FROM branch_stock_levels WHERE branch_id = '${branchId}';`).trim(),
    );
    sql(
      `UPDATE branch_stock_levels SET quantity_on_hand = quantity_on_hand + 2
       WHERE branch_id = '${branchId}' AND product_id = '${productId('Pomade')}';`,
    );
    await page.getByTestId('movements-recompute').click();
    await page.getByRole('alertdialog').getByRole('button').last().click();
    await expect(page.getByTestId('recompute-result')).toHaveText(
      `Checked ${rowsAtBranch} · fixed 1`,
    );
    const back = (await levels()).find((item) => item.product.id === productId('Pomade'));
    expect(back?.quantity_on_hand).toBe(quantity);
    // A second recompute has nothing to fix. The first dialog closes after the answer: wait for it to be gone.
    await expect(page.getByRole('alertdialog')).toBeHidden();
    await page.getByTestId('movements-recompute').click();
    await page.getByRole('alertdialog').getByRole('button').last().click();
    await expect(page.getByTestId('recompute-result')).toContainText('fixed 0');
    const answer = await hninApi.post('/api/v1/stock-levels/recompute', {
      headers: APP_HEADERS,
      data: { branch_id: branchId },
    });
    expect((await readJson(recomputeSchema, answer)).fixed).toBe(0);
    await context.close();
  });

  for (const [name, language] of [
    ['MM', 'my'],
    ['EN', 'en'],
  ] as const) {
    test(`axe on Stock levels, Movements and Usage, and no sideways scroll at 360 px — ${name}`, async ({
      browser,
    }) => {
      setLanguage(PEOPLE.hnin, language);
      const desktop = await pageAs(browser, hnin, DESKTOP);
      for (const [path, testId] of [
        ['/stock/levels', 'stock-levels'],
        ['/stock/movements', 'stock-movements'],
        ['/stock/usage', 'stock-usage'],
      ] as const) {
        await desktop.page.goto(path);
        await expect(desktop.page.getByTestId(testId)).toBeVisible();
        expect(await violations(desktop.page), `${path} at 1280`).toStrictEqual([]);
      }
      await desktop.context.close();
      const phone = await pageAs(browser, hnin, MOBILE);
      for (const [path, testId] of [
        ['/stock/levels', 'stock-levels'],
        ['/stock/movements', 'stock-movements'],
        ['/stock/usage', 'stock-usage'],
      ] as const) {
        await phone.page.goto(path);
        await expect(phone.page.getByTestId(testId)).toBeVisible();
        expect(await scrollsSideways(phone.page), `${path} at 360`).toBe(false);
        expect(await violations(phone.page), `${path} at 360`).toStrictEqual([]);
      }
      await phone.context.close();
    });
  }
});
