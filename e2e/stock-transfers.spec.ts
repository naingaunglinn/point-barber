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

// add-stock-transfers group 8 (tasks 8.1 / 8.2) — the transfer flows end to end on the stack (AD-STK-04 ·
// AD-DET-03 · AD-QA-03 · P6.TRF.03 / 07 / 08 / 09). Ko Zaw (manager of B1), Ma Hnin (manager of B3), Ko Aung
// (barber of B3) and Ko Htet (barber of B1). A stack that has run before keeps its stock, so each flow sets the
// level it needs through the adjustment API and reads the transfer's id from the address. The picker of
// P1.EMP.09 is empty for a branch outside a manager's scope (TR9 = A), so a manager sends to "All branch staff".
// Elements by test id or role, never by text (CG-TEST-06). Code requests in this file: 4, verifies: 4 (≤ 8 each —
// e2e/README.md).

test.describe.configure({ mode: 'serial' });

const PEOPLE = {
  zaw: 'zaw@point.test',
  hnin: 'hnin@point.test',
  aung: 'aung@point.test',
  htet: 'htet@point.test',
} as const;

let zaw: Session;
let hnin: Session;
let aung: Session;
let htet: Session;
let zawApi: APIRequestContext;
let hninApi: APIRequestContext;

const idOf = (query: string): string => sql(query).trim();
const B1 = (): string => idOf(`SELECT id FROM branches WHERE code = 'B1';`);
const B3 = (): string => idOf(`SELECT id FROM branches WHERE code = 'B3';`);
const product = (name: string): string =>
  idOf(`SELECT id FROM products WHERE name_en = '${name}';`);

test.beforeAll(async ({ playwright }) => {
  await restartApi(playwright);
  zaw = await sessionOf(playwright, PEOPLE.zaw);
  hnin = await sessionOf(playwright, PEOPLE.hnin);
  aung = await sessionOf(playwright, PEOPLE.aung);
  htet = await sessionOf(playwright, PEOPLE.htet);
  zawApi = await apiAs(playwright, zaw);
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
  await zawApi.dispose();
  await hninApi.dispose();
});

const levelsBody = z.object({
  items: z.array(z.object({ product: z.object({ id: z.string() }), quantity_on_hand: z.number() })),
});
const reasonsBody = z.object({ items: z.array(z.object({ id: z.string() })) });
const transferBody = z.object({ id: z.string(), items: z.array(z.object({ id: z.string() })) });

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

/** A DRAFT made through the API (a manager of the sending branch), for the flows that are not about drafting. */
async function draftOf(
  api: APIRequestContext,
  fromBranchId: string,
  toBranchId: string,
  productId: string,
  quantity: number,
): Promise<{ id: string; lineId: string }> {
  const created = await api.post('/api/v1/stock-transfers', {
    headers: APP_HEADERS,
    data: {
      from_branch_id: fromBranchId,
      to_branch_id: toBranchId,
      receiver_type: 2,
      items: [{ product_id: productId, quantity_sent: quantity }],
    },
  });
  if (created.status() !== 201) throw new Error(`create answered ${created.status()}`);
  const transfer = await readJson(transferBody, created);
  const line = transfer.items[0];
  if (line === undefined) throw new Error('no line');
  return { id: transfer.id, lineId: line.id };
}

/** The draft form up to the saved draft: To, "All branch staff", one product with its quantity; returns the id. */
async function draftOnScreen(
  page: Page,
  toBranchId: string,
  productId: string,
  quantity: number,
): Promise<string> {
  await page.goto('/stock/transfers/new');
  await page.getByTestId(`transfer-to-${toBranchId}`).click();
  await page.getByTestId('receiver-all').click();
  await page.getByTestId('transfer-add-product').click();
  await page.getByTestId(`picker-row-${productId}`).click();
  await page.getByTestId(`transfer-quantity-${productId}`).fill(String(quantity));
  await page.getByTestId('transfer-save').click();
  await expect(page.getByTestId('transfer-page')).toBeVisible();
  return page.url().split('/').at(-1) ?? '';
}

