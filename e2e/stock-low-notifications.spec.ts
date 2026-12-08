import { randomUUID } from 'node:crypto';

import type { APIRequestContext } from '@playwright/test';
import { z } from 'zod';

import { expect, test } from './fixtures.js';
import { readJson } from './helpers/json.js';
import { APP_HEADERS } from './helpers/sign-in.js';
import { restartApi, sql } from './helpers/stack.js';
import {
  DESKTOP,
  PEOPLE,
  type Session,
  apiAs,
  pageAs,
  sessionOf,
  setLanguage,
  walkinViolations,
} from './helpers/walkin.js';

// add-stock-levels-usage task 8.2 — the low-stock notification and the realtime update end to end on the stack (Part 6
// §11 · P6-RULE-04 · API-RT-03 · AD-NTF-01 · AD-PERF-03 · AD-RT-01): Ma Hnin has Stock levels open on a second browser;
// Ko Aung uses up a Shampoo (3 → 2, the threshold) and her screen shows the new quantity without a reload; the
// `stock.low` notification is in her list and its link opens Stock levels filtered to Shampoo. The staff bell is not
// wired in the web app yet (add-notifications-inbox web part), so the notification is read from `GET /v1/notifications`,
// the same list the bell will show. A stack that has run before keeps its stock and its notifications, so the test sets
// Shampoo at B3 to 3 through the adjustment API first, which also re-arms the flag. Elements by test id or role, never
// by text (CG-TEST-06). Code requests in this file: 2, verifies: 2 (≤ 8 each — e2e/README.md).

test.describe.configure({ mode: 'serial' });

let aung: Session;
let hnin: Session;
let aungApi: APIRequestContext;
let hninApi: APIRequestContext;

test.beforeAll(async ({ playwright }) => {
  await restartApi(playwright);
  aung = await sessionOf(playwright, PEOPLE.aung);
  hnin = await sessionOf(playwright, PEOPLE.hnin);
  aungApi = await apiAs(playwright, aung);
  hninApi = await apiAs(playwright, hnin);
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
});

const idOf = (query: string): string => sql(query).trim();
const levelsBody = z.object({
  items: z.array(z.object({ product: z.object({ id: z.string() }), quantity_on_hand: z.number() })),
});
const idsBody = z.object({ items: z.array(z.object({ id: z.string() })) });
const notificationsBody = z.object({
  items: z.array(z.object({ link_path: z.string().nullable(), template_key: z.string() })),
});

async function quantityAt(
  api: APIRequestContext,
  branchId: string,
  productId: string,
): Promise<number> {
  const levels = await readJson(
    levelsBody,
    await api.get(`/api/v1/stock-levels?branch_id=${branchId}&limit=100`),
  );
  return levels.items.find((item) => item.product.id === productId)?.quantity_on_hand ?? 0;
}

async function setQuantity(
  api: APIRequestContext,
  branchId: string,
  productId: string,
  target: number,
): Promise<void> {
  const current = await quantityAt(api, branchId, productId);
  if (current === target) return;
  const reasons = await readJson(
    idsBody,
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

async function lowLinks(api: APIRequestContext, link: string): Promise<number> {
  const list = await readJson(notificationsBody, await api.get('/api/v1/notifications'));
  return list.items.filter(
    (item) => item.template_key === 'notification.stock.low' && item.link_path === link,
  ).length;
}

test.describe('8.2 Flow "Ko Aung uses up a Shampoo, Ma Hnin’s screen and her notifications follow"', () => {
  test('Ma Hnin’s Stock levels shows 2 without a reload; one stock.low is in her list and its link opens Stock levels filtered to Shampoo; Ko Aung has none', async ({
    browser,
  }) => {
    const b3 = idOf(`SELECT id FROM branches WHERE code = 'B3';`);
    const shampoo = idOf(`SELECT id FROM products WHERE name_en = 'Shampoo';`);
    const pomade = idOf(`SELECT id FROM products WHERE name_en = 'Pomade';`);
    const link = `/stock/levels?branch=${b3}&product=${shampoo}`;
    // Shampoo's threshold is 2: 3 is above it, so the next use crosses it and arms one notification.
    await setQuantity(hninApi, b3, shampoo, 3);
    setLanguage(PEOPLE.hnin, 'en');

    // The second browser: Ma Hnin has Stock levels open and sees 3.
    const second = await pageAs(browser, hnin, DESKTOP);
    await second.page.goto('/stock/levels');
    const quantity = second.page.getByTestId(`level-quantity-${shampoo}`);
    await expect(quantity).toHaveText('3');
    const before = await lowLinks(hninApi, link);

    // Ko Aung's usage (through the API, as his phone would send it) reaches her screen without a reload.
    const used = await aungApi.post('/api/v1/stock-usages', {
      headers: { ...APP_HEADERS, 'Idempotency-Key': randomUUID() },
      data: { product_id: shampoo, branch_id: b3 },
    });
    expect(used.status()).toBe(201);
    await expect(quantity).toHaveText('2');

    // One `stock.low` for Ma Hnin; none for Ko Aung, who holds no `stock.view`.
    await expect.poll(() => lowLinks(hninApi, link)).toBe(before + 1);
    expect(await lowLinks(aungApi, link)).toBe(0);

    // Its link opens Stock levels filtered to Shampoo: the one-product chip, no other row.
    await second.page.goto(link);
    await expect(second.page.getByTestId('levels-one-product')).toBeVisible();
    await expect(second.page.getByTestId(`level-row-${shampoo}`)).toBeVisible();
    await expect(second.page.getByTestId(`level-row-${pomade}`)).toHaveCount(0);
    await second.context.close();
  });
});
