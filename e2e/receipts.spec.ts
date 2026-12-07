import { randomUUID } from 'node:crypto';

import { AxeBuilder } from '@axe-core/playwright';
import type { APIRequestContext, Page } from '@playwright/test';
import { z } from 'zod';

import { expect, test } from './fixtures.js';
import { readJson } from './helpers/json.js';
import { APP_HEADERS } from './helpers/sign-in.js';
import { restartApi } from './helpers/stack.js';
import {
  DESKTOP,
  MOBILE,
  PEOPLE,
  type Session,
  apiAs,
  clearOpenVisits,
  nextReceipt,
  pageAs,
  sessionOf,
  setLanguage,
  walkinViolations,
} from './helpers/walkin.js';

// add-receipts-list-lookup group 5 (AD-POS-13 · D-PAY-07 · AD-NAV-02 · AD-QA-03) — a colleague finds a receipt
// she did not take herself. Ko Aung (Haircut 10,000, his own price) finishes a walk-in paid by KBZPay 12,000
// through the API (change 2,000 → an RF number); Ko Min (a Barber without `sale.view`) and Ma Hnin look it up
// through the screens; Ko Htet (Barber · B1) cannot. Elements by test id or role, never by text (CG-TEST-06).
// Code requests in this file: 4, verifies: 4 (≤ 8 each — e2e/README.md).

test.describe.configure({ mode: 'serial' });

const HTET = 'htet@point.test';
const WCAG_21_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

let aungApi: APIRequestContext;
let aung: Session;
let min: Session;
let hnin: Session;
let htet: Session;
let sale: { id: string; number: string };
let refundNumber: string;

const me = z.object({ branches_in_scope: z.array(z.object({ id: z.string() })) });
const services = z.object({ items: z.array(z.object({ id: z.string() })) });
const methods = z.object({ items: z.array(z.object({ id: z.string(), code: z.string() })) });
const visit = z.object({
  id: z.string(),
  sale: z.object({ id: z.string(), total_amount: z.number() }),
});
const finished = z.object({ id: z.string(), receipt_number: z.string() });

/** Ko Aung's walk-in, finished through the API: Haircut, KBZPay 12,000, change 2,000. */
async function finishWalkIn(): Promise<{ id: string; number: string }> {
  await clearOpenVisits(aungApi);
  const branch =
    (await readJson(me, await aungApi.get('/api/v1/me'))).branches_in_scope[0]?.id ?? '';
  const service =
    (
      await readJson(
        services,
        await aungApi.get(`/api/v1/services?branch_id=${branch}&pricing_mode=1&limit=100`),
      )
    ).items[0]?.id ?? '';
  const kbzpay =
    (await readJson(methods, await aungApi.get('/api/v1/payment-methods'))).items.find(
      (method) => method.code === 'KBZPAY',
    )?.id ?? '';
  const started = await readJson(
    visit,
    await aungApi.post('/api/v1/visits', {
      headers: { ...APP_HEADERS, 'Idempotency-Key': randomUUID() },
      data: { branch_id: branch, items: [{ service_id: service }] },
    }),
  );
  const total = started.sale.total_amount;
  await aungApi.post(`/api/v1/visits/${started.id}/complete`, { headers: APP_HEADERS, data: {} });
  await aungApi.post(`/api/v1/sales/${started.sale.id}/payments`, {
    headers: { ...APP_HEADERS, 'Idempotency-Key': randomUUID() },
    data: { payment_method_id: kbzpay, amount: total + 2_000, external_reference: 'KBZ0001234598' },
  });
  const done = await readJson(
    finished,
    await aungApi.post(`/api/v1/sales/${started.sale.id}/finish`, {
      headers: APP_HEADERS,
      data: { expected_total_amount: total },
    }),
  );
  return { id: done.id, number: done.receipt_number };
}

test.beforeAll(async ({ playwright }) => {
  // Empties the per-IP code-sign-in limiter before this file's 4 code requests (e2e/README.md).
  await restartApi(playwright);
  aung = await sessionOf(playwright, PEOPLE.aung);
  min = await sessionOf(playwright, PEOPLE.min);
  hnin = await sessionOf(playwright, PEOPLE.hnin);
  htet = await sessionOf(playwright, HTET);
  aungApi = await apiAs(playwright, aung);
  refundNumber = await nextReceipt(aungApi, 'refund');
  sale = await finishWalkIn();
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
});

