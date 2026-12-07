import { AxeBuilder } from '@axe-core/playwright';
import type { Locator, Page } from '@playwright/test';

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

// add-product-catalogue group 9 (tasks 9.1 – 9.3) — the product catalogue end to end on the stack (AD-STK-01 ·
// AD-SET-04 · AD-NAV-02 · AD-PERM-02 · AD-STATE-04 · AD-QA-01 · AD-QA-03 · P6.CAT.02 / 06 · P6.PRD.03 / 05 – 07 ·
// P6.SUP.03 / 06 / 07 · P6.RSN.02 – 05 · D-STK-05): U Kyaw Zin (Admin, company scope) adds a category, orders
// the categories, adds Hair wax, changes Pomade's price, switches Hair wax to Shop use, archives and restores
// it, adds and archives suppliers, adds, disables and orders stock adjustment reasons; Ma Hnin (Manager, B3) sees
// Stock › Products and Suppliers read-only at 360 × 800 in Myanmar and no reasons entry; Ko Aung has no Stock.
// The catalogue is company-wide and the suite shares one database, so every flow puts back what it changed: the
// rows it added end archived (the reason is removed: reasons have no archive), Pomade's price and the category and
// reason orders are written back. Elements by test id or role, never by text (CG-TEST-06). Code requests in this
// file: 3, verifies: 3 (≤ 8 each — e2e/README.md).

test.describe.configure({ mode: 'serial' });

const KYAW_ZIN = 'kyawzin@point.test';
const HNIN = 'hnin@point.test';
const WCAG_21_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

const SHAVING = { mm: 'မုတ်ဆိတ်ရိတ်', en: 'Shaving' };
// Each run adds its own rows (a name of its own per language and per viewport), so no two runs of a database
// ever hold the same SKU or name and a lookup finds exactly one row.
const WAXES = {
  en: { mm: 'ဆံပင်ဖယောင်း', en: 'Hair wax', sku: 'WAX-001' },
  my: { mm: 'ဆံပင်ဖယောင်း ၂', en: 'Hair wax 2', sku: 'WAX-002' },
} as const;
const GOLDENS = { desktop: 'Golden Comb Supplies', phone: 'Golden Comb Supplies 360' } as const;
const archiveAdded = (): string =>
  [
    ...Object.values(WAXES).map(
      ({ sku }) =>
        `UPDATE products SET archived_at = now() WHERE sku = '${sku}' AND archived_at IS NULL;`,
    ),
    ...Object.values(GOLDENS).map(
      (name) =>
        `UPDATE suppliers SET archived_at = now() WHERE name = '${name}' AND archived_at IS NULL;`,
    ),
  ].join('\n');
const SHWE_HLA = 'Shwe Hla Trading';
const EXPIRED = { mm: 'သက်တမ်းကုန်', en: 'Expired' };

let admin: Session;
let hnin: Session;
let aung: Session;

test.beforeAll(async ({ playwright }) => {
  await restartApi(playwright);
  admin = await sessionOf(playwright, KYAW_ZIN);
  hnin = await sessionOf(playwright, HNIN);
  aung = await sessionOf(playwright, PEOPLE.aung);
});
test.beforeEach(() => {
  walkinViolations.length = 0;
  // A run that stopped half-way: none of the rows of the flows is left active, Pomade has its price, Shwe Hla
  // and Lost are active. (Names are unique among the non-archived rows only.)
  sql(
    `UPDATE product_categories SET archived_at = now() WHERE name_en = '${SHAVING.en}' AND archived_at IS NULL;
     ${archiveAdded()}
     UPDATE suppliers SET archived_at = NULL WHERE name = '${SHWE_HLA}';
     UPDATE stock_adjustment_reasons SET status = 1 WHERE name_en = 'Lost';
     UPDATE products SET sell_price_amount = 12000 WHERE sku = 'PMD-001' AND is_sellable;`,
  );
  removeAddedReason();
});
test.afterEach(() => {
  expect(walkinViolations, 'securitypolicyviolation events').toStrictEqual([]);
});

const one = (statement: string): string => sql(statement).trim();
/**
 * A reason is never archived or deleted by the product (D-STK-05: disabled and enabled only), and its Myanmar name
 * stays taken while the row exists; so the reason a flow added is removed from the database as test set-up, which
 * is what lets the second viewport and a second run add it again. Nothing refers to it (no movement uses it).
 */
