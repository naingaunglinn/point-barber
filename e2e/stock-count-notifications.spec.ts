import { randomUUID } from 'node:crypto';

import type { APIRequestContext } from '@playwright/test';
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

// add-stock-counts task 7.3 — the count's notification and its realtime event end to end on the stack (Part 6 §11 ·
// AD-NTF-01 · AD-PERF-03 · P8-RULE-02): Ma Hnin posts a count with one difference at Point 3.0 and U Kyaw Zin gets
// one `stock.count_posted` whose link opens `/stock/counts/<id>`; a second phone's progress follows an entry
// without a reload. The staff bell is not wired in the web app yet (add-notifications-inbox web part), so the
// notification is read from `GET /v1/notifications`, the same list the bell will show. A stack that has run before
// keeps its stock, its counts and its notifications, so the flow cancels the count in progress it finds, sets the
// levels through the adjustment API and counts every other product at its own quantity. Elements by test id or role,
// never by text (CG-TEST-06). Code requests in this file: 2, verifies: 2 (≤ 8 each — e2e/README.md).

test.describe.configure({ mode: 'serial' });

const PEOPLE = { admin: 'kyawzin@point.test', hnin: 'hnin@point.test' } as const;

let admin: Session;
let hnin: Session;
let adminApi: APIRequestContext;
let hninApi: APIRequestContext;

const idOf = (query: string): string => sql(query).trim();
const B3 = (): string => idOf(`SELECT id FROM branches WHERE code = 'B3';`);
const product = (name: string): string =>
  idOf(`SELECT id FROM products WHERE name_en = '${name}';`);

test.beforeAll(async ({ playwright }) => {
  await restartApi(playwright);
  admin = await sessionOf(playwright, PEOPLE.admin);
  hnin = await sessionOf(playwright, PEOPLE.hnin);
  adminApi = await apiAs(playwright, admin);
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
  await adminApi.dispose();
  await hninApi.dispose();
});

const levelsBody = z.object({
  items: z.array(z.object({ product: z.object({ id: z.string() }), quantity_on_hand: z.number() })),
});
const idsBody = z.object({ items: z.array(z.object({ id: z.string() })) });
const countBody = z.object({
  id: z.string(),
  progress: z.object({ counted: z.number(), total: z.number() }),
  items: z.array(z.object({ id: z.string(), product: z.object({ id: z.string() }) })),
});
const notificationsBody = z.object({
  items: z.array(
    z.object({ id: z.string(), link_path: z.string().nullable(), template_key: z.string() }),
  ),
});

async function levelsAt(api: APIRequestContext, branchId: string): Promise<Map<string, number>> {
  const levels = await readJson(
    levelsBody,
    await api.get(`/api/v1/stock-levels?branch_id=${branchId}&limit=100`),
  );
  return new Map(levels.items.map((level) => [level.product.id, level.quantity_on_hand]));
}

async function setQuantity(
  api: APIRequestContext,
  branchId: string,
  productId: string,
  target: number,
): Promise<void> {
  const current = (await levelsAt(api, branchId)).get(productId) ?? 0;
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

async function resetCounts(api: APIRequestContext, branchId: string): Promise<void> {
  const open = await readJson(
    idsBody,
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

test.describe('7.3 Flow "posted count notifies the admin, a second phone follows the progress"', () => {
  test('U Kyaw Zin sees the progress of Ma Hnin’s entries without a reload; her post with one difference gives him one stock.count_posted that opens the count', async ({
    browser,
  }) => {
    const b3 = B3();
    const pomade = product('Pomade');
    const black = product('Hair colour black');
    const shampoo = product('Shampoo');
    await resetCounts(hninApi, b3);
    await setQuantity(hninApi, b3, pomade, 5);
    await setQuantity(hninApi, b3, black, 3);
    await setQuantity(hninApi, b3, shampoo, 3);
    setLanguage(PEOPLE.admin, 'en');

    const started = await hninApi.post('/api/v1/stock-counts', {
      headers: APP_HEADERS,
      data: { branch_id: b3 },
    });
    expect(started.status()).toBe(201);
    const count = await readJson(countBody, started);
    const levels = await levelsAt(hninApi, b3);
    const lineOf = (productId: string) => {
      const line = count.items.find((item) => item.product.id === productId);
      if (line === undefined) throw new Error('no line');
      return line.id;
    };
    const known = [pomade, black, shampoo];
    const others = count.items.filter((item) => !known.includes(item.product.id));

    // The second phone: U Kyaw Zin has the count open before anything is entered.
    const second = await pageAs(browser, admin, DESKTOP);
    await second.page.goto(`/stock/counts/${count.id}`);
    await expect(second.page.getByTestId('count-entry')).toBeVisible();
    const progress = second.page.getByTestId('count-progress');
    const total = count.progress.total;
    await expect(progress).toContainText(`0 / ${total}`);

    // Ma Hnin's entries (through the API, as her phone would send them) reach him without a reload.
    const entered = await hninApi.patch(`/api/v1/stock-counts/${count.id}/items`, {
      headers: APP_HEADERS,
      data: {
        items: [
          { item_id: lineOf(pomade), counted_quantity: 4 },
          { item_id: lineOf(black), counted_quantity: 3 },
          { item_id: lineOf(shampoo), counted_quantity: 3 },
          ...others.map((item) => ({
            item_id: item.id,
            counted_quantity: levels.get(item.product.id) ?? 0,
          })),
        ],
      },
    });
    expect(entered.status()).toBe(200);
    await expect(progress).toContainText(`${total} / ${total}`);
    await second.context.close();

    // Her post: one difference (Pomade −1) → one notification for U Kyaw Zin, none for her.
    const posted = await hninApi.post(`/api/v1/stock-counts/${count.id}/post`, {
      headers: APP_HEADERS,
      data: {},
    });
    expect(posted.status()).toBe(200);
    await expect
      .poll(async () => {
        const list = await readJson(notificationsBody, await adminApi.get('/api/v1/notifications'));
        return list.items.filter((item) => item.link_path === `/stock/counts/${count.id}`).length;
      })
      .toBe(1);
    const mine = await readJson(notificationsBody, await hninApi.get('/api/v1/notifications'));
    expect(
      mine.items.filter((item) => item.template_key === 'notification.stock.count_posted'),
    ).toStrictEqual([]);

    // The link opens the count, which shows the posted lock banner.
    const phone = await pageAs(browser, admin, MOBILE);
    await phone.page.goto(`/stock/counts/${count.id}`);
    await expect(phone.page.locator('[data-slot="lock-banner"]')).toBeVisible();
    await expect(phone.page.getByTestId('count-values')).toBeVisible();
    await phone.context.close();
  });
});
