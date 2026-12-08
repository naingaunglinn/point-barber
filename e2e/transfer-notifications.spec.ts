import { randomUUID } from 'node:crypto';

import type { APIRequestContext, Page } from '@playwright/test';
import { z } from 'zod';

import { expect, test } from './fixtures.js';
import { readJson } from './helpers/json.js';
import { APP_HEADERS } from './helpers/sign-in.js';
import { restartApi, sql } from './helpers/stack.js';
import {
  MOBILE,
  type Session,
  apiAs,
  pageAs,
  sessionOf,
  setLanguage,
  walkinViolations,
} from './helpers/walkin.js';

// add-stock-transfers task 8.3 — the transfer notifications and the realtime update end to end on the stack (Part 6 §11 ·
// API-RT-03 · AD-NTF-01 · AD-PERF-03 · AD-RT-01): Ko Aung (barber of B3) has Today open on his phone; Ko Zaw (manager of
// B1) sends a transfer to all B3 staff and the "Transfer to receive" card appears on Aung's open Today without a
// reload; Aung receives 4 of 5, and Ko Zaw's list holds the received notice and U Kyaw Zin's the difference notice, each
// with the link to the transfer. The staff bell is not wired in the web app yet (add-notifications-inbox web part), so the
// notifications are read from `GET /v1/notifications`, the same list the bell will show; the toast of the sent notice is
// the bell's too and is not asserted here. A stack that has run before keeps its stock, so the test sets the level it
// needs through the adjustment API first. Elements by test id or role, never by text (CG-TEST-06). Code requests in this
// file: 4, verifies: 4 (≤ 8 each — e2e/README.md).

test.describe.configure({ mode: 'serial' });

const PEOPLE = {
  zaw: 'zaw@point.test',
  aung: 'aung@point.test',
  kyawZin: 'kyawzin@point.test',
} as const;

let zaw: Session;
let aung: Session;
let kyawZin: Session;
let zawApi: APIRequestContext;
let kyawZinApi: APIRequestContext;

test.beforeAll(async ({ playwright }) => {
  await restartApi(playwright);
  zaw = await sessionOf(playwright, PEOPLE.zaw);
  aung = await sessionOf(playwright, PEOPLE.aung);
  kyawZin = await sessionOf(playwright, PEOPLE.kyawZin);
  zawApi = await apiAs(playwright, zaw);
  kyawZinApi = await apiAs(playwright, kyawZin);
});
test.afterEach(() => {
  try {
    expect(walkinViolations, 'securitypolicyviolation events').toStrictEqual([]);
  } finally {
    walkinViolations.length = 0;
  }
});
test.afterAll(async () => {
  await zawApi.dispose();
  await kyawZinApi.dispose();
});

const idOf = (query: string): string => sql(query).trim();
const levelsBody = z.object({
  items: z.array(z.object({ product: z.object({ id: z.string() }), quantity_on_hand: z.number() })),
});
const reasonsBody = z.object({ items: z.array(z.object({ id: z.string() })) });
const transferBody = z.object({
  id: z.string(),
  updated_at: z.string(),
  items: z.array(z.object({ id: z.string() })),
});
const notificationsBody = z.object({
  items: z.array(z.object({ link_path: z.string().nullable(), template_key: z.string() })),
});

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

async function noticesOf(
  api: APIRequestContext,
  templateKey: string,
  link: string,
): Promise<number> {
  const list = await readJson(notificationsBody, await api.get('/api/v1/notifications'));
  return list.items.filter((item) => item.template_key === templateKey && item.link_path === link)
    .length;
}

/** The page's socket: resolves when it opens a WebSocket to the gateway (set before the page is opened). */
function socketOpened(page: Page, timeout = 30_000): Promise<void> {
  return page
    .waitForEvent('websocket', {
      predicate: (socket) => new URL(socket.url()).pathname === '/rt/',
      timeout,
    })
    .then(() => undefined);
}

test.describe('8.3 Flow "Ko Zaw sends, Ko Aung receives 4 of 5 — the card, the receipt and the difference arrive live"', () => {
  test('Ko Aung’s open Today shows the card without a reload; Ko Zaw’s list holds the receipt and U Kyaw Zin’s the difference', async ({
    browser,
  }) => {
    const b1 = idOf(`SELECT id FROM branches WHERE code = 'B1';`);
    const b3 = idOf(`SELECT id FROM branches WHERE code = 'B3';`);
    const pomade = idOf(`SELECT id FROM products WHERE name_en = 'Pomade';`);
    await setQuantity(zawApi, b1, pomade, 5);
    setLanguage(PEOPLE.aung, 'en');

    // Ko Aung's phone: Today is open and holds no card for the transfer yet.
    const phone = await pageAs(browser, aung, MOBILE);
    // The page's socket is connected before the transfer is sent: an event sent earlier is not replayed.
    const phoneSocket = socketOpened(phone.page);
    await phone.page.goto('/today');
    await expect(phone.page.getByTestId('today')).toBeVisible();
    await phoneSocket;
    await expect(phone.page.getByTestId('today-transfers')).toHaveCount(0);

    // Ko Zaw drafts T1 to all B3 staff and sends it (through the API, as his screen would).
    const created = await readJson(
      transferBody,
      await zawApi.post('/api/v1/stock-transfers', {
        headers: APP_HEADERS,
        data: {
          from_branch_id: b1,
          to_branch_id: b3,
          receiver_type: 2,
          items: [{ product_id: pomade, quantity_sent: 5 }],
        },
      }),
    );
    const sent = await zawApi.post(`/api/v1/stock-transfers/${created.id}/send`, {
      headers: APP_HEADERS,
      data: { expected_updated_at: created.updated_at },
    });
    expect(sent.status()).toBe(200);
    const link = `/stock/transfers/${created.id}`;

    // The card reaches Ko Aung's open Today without a reload.
    await expect(phone.page.getByTestId(`today-transfer-${created.id}`)).toBeVisible();

    // Ko Aung receives 4 of 5 with a reason.
    await phone.page.getByTestId(`today-transfer-${created.id}`).click();
    await expect(phone.page.getByTestId('receive-form')).toBeVisible();
    await phone.page.locator('[data-testid^="receive-quantity-"]').first().fill('4');
    await phone.page.locator('[data-testid^="receive-reason-"]').first().fill('One jar cracked');
    await phone.page.getByTestId('receive-submit').click();
    await expect(phone.page.locator('[data-slot="lock-banner"]')).toBeVisible();
    await phone.context.close();

    // One receipt for Ko Zaw (the creator and sender); one difference for U Kyaw Zin; both link to the transfer.
    await expect
      .poll(() => noticesOf(zawApi, 'notification.stock.transfer_received', link))
      .toBe(1);
    await expect
      .poll(() => noticesOf(kyawZinApi, 'notification.stock.transfer_difference', link))
      .toBe(1);
  });
});