async function violations(page: Page): Promise<string[]> {
  const { violations: found } = await new AxeBuilder({ page }).withTags(WCAG_21_AA).analyze();
  return found.map(
    ({ id, nodes }) => `${id}: ${nodes.map(({ target }) => target.join(' ')).join(' | ')}`,
  );
}

test.describe('5.1 Ko Min at 360 × 800 — More → Sales → Receipts → the sale, without amounts, and its PDF', () => {
  for (const [name, language] of [
    ['MM', 'my'],
    ['EN', 'en'],
  ] as const) {
    test(name, async ({ browser }) => {
      setLanguage(PEOPLE.min, language);
      const { context, page } = await pageAs(browser, min, MOBILE);
      await page.goto('/more');
      await page.getByTestId('more-sales-receipts').click();
      const list = page.getByTestId('receipts-list');
      await expect(list).toBeVisible();
      // The sale and its change return, newest first, with no amount on the list.
      await expect(page.getByTestId(`receipt-row-${sale.number}`)).toBeVisible();
      await expect(page.getByTestId(`receipt-row-${refundNumber}`)).toBeVisible();
      await expect(page.getByTestId('receipt-refund-badge').first()).toBeVisible();
      await expect(list).not.toContainText(/Ks|ကျပ်|\d,\d{3}/);
      // Opening the sale shows the receipt (Ko Min has no `sale.view`) and the stored PDF.
      const pdf = page.waitForResponse((res) =>
        res.url().includes(`/sales/${sale.id}/receipt?format=pdf`),
      );
      await page.getByTestId(`receipt-row-${sale.number}`).click();
      await expect(page.getByTestId('receipt-page')).toContainText(sale.number);
      await expect(page.getByTestId('receipt-page')).toContainText(refundNumber);
      const answer = await pdf;
      expect(answer.status()).toBe(200);
      expect(answer.headers()['content-type']).toContain('application/pdf');
      await page.getByTestId('receipt-share').click();
      await context.close();
    });
  }
});

test.describe('5.2 Ma Hnin at 1280 × 800 — the rail, Yesterday, the number search; Ko Htet cannot open it', () => {
  test('rail → Sales → Receipts, a lower-case number lands on the receipt; axe on the list and the receipt', async ({
    browser,
  }) => {
    setLanguage(PEOPLE.hnin, 'en');
    const { context, page } = await pageAs(browser, hnin, DESKTOP);
    await page.goto('/today');
    await page.getByRole('link', { name: 'Receipts' }).click();
    await expect(page.getByTestId('receipts')).toBeVisible();
    await expect(page.getByTestId('receipts-today')).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('receipts-yesterday').click();
    await expect(page.getByTestId('receipts-yesterday')).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('receipts-today').click();
    await expect(page.getByTestId(`receipt-row-${sale.number}`)).toBeVisible();
    expect(await violations(page)).toStrictEqual([]);
    // The shell's global search box is a second search landmark, so the receipt number field is named.
    const number = page.getByRole('searchbox', { name: 'Receipt number' });
    await number.fill(sale.number.toLowerCase());
    await number.press('Enter');
    await expect(page).toHaveURL(new RegExp(`/receipts/sale/${sale.id}$`));
    await expect(page.getByTestId('receipt-page')).toContainText(sale.number);
    expect(await violations(page)).toStrictEqual([]);
    await context.close();
  });

  test('Ko Htet (Barber · B1) opens the receipt link of B3 and sees the not-found state', async ({
    browser,
  }) => {
    setLanguage(HTET, 'en');
    const { context, page } = await pageAs(browser, htet, DESKTOP);
    await page.goto(`/receipts/sale/${sale.id}`);
    await expect(page.getByTestId('refused-page')).toBeVisible();
    await expect(page.getByTestId('receipt-page')).toHaveCount(0);
    await context.close();
  });
});
