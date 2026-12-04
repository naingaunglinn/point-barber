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
  giveReason,
  pageAs,
  sessionOf,
  setLanguage,
  walkinViolations,
} from './helpers/walkin.js';

// add-stock-counts group 7 (tasks 7.1 / 7.2) — the count flows end to end on the stack (AD-STK-05 · AD-WIZ-01 ·
// AD-RSN-01 · AD-PERM-02 · AD-QA-01 / 03 · P6.CNT.01 – 08). Ma Hnin (manager of B3), U Kyaw Zin (admin, company
// scope) and Ko Aung (barber of B3). A stack that has run before keeps its stock, its counts and any product other
// specs made, so each flow cancels the count in progress it finds, sets the levels it needs through the adjustment
// API and counts every other product at its own quantity through the API, so the count can be posted with only
// the scenario's differences. The branch of the chip is chosen in the address (`?branch=B2`). Elements by test id
// or role, never by text (CG-TEST-06). Code requests in this file: 3, verifies: 3 (≤ 8 each — e2e/README.md).
// The Movements screen belongs to add-stock-levels-usage part B2; the movement is read from the database here.

test.describe.configure({ mode: 'serial' });

const PEOPLE = {
  admin: 'kyawzin@point.test',
  hnin: 'hnin@point.test',
  aung: 'aung@point.test',
} as const;

let admin: Session;
let hnin: Session;
let aung: Session;
let adminApi: APIRequestContext;
let hninApi: APIRequestContext;

const idOf = (query: string): string => sql(query).trim();
const branch = (code: string): string => idOf(`SELECT id FROM branches WHERE code = '${code}';`);
const product = (name: string): string =>
  idOf(`SELECT id FROM products WHERE name_en = '${name}';`);
const reason = (name: string): string =>
  idOf(`SELECT id FROM stock_adjustment_reasons WHERE name_en = '${name}';`);

test.beforeAll(async ({ playwright }) => {
  await restartApi(playwright);
  admin = await sessionOf(playwright, PEOPLE.admin);
  hnin = await sessionOf(playwright, PEOPLE.hnin);
  aung = await sessionOf(playwright, PEOPLE.aung);
  adminApi = await apiAs(playwright, admin);
  hninApi = await apiAs(playwright, hnin);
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
  await adminApi.dispose();
  await hninApi.dispose();
});

const levelsBody = z.object({
  items: z.array(z.object({ product: z.object({ id: z.string() }), quantity_on_hand: z.number() })),
});
const reasonsBody = z.object({ items: z.array(z.object({ id: z.string() })) });
const listBody = z.object({ items: z.array(z.object({ id: z.string() })) });
const countBody = z.object({
  id: z.string(),
  progress: z.object({ counted: z.number(), total: z.number() }),
  items: z.array(
    z.object({
      id: z.string(),
      product: z.object({ id: z.string() }),
      counted_quantity: z.number().nullable(),
    }),
  ),
});

async function levelsAt(api: APIRequestContext, branchId: string): Promise<Map<string, number>> {
  const levels = await readJson(
    levelsBody,
    await api.get(`/api/v1/stock-levels?branch_id=${branchId}&limit=100`),
  );
  return new Map(levels.items.map((level) => [level.product.id, level.quantity_on_hand]));
}

/** Brings a product's quantity at a branch to `target` with one manual adjustment (stock enters through the ledger). */
async function setQuantity(
  api: APIRequestContext,
  branchId: string,
  productId: string,
  target: number,
): Promise<void> {
  const current = (await levelsAt(api, branchId)).get(productId) ?? 0;
  if (current === target) return;
  const reasons = await readJson(
    reasonsBody,
    await api.get('/api/v1/stock-adjustment-reasons?status=1'),
  );
  const first = reasons.items[0];
  if (first === undefined) throw new Error('no adjustment reason');
  const adjusted = await api.post('/api/v1/stock-adjustments', {
    headers: { ...APP_HEADERS, 'Idempotency-Key': randomUUID() },
    data: {
      branch_id: branchId,
      product_id: productId,
      quantity_delta: target - current,
      reason_id: first.id,
    },
  });
  if (adjusted.status() !== 201 && adjusted.status() !== 200) {
    throw new Error(`adjustment answered ${adjusted.status()}`);
  }
}

/** Cancels the count a earlier run left in progress at the branch (one in progress per branch — P6-RULE-12). */
async function resetCounts(api: APIRequestContext, branchId: string): Promise<void> {
  const open = await readJson(
    listBody,
    await api.get(`/api/v1/stock-counts?branch_id=${branchId}&status=1`),
  );
  for (const count of open.items) {
    const cancelled = await api.post(`/api/v1/stock-counts/${count.id}/cancel`, {
      headers: APP_HEADERS,
      data: { reason: 'e2e reset' },
    });
    if (cancelled.status() !== 200) throw new Error(`cancel answered ${cancelled.status()}`);
  }
}

async function readCount(api: APIRequestContext, id: string): Promise<z.infer<typeof countBody>> {
  return readJson(countBody, await api.get(`/api/v1/stock-counts/${id}`));
}