function removeAddedReason(): void {
  // hard-delete: CG-TEST-09 — test set-up: the reason a flow added; reasons have no archive and no movement uses it
  sql(`DELETE FROM stock_adjustment_reasons WHERE name_en = '${EXPIRED.en}';`);
}
const idOfCategory = (nameEn: string) =>
  one(`SELECT id FROM product_categories WHERE name_en = '${nameEn}' AND archived_at IS NULL;`);
/** The one active row a statement finds; two rows (or none) is a failure of the test's own set-up. */
function theOne(statement: string): string {
  const rows = sql(statement)
    .trim()
    .split('\n')
    .filter((row) => row !== '');
  expect(rows, statement).toHaveLength(1);
  return rows[0] ?? '';
}
const idOfProduct = (sku: string) =>
  theOne(`SELECT id FROM products WHERE sku = '${sku}' AND archived_at IS NULL;`);
const idOfSupplier = (name: string) =>
  theOne(`SELECT id FROM suppliers WHERE name = '${name}' AND archived_at IS NULL;`);
const idOfReason = (nameEn: string) =>
  one(`SELECT id FROM stock_adjustment_reasons WHERE name_en = '${nameEn}';`);
const categoryOrder = () =>
  one(
    `SELECT name_en FROM product_categories WHERE archived_at IS NULL ORDER BY sort_order, id;`,
  ).split('\n');
const reasonOrder = () =>
  one(`SELECT name_en FROM stock_adjustment_reasons ORDER BY sort_order, id;`).split('\n');

/** The row of a shared reorder list that holds an element with this test id. */
const rowOf = (page: Page, list: string, testId: string): Locator =>
  page
    .getByTestId(list)
    .locator('li')
    .filter({ has: page.getByTestId(testId) });
/** "Save order" — the one button of the list outside its rows. */
const saveOrderButton = (page: Page, list: string): Locator =>
  page.getByTestId(list).locator(':scope > div > button');
const moveUp = (row: Locator): Locator => row.locator('button[aria-describedby]').first();

async function expectNoSideScroll(page: Page): Promise<void> {
  const width = await page.evaluate(() => ({
    page: document.documentElement.scrollWidth,
    window: window.innerWidth,
  }));
  expect(width.page).toBeLessThanOrEqual(width.window);
}
async function axeViolations(page: Page, include?: string): Promise<string[]> {
  const builder = new AxeBuilder({ page }).withTags(WCAG_21_AA);
  const { violations } = await (
    include === undefined ? builder : builder.include(include)
  ).analyze();
  return violations.map(
    ({ id, nodes }) => `${id}: ${nodes.map(({ target }) => target.join(' ')).join(' | ')}`,
  );
}
/** Waits until the open dialog or drawer has stopped animating (axe would blend its hint text). */
async function settled(page: Page, role: 'dialog'): Promise<void> {
  await page.getByRole(role).evaluate(async (node) => {
    await Promise.all(node.getAnimations({ subtree: true }).map((animation) => animation.finished));
  });
}
/** Confirms the open alert dialog: the footer's last button (AD-LAY-04). */
async function confirm(page: Page): Promise<void> {
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button').last().click();
  await expect(dialog).toBeHidden();
}
const answered = (page: Page, method: string, tail: string) =>
  page.waitForResponse((res) => res.request().method() === method && res.url().endsWith(tail));
const priceInput = (page: Page): Locator =>
  page.getByTestId('product-field-sell_price_amount').getByRole('textbox');