async function sendOnScreen(page: Page): Promise<void> {
  await page.getByTestId('transfer-send').click();
  await page.getByRole('alertdialog').getByRole('button').last().click();
  await expect(page.locator('[data-slot="lock-banner"]')).toBeVisible();
}

async function expectNoOverflow(page: Page, width: number): Promise<void> {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    width,
  );
}

async function expectNoViolations(page: Page): Promise<void> {
  // A toast is on screen for 4 s and fades out grey on white: axe reads that frame as a colour-contrast
  // violation ("Transfer saved." at 1.49:1). Scan once the toasts have left, so the page itself is what is checked.
  await expect(page.locator('[data-sonner-toast]')).toHaveCount(0, { timeout: 15_000 });
  expect((await new AxeBuilder({ page }).analyze()).violations).toStrictEqual([]);
}

/** Receives the only line of the open receive form as `received`, with a reason when it differs. */
async function receiveOnScreen(page: Page, received: number, reason: string): Promise<void> {
  await expect(page.getByTestId('receive-form')).toBeVisible();
  await page.locator('[data-testid^="receive-quantity-"]').first().fill(String(received));
  await page.locator('[data-testid^="receive-reason-"]').first().fill(reason);
  await page.getByTestId('receive-submit').click();
  await expect(page.locator('[data-slot="lock-banner"]')).toBeVisible();
}

test.describe('8.1 Flow "send and receive" — T1, B1 to B3', () => {
  test('Ko Zaw drafts with empty quantities, sends and sees the negative-stock toast; Ko Aung receives 4 and sees Short 1', async ({
    browser,
  }) => {
    const pomade = product('Pomade');
    await setQuantity(zawApi, B1(), pomade, 2);
    setLanguage(PEOPLE.zaw, 'en');
    setLanguage(PEOPLE.aung, 'my');

    const desk = await pageAs(browser, zaw, DESKTOP);
    const { page } = desk;
    await page.goto('/stock/transfers/new');
    await page.getByTestId(`transfer-to-${B3()}`).click();
    // TR9 = A: a manager of one branch cannot read another branch's staff — the message, and "All branch staff".
    await page.getByTestId('receiver-one').click();
    await expect(page.getByTestId('receiver-none-visible')).toBeVisible();
    await page.getByTestId('receiver-all').click();
    await page.getByTestId('transfer-add-product').click();
    await page.getByTestId(`picker-row-${pomade}`).click();
    // The quantity starts empty and Save stays refused until one is typed (AD-STK-04).
    const quantity = page.getByTestId(`transfer-quantity-${pomade}`);
    await expect(quantity).toHaveValue('');
    await page.getByTestId('transfer-save').click();
    await expect(page.getByTestId('transfer-form')).toBeVisible();
    await expect(page).toHaveURL(/\/stock\/transfers\/new$/);
    await quantity.fill('5');
    await page.getByTestId('transfer-save').click();
    await expect(page.getByTestId('transfer-page')).toBeVisible();
    const id = page.url().split('/').at(-1) ?? '';
    await sendOnScreen(page);
    // "Transfer saved." from the draft step may still be on screen beside it: pick the sent toast by its text.
    await expect(
      page
        .locator('[data-sonner-toast]:not([data-removed="true"])')
        .filter({ hasText: 'Transfer sent.' }),
    ).toContainText('−3');
    await expectNoOverflow(page, DESKTOP.width);
    await desk.context.close();

    // Ko Aung's phone: Today shows the card, a tap opens the receive form, 4 of 5 with a reason.
    const phone = await pageAs(browser, aung, MOBILE);
    await phone.page.goto('/today');
    await phone.page.getByTestId(`today-transfer-${id}`).click();
    // The tap navigates: scan the receive page, not the page being left (no title or heading yet).
    await expect(phone.page.getByTestId('receive-form')).toBeVisible();
    await expect(phone.page).toHaveTitle(/.+/);
    await expectNoViolations(phone.page);
    await expectNoOverflow(phone.page, MOBILE.width);
    await receiveOnScreen(phone.page, 4, 'One jar cracked on the way');
    await expect(phone.page.locator('[data-slot="flag-chip"]')).toHaveCount(1);
    await expect(phone.page.locator('[data-slot="flag-chip"]')).toContainText('1');
    await expect(phone.page.getByTestId('receive-form')).toHaveCount(0);
    await phone.context.close();
  });
});