/**
 * Counts every line that is not one of `known` at the product's own quantity through the API, so the count
 * differs only where the flow makes it differ. Returns the line ids of the known products.
 */
async function countOthers(
  api: APIRequestContext,
  countId: string,
  branchId: string,
  known: readonly string[],
): Promise<Map<string, string>> {
  const count = await readCount(api, countId);
  const levels = await levelsAt(api, branchId);
  const others = count.items.filter((line) => !known.includes(line.product.id));
  if (others.length > 0) {
    const patched = await api.patch(`/api/v1/stock-counts/${countId}/items`, {
      headers: APP_HEADERS,
      data: {
        items: others.map((line) => ({
          item_id: line.id,
          counted_quantity: levels.get(line.product.id) ?? 0,
        })),
      },
    });
    if (patched.status() !== 200) throw new Error(`entry answered ${patched.status()}`);
  }
  return new Map(
    count.items
      .filter((line) => known.includes(line.product.id))
      .map((line) => [line.product.id, line.id]),
  );
}

async function expectNoOverflow(page: Page, width: number): Promise<void> {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    width,
  );
}

/** Axe reads the colours at the moment it runs, so a button still fading in (a pressed tab) would read as low contrast. */
async function expectNoViolations(page: Page): Promise<void> {
  await page.evaluate(() =>
    Promise.all(document.getAnimations().map((animation) => animation.finished)),
  );
  expect((await new AxeBuilder({ page }).analyze()).violations).toStrictEqual([]);
}

/** Types a quantity into a line's field and leaves it, which saves the line. */
async function enter(page: Page, lineId: string, quantity: number): Promise<void> {
  const field = page.getByTestId(`count-quantity-${lineId}`);
  await field.fill(String(quantity));
  await field.press('Tab');
}

/** Opens Review, then Post count, and confirms; the page ends on the posted lock banner. */
async function postOnScreen(page: Page): Promise<void> {
  await page.getByTestId('count-review-next').click();
  await expect(page.getByTestId('count-review')).toBeVisible();
  await page.getByTestId('count-post').click();
  await page.getByRole('alertdialog').getByRole('button').last().click();
  await expect(page.locator('[data-slot="lock-banner"]')).toBeVisible();
}

test.describe('7.1 Flow "count at Point 3.0 and post" — Ma Hnin, phone, Myanmar', () => {
  test('Ma Hnin counts Pomade 4 (Lost), Hair colour black 3 and Shampoo 3, sees Pomade −1 in Different, posts, and the movement is COUNT_ADJUST −1', async ({
    browser,
  }) => {
    const b3 = branch('B3');
    const pomade = product('Pomade');
    const black = product('Hair colour black');
    const shampoo = product('Shampoo');
    await resetCounts(hninApi, b3);
    await setQuantity(hninApi, b3, pomade, 5);
    await setQuantity(hninApi, b3, black, 3);
    await setQuantity(hninApi, b3, shampoo, 3);
    setLanguage(PEOPLE.hnin, 'my');

    const phone = await pageAs(browser, hnin, MOBILE);
    const { page } = phone;
    await page.goto('/stock/counts');
    await expect(page.getByTestId('stock-counts')).toBeVisible();
    await page.getByTestId('count-start').click();
    await page.getByTestId('count-start-confirm').click();
    await expect(page.getByTestId('count-entry')).toBeVisible();
    const countId = page.url().split('/').at(-1) ?? '';

    // The count is blind: nothing but empty fields, in the API answer and on the screen.
    const lines = await countOthers(hninApi, countId, b3, [pomade, black, shampoo]);
    const pomadeLine = lines.get(pomade) ?? '';
    const blackLine = lines.get(black) ?? '';
    const shampooLine = lines.get(shampoo) ?? '';
    await page.reload();
    await expect(page.getByTestId(`count-quantity-${pomadeLine}`)).toHaveValue('');
    await expectNoViolations(page);
    await expectNoOverflow(page, MOBILE.width);

    await enter(page, pomadeLine, 4);
    await page.getByTestId(`count-details-${pomadeLine}`).click();
    await page.getByTestId(`count-reason-${pomadeLine}-${reason('Lost')}`).click();
    await enter(page, blackLine, 3);
    await enter(page, shampooLine, 3);
    await expect
      .poll(async () => {
        const count = await readCount(hninApi, countId);
        return count.progress.counted === count.progress.total;
      })
      .toBe(true);

    await page.getByTestId('count-review-next').click();
    await expect(page.getByTestId('count-review')).toBeVisible();
    await page.getByTestId('count-tab-different').click();
    await expect(page.getByTestId(`count-table-row-${pomadeLine}`)).toContainText('−1');
    await expect(page.getByTestId(`count-table-row-${shampooLine}`)).toHaveCount(0);
    await expectNoViolations(page);
    await expectNoOverflow(page, MOBILE.width);

    await page.getByTestId('count-post').click();
    await page.getByRole('alertdialog').getByRole('button').last().click();
    await expect(page.locator('[data-slot="lock-banner"]')).toBeVisible();
    await expect(page.getByTestId('count-values')).toBeVisible();
    await expectNoOverflow(page, MOBILE.width);
    await phone.context.close();

    // Posting wrote one COUNT_ADJUST (type 7) of −1 for Pomade; the line keeps the reason Lost.
    expect(
      idOf(
        `SELECT movement_type || ',' || quantity_delta FROM stock_movements WHERE stock_count_item_id = '${pomadeLine}';`,
      ),
    ).toBe('7,-1');
    expect(
      idOf(
        `SELECT count(*) FROM stock_movements WHERE stock_count_item_id IN ('${blackLine}', '${shampooLine}');`,
      ),
    ).toBe('0');
    expect(
      idOf(
        `SELECT r.name_en FROM stock_count_items i JOIN stock_adjustment_reasons r ON r.id = i.adjustment_reason_id WHERE i.id = '${pomadeLine}';`,
      ),
    ).toBe('Lost');
    expect((await levelsAt(hninApi, b3)).get(pomade)).toBe(4);
  });
});