test.describe('9.1 U Kyaw Zin works the product catalogue (1280 × 800)', () => {
  for (const language of ['en', 'my'] as const) {
    const waxRow = WAXES[language];
    test(`${language.toUpperCase()} — add the category "${SHAVING.en}", move Hair care first, add ${waxRow.en}, change Pomade's price, switch ${waxRow.en} to Shop use, archive and restore it`, async ({
      browser,
    }) => {
      setLanguage(KYAW_ZIN, language);
      const { context, page } = await pageAs(browser, admin, DESKTOP);
      const before = one(
        `SELECT id || ':' || sort_order FROM product_categories WHERE archived_at IS NULL ORDER BY sort_order, id;`,
      ).split('\n');
      try {
        // The category: added last, then Hair care moved to the front and the order saved.
        await page.goto('/stock/products');
        await expect(page.getByTestId('category-panel')).toBeVisible();
        await page.getByTestId('category-new').click();
        await page.getByTestId('category-name-mm').fill(SHAVING.mm);
        await page.getByTestId('category-name-en').fill(SHAVING.en);
        const created = answered(page, 'POST', '/product-categories');
        await page.getByTestId('category-save').click();
        expect((await created).status()).toBe(201);
        const shaving = idOfCategory(SHAVING.en);
        await expect(page.getByTestId(`category-row-${shaving}`)).toBeVisible();
        expect(categoryOrder().at(-1)).toBe(SHAVING.en);

        const careRow = rowOf(
          page,
          'categories-order',
          `category-row-${idOfCategory('Hair care')}`,
        );
        for (let step = 0; step < 2; step += 1) await moveUp(careRow).click();
        const reordered = answered(page, 'PUT', '/product-categories/order');
        await saveOrderButton(page, 'categories-order').click();
        expect((await reordered).status()).toBe(200);
        expect(categoryOrder()[0]).toBe('Hair care');

        // The product: Hair wax in Styling, sold at 10,000, threshold 2.
        await page.getByTestId('product-new').click();
        await expect(page.getByTestId('product-new-screen')).toBeVisible();
        await page.getByTestId(`product-category-${idOfCategory('Styling')}`).click();
        await page.getByTestId('product-name-mm').fill(waxRow.mm);
        await page.getByTestId('product-name-en').fill(waxRow.en);
        await page.getByTestId('product-sku').fill(waxRow.sku);
        await priceInput(page).fill('10000');
        await page.getByTestId('product-threshold').fill('2');
        const added = answered(page, 'POST', '/products');
        await page.getByTestId('product-save').click();
        expect((await added).status()).toBe(201);
        await expect(page).toHaveURL(/\/stock\/products\/[0-9a-f-]{36}$/);
        const wax = idOfProduct(waxRow.sku);
        expect(one(`SELECT sell_price_amount FROM products WHERE id = '${wax}';`)).toBe('10000');

        // Pomade's price: 12,000 → 13,000.
        await page.goto(`/stock/products/${idOfProduct('PMD-001')}`);
        await expect(page.getByTestId('product-detail')).toBeVisible();
        await priceInput(page).fill('13000');
        const edited = answered(page, 'PATCH', `/products/${idOfProduct('PMD-001')}`);
        await page.getByTestId('product-save').click();
        expect((await edited).status()).toBe(200);
        expect(one(`SELECT sell_price_amount FROM products WHERE sku = 'PMD-001';`)).toBe('13000');

        // Hair wax to Shop use: the price field goes and the price is cleared.
        await page.goto(`/stock/products/${wax}`);
        await page.getByTestId('product-shop-use').click();
        await expect(page.getByTestId('product-field-sell_price_amount')).toHaveCount(0);
        const shopUse = answered(page, 'PATCH', `/products/${wax}`);
        await page.getByTestId('product-save').click();
        expect((await shopUse).status()).toBe(200);
        expect(
          one(
            `SELECT is_sellable || ':' || coalesce(sell_price_amount::text, '-') FROM products WHERE id = '${wax}';`,
          ),
        ).toBe('false:-');

        // Archive it, find it under "Show archived", restore it.
        // Archive is destructive, so it sits in the "More" menu of the page header (AD-LAY-04), not beside the title.
        await page.locator('[data-slot="page-actions"] [aria-haspopup="menu"]').click();
        await page.getByTestId('product-archive').click();
        const archived = answered(page, 'POST', `/products/${wax}/archive`);
        await confirm(page);
        expect((await archived).status()).toBe(200);
        expect(one(`SELECT archived_at IS NOT NULL FROM products WHERE id = '${wax}';`)).toBe('t');
        await page.goto('/stock/products');
        await expect(page.getByTestId(`product-row-${wax}`)).toHaveCount(0);
        await page.getByTestId('products-archived').click();
        await expect(page.getByTestId(`product-row-${wax}`)).toBeVisible();
        await page.getByTestId(`product-row-${wax}`).click();
        const restored = answered(page, 'POST', `/products/${wax}/restore`);
        await page.getByTestId('product-restore').click();
        expect((await restored).status()).toBe(200);
        expect(one(`SELECT archived_at IS NULL FROM products WHERE id = '${wax}';`)).toBe('t');
      } finally {
        // Put the catalogue back: the added rows archived, Pomade's price and the category order as they were.
        sql(
          `UPDATE products SET archived_at = now() WHERE sku = '${waxRow.sku}' AND archived_at IS NULL;
           UPDATE products SET sell_price_amount = 12000 WHERE sku = 'PMD-001';
           UPDATE product_categories SET archived_at = now() WHERE name_en = '${SHAVING.en}' AND archived_at IS NULL;
           ${before
             .map((pair) => {
               const [id, position] = pair.split(':');
               return `UPDATE product_categories SET sort_order = ${position} WHERE id = '${id}';`;
             })
             .join('\n')}`,
        );
        await context.close();
      }
    });
  }
});