test.describe('8.2 Flows "all branch staff", "cancel" and "in transit"', () => {
  test('Ma Hnin sends T2 to all B1 staff and Ko Htet receives 3 — Over 1; the list and page pass axe', async ({
    browser,
  }) => {
    const shampoo = product('Shampoo');
    await setQuantity(hninApi, B3(), shampoo, 3);
    setLanguage(PEOPLE.hnin, 'en');
    setLanguage(PEOPLE.htet, 'en');

    const desk = await pageAs(browser, hnin, DESKTOP);
    const id = await draftOnScreen(desk.page, B1(), shampoo, 2);
    await sendOnScreen(desk.page);
    await expectNoViolations(desk.page);
    await desk.page.goto('/stock/transfers');
    await expect(desk.page.getByTestId('stock-transfers')).toBeVisible();
    await expectNoViolations(desk.page);
    await desk.context.close();

    const phone = await pageAs(browser, htet, MOBILE);
    await phone.page.goto('/today');
    await phone.page.getByTestId(`today-transfer-${id}`).click();
    await receiveOnScreen(phone.page, 3, 'One more bottle was packed');
    await expect(phone.page.locator('[data-slot="flag-chip"]')).toContainText('1');
    await expectNoOverflow(phone.page, MOBILE.width);
    await phone.context.close();
  });

  test('Ko Zaw cancels a draft with a reason', async ({ browser }) => {
    const pomade = product('Pomade');
    setLanguage(PEOPLE.zaw, 'en');
    const desk = await pageAs(browser, zaw, DESKTOP);
    await draftOnScreen(desk.page, B3(), pomade, 1);
    await desk.page.getByTestId('transfer-cancel').click();
    const dialog = desk.page.getByRole('alertdialog');
    await dialog.getByRole('textbox').fill('Wrong branch');
    await dialog.getByRole('button').last().click();
    await expect(desk.page.locator('[data-slot="lock-banner"]')).toBeVisible();
    await expect(desk.page.getByTestId('transfer-save')).toHaveCount(0);
    await desk.context.close();
  });

  test('Ma Hnin sees a transfer in transit with the lock banner, no Edit, and a Receive form', async ({
    browser,
  }) => {
    const pomade = product('Pomade');
    const sent = await draftOf(zawApi, B1(), B3(), pomade, 1);
    const sentResponse = await zawApi.post(`/api/v1/stock-transfers/${sent.id}/send`, {
      headers: APP_HEADERS,
      data: { expected_updated_at: await updatedAt(zawApi, sent.id) },
    });
    expect(sentResponse.status()).toBe(200);

    const desk = await pageAs(browser, hnin, MOBILE);
    await desk.page.goto(`/stock/transfers/${sent.id}`);
    await expect(desk.page.locator('[data-slot="lock-banner"]')).toBeVisible();
    await expect(desk.page.getByTestId('receive-form')).toBeVisible();
    for (const hidden of ['transfer-save', 'transfer-send', 'transfer-cancel']) {
      await expect(desk.page.getByTestId(hidden)).toHaveCount(0);
    }
    await expectNoViolations(desk.page);
    await expectNoOverflow(desk.page, MOBILE.width);
    await desk.context.close();
  });
});

const updatedBody = z.object({ updated_at: z.string() });
async function updatedAt(api: APIRequestContext, id: string): Promise<string> {
  return (await readJson(updatedBody, await api.get(`/api/v1/stock-transfers/${id}`))).updated_at;
}