test.describe('7.2 Flows "opening count", "cancel" and "read only" — desktop, English', () => {
  test('U Kyaw Zin posts the opening count at Point 2.0, the levels are created; a count at Point 3.0 is cancelled with a reason', async ({
    browser,
  }) => {
    const b2 = branch('B2');
    const b3 = branch('B3');
    const pomade = product('Pomade');
    const black = product('Hair colour black');
    const shampoo = product('Shampoo');
    await resetCounts(adminApi, b2);
    await resetCounts(adminApi, b3);
    setLanguage(PEOPLE.admin, 'en');

    const desk = await pageAs(browser, admin, DESKTOP);
    const { page } = desk;
    await page.goto('/stock/counts?branch=B2');
    await expect(page.getByTestId('stock-counts')).toBeVisible();
    await page.getByTestId('count-start').click();
    await page.getByTestId('count-start-confirm').click();
    await expect(page.getByTestId('count-entry')).toBeVisible();
    const countId = page.url().split('/').at(-1) ?? '';
    const lines = await countOthers(adminApi, countId, b2, [pomade, black, shampoo]);
    await page.reload();
    await enter(page, lines.get(pomade) ?? '', 4);
    await enter(page, lines.get(black) ?? '', 2);
    await enter(page, lines.get(shampoo) ?? '', 2);
    await expect
      .poll(async () => {
        const count = await readCount(adminApi, countId);
        return count.progress.counted === count.progress.total;
      })
      .toBe(true);
    await postOnScreen(page);
    const levels = await levelsAt(adminApi, b2);
    expect(levels.get(pomade)).toBe(4);
    expect(levels.get(black)).toBe(2);
    expect(levels.get(shampoo)).toBe(2);

    // A count at Point 3.0 is cancelled with a reason: the lock banner, no fields, no movement.
    await page.goto('/stock/counts?branch=B3');
    await page.getByTestId('count-start').click();
    await page.getByTestId('count-start-confirm').click();
    await expect(page.getByTestId('count-entry')).toBeVisible();
    const cancelledId = page.url().split('/').at(-1) ?? '';
    await page.getByTestId('count-cancel').click();
    await giveReason(page, 'Started by mistake');
    await expect(page.locator('[data-slot="lock-banner"]')).toBeVisible();
    await expect(page.getByTestId('count-entry')).toHaveCount(0);
    await expect(page.getByTestId('count-cancel')).toHaveCount(0);
    expect(
      idOf(
        `SELECT count(*) FROM stock_movements m JOIN stock_count_items i ON i.id = m.stock_count_item_id WHERE i.stock_count_id = '${cancelledId}';`,
      ),
    ).toBe('0');
    await desk.context.close();
  });

  test('Ko Aung sees the counts list without Start count and a blind count as text', async ({
    browser,
  }) => {
    const b3 = branch('B3');
    await resetCounts(adminApi, b3);
    const started = await adminApi.post('/api/v1/stock-counts', {
      headers: APP_HEADERS,
      data: { branch_id: b3 },
    });
    expect(started.status()).toBe(201);
    const { id } = await readJson(z.object({ id: z.string() }), started);
    setLanguage(PEOPLE.aung, 'en');

    const desk = await pageAs(browser, aung, DESKTOP);
    const { page } = desk;
    await page.goto('/stock/counts');
    await expect(page.getByTestId('stock-counts')).toBeVisible();
    await expect(page.getByRole('table')).toBeVisible();
    await expect(page.getByTestId('count-start')).toHaveCount(0);
    await expectNoViolations(page);

    await page.goto(`/stock/counts/${id}`);
    await expect(page.getByTestId('count-values')).toBeVisible();
    await expect(page.getByTestId('count-entry')).toHaveCount(0);
    await expect(page.getByTestId('count-review-next')).toHaveCount(0);
    await expect(page.getByTestId('count-cancel')).toHaveCount(0);
    await desk.context.close();
    await resetCounts(adminApi, b3);
  });
});