test.describe('9.2 U Kyaw Zin works suppliers and stock adjustment reasons (1280 × 800 and 360 × 800)', () => {
  for (const [viewport, name, golden] of [
    [DESKTOP, '1280 × 800', GOLDENS.desktop],
    [MOBILE, '360 × 800', GOLDENS.phone],
  ] as const) {
    test(`${name} — add ${golden}, archive and restore ${SHWE_HLA}; add ${EXPIRED.en}, disable and enable Lost, move Entry error first`, async ({
      browser,
    }) => {
      setLanguage(KYAW_ZIN, 'en');
      const { context, page } = await pageAs(browser, admin, viewport);
      const before = one(
        `SELECT id || ':' || sort_order FROM stock_adjustment_reasons ORDER BY sort_order, id;`,
      ).split('\n');
      try {
        // Suppliers: add one, archive and restore another.
        await page.goto('/stock/suppliers');
        await expect(page.getByTestId('suppliers-list')).toBeVisible();
        await page.getByTestId('supplier-new').click();
        await page.getByTestId('supplier-name').fill(golden);
        await page.getByTestId('supplier-phone').fill('09 400 000 111');
        const created = answered(page, 'POST', '/suppliers');
        await page.getByTestId('supplier-save').click();
        expect((await created).status()).toBe(201);
        await expect(page.getByTestId(`supplier-row-${idOfSupplier(golden)}`)).toBeVisible();

        const shwe = idOfSupplier(SHWE_HLA);
        await page.getByTestId(`supplier-row-${shwe}`).click();
        const archiving = answered(page, 'POST', `/suppliers/${shwe}/archive`);
        await page.getByTestId('supplier-archive').click();
        await confirm(page);
        expect((await archiving).status()).toBe(200);
        await expect(page.getByTestId(`supplier-row-${shwe}`)).toHaveCount(0);
        await page.getByTestId('suppliers-archived').click();
        await page.getByTestId(`supplier-row-${shwe}`).click();
        const restoring = answered(page, 'POST', `/suppliers/${shwe}/restore`);
        await page.getByTestId('supplier-restore').click();
        expect((await restoring).status()).toBe(200);
        expect(one(`SELECT archived_at IS NULL FROM suppliers WHERE id = '${shwe}';`)).toBe('t');

        // Reasons: add Expired, disable and enable Lost, Entry error first.
        await page.goto('/settings/stock-adjustment-reasons');
        await expect(page.getByTestId('adjustment-reasons-list')).toBeVisible();
        await page.getByTestId('adjustment-reason-new').click();
        await page.getByTestId('adjustment-reason-name-mm').fill(EXPIRED.mm);
        await page.getByTestId('adjustment-reason-name-en').fill(EXPIRED.en);
        const added = answered(page, 'POST', '/stock-adjustment-reasons');
        await page.getByTestId('adjustment-reason-save').click();
        expect((await added).status()).toBe(201);
        await expect(page.getByTestId('adjustment-reason-form')).toBeHidden();
        expect(reasonOrder().at(-1)).toBe(EXPIRED.en);

        const lost = idOfReason('Lost');
        const disabling = answered(page, 'POST', `/stock-adjustment-reasons/${lost}/status`);
        await page.getByTestId(`adjustment-reason-toggle-${lost}`).click();
        expect((await disabling).status()).toBe(200);
        expect(one(`SELECT status FROM stock_adjustment_reasons WHERE id = '${lost}';`)).toBe('0');
        await expect(
          rowOf(page, 'adjustment-reasons-order', `adjustment-reason-row-${lost}`).locator(
            '[data-slot="status-badge"]',
          ),
        ).toBeVisible();
        const enabling = answered(page, 'POST', `/stock-adjustment-reasons/${lost}/status`);
        await page.getByTestId(`adjustment-reason-toggle-${lost}`).click();
        expect((await enabling).status()).toBe(200);
        expect(one(`SELECT status FROM stock_adjustment_reasons WHERE id = '${lost}';`)).toBe('1');

        const entryRow = `adjustment-reason-row-${idOfReason('Entry error')}`;
        const entry = rowOf(page, 'adjustment-reasons-order', entryRow);
        // The place on the screen: the list is ordered by sort order, then name, which SQL cannot repeat.
        const shown = await page
          .locator('[data-testid^="adjustment-reason-row-"]')
          .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-testid')));
        const position = shown.indexOf(entryRow);
        expect(position).toBeGreaterThan(0);
        for (let step = 0; step < position; step += 1) await moveUp(entry).click();
        const reordered = answered(page, 'PUT', '/stock-adjustment-reasons/order');
        await saveOrderButton(page, 'adjustment-reasons-order').click();
        expect((await reordered).status()).toBe(200);
        expect(reasonOrder()[0]).toBe('Entry error');
        await expectNoSideScroll(page);
      } finally {
        removeAddedReason();
        sql(
          `UPDATE stock_adjustment_reasons SET status = 1 WHERE name_en = 'Lost';
           UPDATE suppliers SET archived_at = now() WHERE name = '${golden}' AND archived_at IS NULL;
           ${before
             .map((pair) => {
               const [id, order] = pair.split(':');
               return `UPDATE stock_adjustment_reasons SET sort_order = ${order} WHERE id = '${id}';`;
             })
             .join('\n')}`,
        );
        await context.close();
      }
    });
  }
});

test.describe('9.3 read-only for the Manager, nothing for the barber (360 × 800)', () => {
  test('Ma Hnin in Myanmar sees Stock › Products and Suppliers read-only and no reasons entry; axe on the list, the product page and the supplier drawer', async ({
    browser,
  }) => {
    setLanguage(HNIN, 'my');
    const { context, page } = await pageAs(browser, hnin, MOBILE);
    try {
      await page.goto('/more');
      const stock = page.getByTestId('more-stock');
      await expect(stock.locator('a[href="/stock/products"]')).toBeVisible();
      await expect(stock.locator('a[href="/stock/suppliers"]')).toBeVisible();
      await expect(page.locator('a[href="/settings/stock-adjustment-reasons"]')).toHaveCount(0);

      await page.goto('/stock/products');
      await expect(page.getByTestId('products-list')).toBeVisible();
      await expect(page.getByTestId('product-new')).toHaveCount(0);
      await expect(page.getByTestId('category-new')).toHaveCount(0);
      await expect(page.locator('[data-testid^="category-edit-"]')).toHaveCount(0);
      await expectNoSideScroll(page);
      expect(await axeViolations(page)).toStrictEqual([]);

      await page.goto(`/stock/products/${idOfProduct('PMD-001')}`);
      await expect(page.getByTestId('product-detail')).toBeVisible();
      await expect(page.getByTestId('product-save')).toHaveCount(0);
      await expect(page.getByTestId('product-archive')).toHaveCount(0);
      await expectNoSideScroll(page);
      expect(await axeViolations(page)).toStrictEqual([]);

      await page.goto('/stock/suppliers');
      await expect(page.getByTestId('suppliers-list')).toBeVisible();
      await expect(page.getByTestId('supplier-new')).toHaveCount(0);
      await expectNoSideScroll(page);
      await page.getByTestId(`supplier-row-${idOfSupplier(SHWE_HLA)}`).click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await expect(page.getByTestId('supplier-save')).toHaveCount(0);
      await expect(page.getByTestId('supplier-archive')).toHaveCount(0);
      await settled(page, 'dialog');
      expect(await axeViolations(page, '[role="dialog"]')).toStrictEqual([]);

      await page.goto('/settings/stock-adjustment-reasons');
      await expect(page.getByTestId('refused-page')).toBeVisible();
    } finally {
      setLanguage(HNIN, 'en');
      await context.close();
    }
  });

  test('U Kyaw Zin — axe on the reasons list at 360 × 800', async ({ browser }) => {
    setLanguage(KYAW_ZIN, 'en');
    const { context, page } = await pageAs(browser, admin, MOBILE);
    try {
      await page.goto('/settings/stock-adjustment-reasons');
      await expect(page.getByTestId('adjustment-reasons-order')).toBeVisible();
      await expectNoSideScroll(page);
      expect(await axeViolations(page)).toStrictEqual([]);
    } finally {
      await context.close();
    }
  });

  test('Ko Aung — no Stock in More; /stock/products is the "no access" page', async ({
    browser,
  }) => {
    setLanguage(PEOPLE.aung, 'en');
    const { context, page } = await pageAs(browser, aung, MOBILE);
    try {
      await page.goto('/more');
      await expect(page.getByTestId('more-name')).toBeVisible();
      await expect(page.locator('a[href="/stock/products"]')).toHaveCount(0);
      await expect(page.locator('a[href="/stock/suppliers"]')).toHaveCount(0);
      await page.goto('/stock/products');
      await expect(page.getByTestId('refused-page')).toBeVisible();
      await expect(page.getByTestId('products-list')).toHaveCount(0);
    } finally {
      await context.close();
    }
  });
});
